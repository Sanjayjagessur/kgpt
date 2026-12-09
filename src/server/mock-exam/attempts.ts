import "server-only";

import {
  answerWindowOpen,
  countsTowardLimit,
  effectiveStatus,
  MockPaperSchema,
  type MockMode,
  type MockPaper,
  type MockStatus,
} from "@/lib/mock-exam";
import { isoDay } from "@/lib/streak";
import type { Row } from "@/lib/supabase/database.types";
import { createAdminClient } from "@/server/supabase-admin";

export type AttemptRow = Row<"mock_attempts"> & { mode: MockMode; status: MockStatus };
export type AttemptSummary = {
  id: string;
  mode: MockMode;
  status: MockStatus;
  createdAt: string;
  total: number | null;
  grade: number | null;
};

/** Attempts that are still going: a student may have only one of these. */
export const OPEN_STATUSES: readonly MockStatus[] = ["writing", "ready", "in_progress", "submitted", "marking"];

/** One of the student's attempts. Admin client, always filtered by the student's id. */
export async function getAttempt(studentId: string, attemptId: string): Promise<AttemptRow | null> {
  const { data, error } = await createAdminClient()
    .from("mock_attempts")
    .select("*")
    .eq("user_id", studentId)
    .eq("id", attemptId)
    .maybeSingle();
  if (error) throw new Error(`mock attempt read failed: ${error.message}`);
  return (data as AttemptRow | null) ?? null;
}

/** The student's attempts, newest first. */
export async function listAttempts(studentId: string): Promise<AttemptSummary[]> {
  const { data, error } = await createAdminClient()
    .from("mock_attempts")
    .select("id, mode, status, created_at, total, grade")
    .eq("user_id", studentId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(`mock attempts read failed: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id,
    mode: r.mode as MockMode,
    status: r.status as MockStatus,
    createdAt: r.created_at,
    total: r.total,
    grade: r.grade,
  }));
}

/** Mocks started today (Mauritius day) that count against the daily limit. */
export async function startsToday(studentId: string, now: Date): Promise<number> {
  const since = new Date(now.getTime() - 26 * 3600_000).toISOString();
  const { data, error } = await createAdminClient()
    .from("mock_attempts")
    .select("status, created_at")
    .eq("user_id", studentId)
    .gte("created_at", since);
  if (error) throw new Error(`mock attempts read failed: ${error.message}`);
  const today = isoDay(now);
  return (data ?? []).filter((r) => {
    const created = new Date(r.created_at);
    return countsTowardLimit(effectiveStatus(r.status as MockStatus, created, now)) && isoDay(created) === today;
  }).length;
}

/** The attempt's status with stopped background work (writing, marking) taken into account. */
export function currentStatus(row: AttemptRow, now: Date): MockStatus {
  return effectiveStatus(row.status, new Date(row.created_at), now, {
    markingStartedAt: row.marking_started_at ? new Date(row.marking_started_at) : null,
    hasResult: row.result !== null,
  });
}

/**
 * Records stopped background work: a paper write as failed, marking as
 * "submitted" (or "marked" for a re-mark). Only rows still in the old status
 * are touched, so work that has just finished wins.
 */
export async function settleStaleWrites(rows: AttemptRow[], now: Date): Promise<AttemptRow[]> {
  const admin = createAdminClient();
  return Promise.all(
    rows.map(async (r) => {
      const status = currentStatus(r, now);
      if (status === r.status) return r;
      await admin.from("mock_attempts").update({ status }).eq("id", r.id).eq("status", r.status);
      return { ...r, status };
    }),
  );
}

/** The student's newest unfinished attempt, if any. */
export async function openAttempt(studentId: string, now: Date = new Date()): Promise<AttemptRow | null> {
  const { data, error } = await createAdminClient()
    .from("mock_attempts")
    .select("*")
    .eq("user_id", studentId)
    .in("status", [...OPEN_STATUSES])
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) throw new Error(`mock attempt read failed: ${error.message}`);
  const rows = await settleStaleWrites((data ?? []) as AttemptRow[], now);
  return rows.find((r) => OPEN_STATUSES.includes(r.status)) ?? null;
}

/** A paper with its mark scheme. Server only: never send this to the browser. */
export async function getPaper(paperId: string): Promise<MockPaper | null> {
  const { data, error } = await createAdminClient()
    .from("mock_papers")
    .select("content")
    .eq("id", paperId)
    .maybeSingle();
  if (error) throw new Error(`mock paper read failed: ${error.message}`);
  const parsed = MockPaperSchema.safeParse(data?.content);
  return parsed.success ? parsed.data : null;
}

/**
 * An on-screen paper left open past its deadline (plus grace) is handed in at
 * the deadline, so the student sees marking rather than an exam they can't save.
 */
export async function settleExpired(attempt: AttemptRow, now: Date): Promise<AttemptRow> {
  if (attempt.status !== "in_progress" || !attempt.deadline_at) return attempt;
  if (answerWindowOpen(new Date(attempt.deadline_at), now)) return attempt;
  await createAdminClient()
    .from("mock_attempts")
    .update({ status: "submitted", submitted_at: attempt.deadline_at })
    .eq("id", attempt.id)
    .eq("status", "in_progress");
  return { ...attempt, status: "submitted", submitted_at: attempt.deadline_at };
}
