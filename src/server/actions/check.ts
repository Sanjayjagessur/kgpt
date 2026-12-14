"use server";

import { z } from "zod";
import {
  CHECK_RETAKES_PER_DAY,
  CheckBankSchema,
  markCheck,
  shuffled,
  type CheckAnswer,
  type CheckResult,
} from "@/lib/starting-check";
import { getUnitCheck } from "@/server/ai/starting-check";
import { getUnitWithLessons } from "@/server/learning";
import { revisionLocale } from "@/server/revision";
import { requireStudent } from "@/server/session";
import { CheckResultSchema, getCheckState } from "@/server/starting-check";
import { createAdminClient } from "@/server/supabase-admin";

const QuestionsSchema = CheckBankSchema.shape.questions;
const AnswersSchema = z.array(z.number().int().min(-1).max(3).nullable());

type ClientQuestion = { question: string; options: string[] };
type StartResult =
  | { ok: true; attemptId: number; questions: ClientQuestion[]; answers: (CheckAnswer | null)[] }
  | { ok: false; error: "not_found" | "not_ready" | "retake_limit" };

/** Only the question text and options ever go to the browser. */
function forClient(questions: z.infer<typeof QuestionsSchema>): ClientQuestion[] {
  return questions.map((q) => ({ question: q.question, options: q.options }));
}

function padded(stored: unknown, length: number): (CheckAnswer | null)[] {
  const parsed = AnswersSchema.safeParse(stored);
  const answers = parsed.success ? parsed.data : [];
  return Array.from({ length }, (_, i) => answers[i] ?? null);
}

const startSchema = z.object({ unitId: z.uuid(), retake: z.boolean().optional() });

/**
 * Starts the student's starting check for a unit. Resumes an unfinished attempt
 * if there is one; otherwise snapshots the unit's questions into a new attempt
 * (a first attempt, or a retake after a completed one, up to the daily limit).
 */
export async function startCheck(input: z.input<typeof startSchema>): Promise<StartResult> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "not_found" };
  const { unitId, retake } = parsed.data;
  const student = await requireStudent();
  const unit = await getUnitWithLessons(student.id, unitId);
  if (!unit || unit.grade !== student.profile.grade) return { ok: false, error: "not_found" };

  const admin = createAdminClient();
  const state = await getCheckState(student.id, unitId);

  if (state.unfinishedAttemptId !== null) {
    const resumed = await loadAttempt(student.id, state.unfinishedAttemptId);
    if (resumed) return resumed;
  } else if (state.latest) {
    if (!retake) return { ok: false, error: "not_found" };
    if (state.completedToday >= CHECK_RETAKES_PER_DAY) return { ok: false, error: "retake_limit" };
  }

  const locale = revisionLocale(student, unit.subject_id);
  const bank = await getUnitCheck(unitId, locale);
  if (!bank) return { ok: false, error: "not_ready" };

  // Each question keeps its place in the bank, so teachers can count the same question across students.
  const questions = shuffled(bank.questions.map((q, bankIndex) => ({ ...q, bankIndex })));
  const { data, error } = await admin
    .from("check_attempts")
    .insert({ user_id: student.id, unit_id: unitId, locale, questions })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: "not_found" };

  // Two starts at once (e.g. a double mount) must end up on one attempt: keep the oldest.
  const { data: open } = await admin
    .from("check_attempts")
    .select("id")
    .eq("user_id", student.id)
    .eq("unit_id", unitId)
    .is("completed_at", null)
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (open && open.id !== data.id) {
    await admin.from("check_attempts").delete().eq("id", data.id).eq("user_id", student.id);
    const resumed = await loadAttempt(student.id, open.id);
    if (resumed) return resumed;
  }

  return { ok: true, attemptId: data.id, questions: forClient(questions), answers: questions.map(() => null) };
}

async function loadAttempt(studentId: string, attemptId: number): Promise<StartResult | null> {
  const { data } = await createAdminClient()
    .from("check_attempts")
    .select("id, questions, answers")
    .eq("id", attemptId)
    .eq("user_id", studentId)
    .is("completed_at", null)
    .maybeSingle();
  const questions = QuestionsSchema.safeParse(data?.questions);
  if (!data || !questions.success || questions.data.length === 0) return null;
  return {
    ok: true,
    attemptId: data.id,
    questions: forClient(questions.data),
    answers: padded(data.answers, questions.data.length),
  };
}

const saveSchema = z.object({
  attemptId: z.number().int().positive(),
  index: z.number().int().min(0).max(20),
  answer: z.number().int().min(-1).max(3),
});

/** Stores one answer on the student's own unfinished attempt. */
export async function saveCheckAnswer(input: z.input<typeof saveSchema>): Promise<{ ok: boolean }> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const student = await requireStudent();
  const admin = createAdminClient();

  const { data } = await admin
    .from("check_attempts")
    .select("questions, answers")
    .eq("id", parsed.data.attemptId)
    .eq("user_id", student.id)
    .is("completed_at", null)
    .maybeSingle();
  const questions = QuestionsSchema.safeParse(data?.questions);
  if (!data || !questions.success || parsed.data.index >= questions.data.length) return { ok: false };

  const answers = padded(data.answers, questions.data.length);
  answers[parsed.data.index] = parsed.data.answer;
  const { data: saved } = await admin
    .from("check_attempts")
    .update({ answers })
    .eq("id", parsed.data.attemptId)
    .eq("user_id", student.id)
    .is("completed_at", null)
    .select("id");
  return { ok: (saved?.length ?? 0) > 0 };
}

const submitSchema = z.object({ attemptId: z.number().int().positive() });

/** Marks the check on the server. A finished attempt returns its stored result unchanged. */
export async function submitCheck(
  input: z.input<typeof submitSchema>,
): Promise<{ ok: true; result: CheckResult } | { ok: false; error: "incomplete" | "not_found" }> {
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "not_found" };
  const student = await requireStudent();
  const admin = createAdminClient();
  const { attemptId } = parsed.data;

  const read = () =>
    admin
      .from("check_attempts")
      .select("unit_id, questions, answers, result, completed_at")
      .eq("id", attemptId)
      .eq("user_id", student.id)
      .maybeSingle();

  const stored = (row: { result: unknown; completed_at: string | null } | null) => {
    if (!row?.completed_at) return null;
    const result = CheckResultSchema.safeParse(row.result);
    return result.success ? result.data : null;
  };

  const { data: attempt } = await read();
  if (!attempt) return { ok: false, error: "not_found" };
  const done = stored(attempt);
  if (done) return { ok: true, result: done };
  if (attempt.completed_at) return { ok: false, error: "not_found" };

  const questions = QuestionsSchema.safeParse(attempt.questions);
  const answers = padded(attempt.answers, questions.success ? questions.data.length : 0);
  if (!questions.success || answers.some((a) => a === null)) return { ok: false, error: "incomplete" };

  const unit = await getUnitWithLessons(student.id, attempt.unit_id);
  if (!unit) return { ok: false, error: "not_found" };
  const result = markCheck(questions.data, answers as CheckAnswer[], unit.lessons.length);
  if (!result) return { ok: false, error: "incomplete" };

  // Only an unfinished attempt can be completed, so a double click writes once.
  const { data: saved } = await admin
    .from("check_attempts")
    .update({ result, completed_at: new Date().toISOString() })
    .eq("id", attemptId)
    .eq("user_id", student.id)
    .is("completed_at", null)
    .select("id");
  if (saved?.length) return { ok: true, result };

  const winner = stored((await read()).data);
  return winner ? { ok: true, result: winner } : { ok: false, error: "not_found" };
}

const skipSchema = z.object({ unitId: z.uuid() });

/**
 * Opens a unit's lessons when its check cannot be prepared (generation failed).
 * Only allowed while no valid check exists for the unit in the student's check
 * language: a real check can never be skipped. Records a completed attempt with
 * no questions and every lesson to learn.
 */
export async function skipUnavailableCheck(input: z.input<typeof skipSchema>): Promise<{ ok: boolean }> {
  const parsed = skipSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const { unitId } = parsed.data;
  const student = await requireStudent();
  const unit = await getUnitWithLessons(student.id, unitId);
  if (!unit || unit.grade !== student.profile.grade) return { ok: false };

  const locale = revisionLocale(student, unit.subject_id);
  try {
    if (await getUnitCheck(unitId, locale)) return { ok: false };
  } catch {
    return { ok: false };
  }

  // Already open (e.g. a double click): nothing more to record.
  if ((await getCheckState(student.id, unitId)).latest) return { ok: true };

  const result: CheckResult = {
    lessons: unit.lessons.map((l) => ({ position: l.position, status: "learn" })),
    prerequisites: [],
  };
  const { error } = await createAdminClient()
    .from("check_attempts")
    .insert({
      user_id: student.id,
      unit_id: unitId,
      locale,
      questions: [],
      answers: [],
      result,
      completed_at: new Date().toISOString(),
    });
  return { ok: !error };
}
