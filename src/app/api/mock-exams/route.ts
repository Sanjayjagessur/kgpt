import { after, NextResponse } from "next/server";
import { z } from "zod";
import { MOCK_STARTS_PER_DAY } from "@/lib/mock-exam";
import { writeMockPaper } from "@/server/ai/mock-exam";
import { consumeAiQuota, hasAiAccess, PLAN_REQUIRED } from "@/server/ai/quota";
import { OPEN_STATUSES, openAttempt, startsToday } from "@/server/mock-exam/attempts";
import { canUseMocks } from "@/server/mock-exam/enabled";
import { getStudent } from "@/server/session";
import { createAdminClient } from "@/server/supabase-admin";

// Writing and checking a paper takes minutes; it runs after the response, within this limit.
export const maxDuration = 300;

const BodySchema = z.object({ mode: z.enum(["screen", "paper"]) });

/**
 * Starts a mock: creates the attempt at once (status "writing") and writes the
 * paper in the background. The page polls the attempt until it is "ready" or "failed".
 */
export async function POST(req: Request) {
  const student = await getStudent();
  if (!student) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!canUseMocks(student)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const body = BodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "invalid" }, { status: 400 });

  const open = await openAttempt(student.id);
  if (open) return NextResponse.json({ error: "in_progress", attemptId: open.id }, { status: 409 });
  if ((await startsToday(student.id, new Date())) >= MOCK_STARTS_PER_DAY) {
    return NextResponse.json({ error: "daily_limit" }, { status: 429 });
  }
  if (!(await hasAiAccess())) return NextResponse.json(PLAN_REQUIRED, { status: 402 });
  if (!(await consumeAiQuota())) return NextResponse.json({ error: "rate_limited" }, { status: 429 });

  const admin = createAdminClient();
  const { data: attempt, error } = await admin
    .from("mock_attempts")
    .insert({ user_id: student.id, mode: body.data.mode, status: "writing" })
    .select("id")
    .single();
  if (error || !attempt) {
    console.error("mock attempt create failed", error?.message);
    return NextResponse.json({ error: "save_failed" }, { status: 500 });
  }

  // Two quick starts can both pass the check above: keep only the oldest open attempt.
  const { data: opens } = await admin
    .from("mock_attempts")
    .select("id")
    .eq("user_id", student.id)
    .in("status", [...OPEN_STATUSES])
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  const first = opens?.[0]?.id;
  if (first && first !== attempt.id) {
    await admin.from("mock_attempts").update({ status: "failed" }).eq("id", attempt.id);
    return NextResponse.json({ error: "in_progress", attemptId: first }, { status: 409 });
  }

  after(async () => {
    try {
      const { paperId } = await writeMockPaper();
      await admin
        .from("mock_attempts")
        .update({ paper_id: paperId, status: "ready" })
        .eq("id", attempt.id)
        .eq("status", "writing");
    } catch (err) {
      console.error("mock paper writing failed", attempt.id, (err as Error).message);
      await admin.from("mock_attempts").update({ status: "failed" }).eq("id", attempt.id).eq("status", "writing");
    }
  });

  return NextResponse.json({ attemptId: attempt.id }, { status: 202 });
}
