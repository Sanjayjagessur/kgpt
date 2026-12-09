import "server-only";

import { countsTowardLimit, MockPaperSchema, type MockMode, type MockPaper, type MockStatus } from "@/lib/mock-exam";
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
  return (data ?? []).filter((r) => countsTowardLimit(r.status as MockStatus) && isoDay(new Date(r.created_at)) === today)
    .length;
}

/** The student's newest unfinished attempt, if any. */
export async function openAttempt(studentId: string): Promise<AttemptRow | null> {
  const { data, error } = await createAdminClient()
    .from("mock_attempts")
    .select("*")
    .eq("user_id", studentId)
    .in("status", [...OPEN_STATUSES])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`mock attempt read failed: ${error.message}`);
  return (data as AttemptRow | null) ?? null;
}

/** A paper with its mark scheme. Server only: never send this to the browser. */
export async function getPaper(paperId: string): Promise<MockPaper | null> {
  const { data, error } = await createAdminClient().from("mock_papers").select("content").eq("id", paperId).maybeSingle();
  if (error) throw new Error(`mock paper read failed: ${error.message}`);
  const parsed = MockPaperSchema.safeParse(data?.content);
  return parsed.success ? parsed.data : null;
}
