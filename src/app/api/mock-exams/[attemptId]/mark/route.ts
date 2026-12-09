import type Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  combineResult,
  mergeRemark,
  MockAnswersSchema,
  MockResultSchema,
  MockUploadSchema,
  type MockResult,
} from "@/lib/mock-exam";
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
export async function POST(req: Request, ctx: RouteContext<"/api/mock-exams/[attemptId]/mark">) {
  const { attemptId } = await ctx.params;
  const student = await getStudent();
  if (!student) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!canUseMocks(student) || !z.uuid().safeParse(attemptId).success) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const found = await getAttempt(student.id, attemptId);
  if (!found) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const [attempt] = await settleStaleWrites([found], new Date());

  const body = z.object({ remark: z.boolean().optional() }).safeParse(await req.json().catch(() => ({})));
  const remark = body.success && body.data.remark === true;
  const previous = MockResultSchema.safeParse(attempt.result);
  // A re-mark looks again, once, at the parts that couldn't be read, using newly uploaded pages.
  const unreadable = previous.success ? previous.data.parts.filter((p) => !p.readable).map((p) => p.key) : [];

  if (attempt.status === "marking") return NextResponse.json({ status: "marking" }, { status: 202 });
  if (remark) {
    if (attempt.status !== "marked" || attempt.mode !== "paper" || !previous.success) {
      return NextResponse.json({ error: "not_marked" }, { status: 409 });
    }
    if (attempt.remark_used) return NextResponse.json({ error: "remark_used" }, { status: 409 });
    if (!unreadable.length) return NextResponse.json({ error: "nothing_to_remark" }, { status: 409 });
  } else if (attempt.status === "marked") {
    return NextResponse.json({ status: "marked", total: attempt.total, grade: attempt.grade });
  } else if (attempt.status !== "submitted") {
    return NextResponse.json({ error: "not_submitted" }, { status: 409 });
  }

  if (!(await hasAiAccess())) return NextResponse.json(PLAN_REQUIRED, { status: 402 });
  if (!(await consumeAiQuota())) return NextResponse.json({ error: "rate_limited" }, { status: 429 });

  // Only one request may mark: the first to move "submitted" to "marking".
  const admin = createAdminClient();
  const { data: claimed } = await admin
    .from("mock_attempts")
    .update({ status: "marking", marking_started_at: new Date().toISOString() })
    .eq("id", attempt.id)
    .eq("status", remark ? "marked" : "submitted")
    .select("id");
  if (!claimed?.length) return NextResponse.json({ status: "marking" }, { status: 202 });

  const giveBack = () =>
    admin.from("mock_attempts").update({ status: "submitted" }).eq("id", attempt.id).eq("status", "marking");

  try {
    const paper = attempt.paper_id ? await getPaper(attempt.paper_id) : null;
    if (!paper) throw new Error("paper missing");

    let images: Anthropic.ContentBlockParam[] = [];
    if (attempt.mode === "paper") {
      const uploads = z.array(MockUploadSchema).safeParse(attempt.uploads);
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
    const marks = await markMock({
      paper,
      mode: attempt.mode,
      answers: answers.success ? answers.data : {},
      images,
      onlyKeys: remark ? unreadable : undefined,
    });
    const result: MockResult =
      remark && previous.success ? mergeRemark(previous.data, paper, marks) : combineResult(paper, marks);
    MockResultSchema.parse(result);

    const { error } = await admin
      .from("mock_attempts")
      .update({
        status: "marked",
        result,
        total: result.total,
        grade: result.grade,
        ...(remark ? { remark_used: true } : {}),
      })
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
