import type Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AttachmentSchema } from "@/lib/chat";
import { combineResult, MockAnswersSchema, MockResultSchema, type MockResult } from "@/lib/mock-exam";
import { createClient } from "@/lib/supabase/server";
import { markMock } from "@/server/ai/mock-marking";
import { isBlockingInput, logModeration, moderate } from "@/server/ai/moderation";
import { consumeAiQuota, hasAiAccess, PLAN_REQUIRED } from "@/server/ai/quota";
import { loadAttachmentBlocks } from "@/server/ai/tutor";
import { getAttempt, getPaper, settleStaleWrites } from "@/server/mock-exam/attempts";
import { canUseMocks } from "@/server/mock-exam/enabled";
import { getStudent } from "@/server/session";
import { createAdminClient } from "@/server/supabase-admin";

// Marking a whole script takes a minute or two; it runs inside this request.
export const maxDuration = 300;

/**
 * Marks a handed-in script. Safe to call again: a marked script returns its
 * stored result, and a script already being marked returns 202.
 */
export async function POST(_req: Request, ctx: RouteContext<"/api/mock-exams/[attemptId]/mark">) {
  const { attemptId } = await ctx.params;
  const student = await getStudent();
  if (!student) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!canUseMocks(student) || !z.uuid().safeParse(attemptId).success) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const found = await getAttempt(student.id, attemptId);
  if (!found) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const [attempt] = await settleStaleWrites([found], new Date());

  if (attempt.status === "marked") {
    return NextResponse.json({ status: "marked", total: attempt.total, grade: attempt.grade });
  }
  if (attempt.status === "marking") return NextResponse.json({ status: "marking" }, { status: 202 });
  if (attempt.status !== "submitted") return NextResponse.json({ error: "not_submitted" }, { status: 409 });

  if (!(await hasAiAccess())) return NextResponse.json(PLAN_REQUIRED, { status: 402 });
  if (!(await consumeAiQuota())) return NextResponse.json({ error: "rate_limited" }, { status: 429 });

  // Only one request may mark: the first to move "submitted" to "marking".
  const admin = createAdminClient();
  const { data: claimed } = await admin
    .from("mock_attempts")
    .update({ status: "marking", marking_started_at: new Date().toISOString() })
    .eq("id", attempt.id)
    .eq("status", "submitted")
    .select("id");
  if (!claimed?.length) return NextResponse.json({ status: "marking" }, { status: 202 });

  const giveBack = () =>
    admin.from("mock_attempts").update({ status: "submitted" }).eq("id", attempt.id).eq("status", "marking");

  try {
    const paper = attempt.paper_id ? await getPaper(attempt.paper_id) : null;
    if (!paper) throw new Error("paper missing");

    let images: Anthropic.ContentBlockParam[] = [];
    if (attempt.mode === "paper") {
      const uploads = z.array(AttachmentSchema).safeParse(attempt.uploads);
      images = await loadAttachmentBlocks(await createClient(), student.id, uploads.success ? uploads.data : []);
      const check = await moderate(
        "",
        images.filter((b): b is Anthropic.ImageBlockParam => b.type === "image"),
      );
      if (check.category !== "ok") await logModeration(student.id, check.category, "input");
      if (isBlockingInput(check.category)) {
        await giveBack();
        return NextResponse.json({ error: check.category === "self_harm" ? "support" : "unsafe" }, { status: 422 });
      }
    }

    const answers = MockAnswersSchema.safeParse(attempt.answers);
    const marks = await markMock({ paper, mode: attempt.mode, answers: answers.success ? answers.data : {}, images });
    const result: MockResult = combineResult(paper, marks);
    MockResultSchema.parse(result);

    const { error } = await admin
      .from("mock_attempts")
      .update({ status: "marked", result, total: result.total, grade: result.grade })
      .eq("id", attempt.id)
      .eq("status", "marking");
    if (error) throw new Error(error.message);
    return NextResponse.json({ status: "marked", total: result.total, grade: result.grade });
  } catch (err) {
    console.error("mock marking failed", attempt.id, (err as Error).message);
    await giveBack();
    return NextResponse.json({ error: "marking_failed" }, { status: 502 });
  }
}
