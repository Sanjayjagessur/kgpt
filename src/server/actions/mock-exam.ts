"use server";

import { getTranslations } from "next-intl/server";
import { z } from "zod";
import {
  answerWindowOpen,
  MOCK_DURATION_MS,
  MockAnswersSchema,
  partKey,
  validateUploads,
  type MockAnswer,
  type MockStatus,
} from "@/lib/mock-exam";
import { redactPersonalData } from "@/lib/safety";
import { canUseMocks } from "@/server/mock-exam/enabled";
import { getAttempt, getPaper, type AttemptRow } from "@/server/mock-exam/attempts";
import { getStudent } from "@/server/session";
import { createAdminClient } from "@/server/supabase-admin";

const idSchema = z.uuid();

/** The student's own attempt, or null when mocks are off for them or the id isn't theirs. */
async function ownAttempt(attemptId: string): Promise<{ studentId: string; attempt: AttemptRow } | null> {
  if (!idSchema.safeParse(attemptId).success) return null;
  const student = await getStudent();
  if (!student || !canUseMocks(student)) return null;
  const attempt = await getAttempt(student.id, attemptId);
  return attempt ? { studentId: student.id, attempt } : null;
}

/** Moves the attempt on only if it is still in one of `from`, so two tabs can't both win. */
async function transition(
  attempt: AttemptRow,
  from: readonly MockStatus[],
  values: Partial<Pick<AttemptRow, "status" | "started_at" | "deadline_at" | "submitted_at" | "answers" | "uploads">>,
) {
  const { data, error } = await createAdminClient()
    .from("mock_attempts")
    .update(values)
    .eq("id", attempt.id)
    .eq("user_id", attempt.user_id)
    .in("status", [...from])
    .select("id");
  return !error && (data?.length ?? 0) > 0;
}

/** Starts the 2-hour clock. Calling it again returns the stored times. */
export async function beginAttempt(
  attemptId: string,
): Promise<{ ok: true; startedAt: string; deadlineAt: string } | { ok: false; error: "not_found" | "not_ready" }> {
  const own = await ownAttempt(attemptId);
  if (!own) return { ok: false, error: "not_found" };
  let { attempt } = own;
  if (attempt.mode === "screen" && attempt.status === "ready") {
    const now = new Date();
    await transition(attempt, ["ready"], {
      status: "in_progress",
      started_at: now.toISOString(),
      deadline_at: new Date(now.getTime() + MOCK_DURATION_MS).toISOString(),
    });
    attempt = (await getAttempt(own.studentId, attemptId)) ?? attempt;
  }
  if (attempt.status !== "in_progress" || !attempt.started_at || !attempt.deadline_at) {
    return { ok: false, error: "not_ready" };
  }
  return { ok: true, startedAt: attempt.started_at, deadlineAt: attempt.deadline_at };
}

/** Stores the student's answers while the paper is open (deadline plus 2 minutes' grace). */
export async function saveAnswers(
  attemptId: string,
  answers: Record<string, MockAnswer>,
): Promise<{ ok: true } | { ok: false; error: "closed" | "invalid" | "not_found" }> {
  const parsed = MockAnswersSchema.safeParse(answers);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const own = await ownAttempt(attemptId);
  if (!own) return { ok: false, error: "not_found" };
  const { attempt } = own;
  if (
    attempt.status !== "in_progress" ||
    !attempt.deadline_at ||
    !answerWindowOpen(new Date(attempt.deadline_at), new Date())
  ) {
    return { ok: false, error: "closed" };
  }
  const paper = attempt.paper_id ? await getPaper(attempt.paper_id) : null;
  if (!paper) return { ok: false, error: "not_found" };

  const keys = new Set(paper.questions.flatMap((q) => q.parts.map((p) => partKey(q, p))));
  const t = await getTranslations("chat");
  const marker = t("safety.redacted");
  const clean: Record<string, MockAnswer> = {};
  for (const [key, a] of Object.entries(parsed.data)) {
    if (!keys.has(key)) continue;
    clean[key] = {
      answer: redactPersonalData(a.answer, marker).text,
      working: redactPersonalData(a.working, marker).text,
      option: a.option,
    };
  }
  const saved = await transition(attempt, ["in_progress"], { answers: clean });
  return saved ? { ok: true } : { ok: false, error: "closed" };
}

/** Gives up on a mock. It still counts towards the day's limit. */
export async function abandonAttempt(attemptId: string): Promise<{ ok: boolean }> {
  const own = await ownAttempt(attemptId);
  if (!own) return { ok: false };
  return { ok: await transition(own.attempt, ["writing", "ready", "in_progress"], { status: "abandoned" }) };
}

/** Hands the paper in. On-screen mocks must have started; paper mocks never start the clock. */
export async function submitAttempt(attemptId: string): Promise<{ ok: boolean }> {
  const own = await ownAttempt(attemptId);
  if (!own) return { ok: false };
  const { attempt } = own;
  const from: MockStatus[] = attempt.mode === "paper" ? ["ready", "in_progress"] : ["in_progress"];
  return { ok: await transition(attempt, from, { status: "submitted", submitted_at: new Date().toISOString() }) };
}

/**
 * Stores the pages of a paper script, in order. Allowed before handing in, and
 * once after marking for the re-mark of unreadable answers.
 */
export async function saveUploads(
  attemptId: string,
  uploads: unknown,
): Promise<{ ok: boolean; error?: "invalid" | "not_found" }> {
  const own = await ownAttempt(attemptId);
  if (!own) return { ok: false, error: "not_found" };
  const { attempt } = own;
  const checked = validateUploads(uploads, own.studentId, attempt.id);
  if (!checked.ok || attempt.mode !== "paper") return { ok: false, error: "invalid" };
  const from: MockStatus[] = attempt.remark_used ? ["ready", "in_progress"] : ["ready", "in_progress", "marked"];
  const saved = await transition(attempt, from, { uploads: checked.uploads });
  return saved ? { ok: true } : { ok: false, error: "invalid" };
}
