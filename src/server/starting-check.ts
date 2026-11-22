import "server-only";

import { cache } from "react";
import { z } from "zod";
import { checkGate, type CheckGate, type CheckResult } from "@/lib/starting-check";
import { createAdminClient } from "@/server/supabase-admin";

export const CheckResultSchema = z.object({
  lessons: z.array(z.object({ position: z.number().int(), status: z.enum(["known", "learn"]) })),
  prerequisites: z.array(z.object({ skill: z.string(), status: z.enum(["ok", "refresh"]) })),
});

export type CheckState = {
  gate: CheckGate;
  latest: { attemptId: number; completedAt: string; result: CheckResult } | null;
  unfinishedAttemptId: number | null;
  completedToday: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Where a student stands with a unit's starting check. Admin client (students
 * cannot read the tables), so every query is filtered by `studentId`.
 */
export const getCheckState = cache(async (studentId: string, unitId: string): Promise<CheckState> => {
  const admin = createAdminClient();
  const since = new Date(Date.now() - DAY_MS).toISOString();

  const [latestRes, unfinishedRes, todayRes, lessonsRes] = await Promise.all([
    admin
      .from("check_attempts")
      .select("id, completed_at, result")
      .eq("user_id", studentId)
      .eq("unit_id", unitId)
      .not("completed_at", "is", null)
      .order("completed_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("check_attempts")
      .select("id")
      .eq("user_id", studentId)
      .eq("unit_id", unitId)
      .is("completed_at", null)
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle(),
    admin
      .from("check_attempts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", studentId)
      .eq("unit_id", unitId)
      .gte("completed_at", since),
    admin.from("lessons").select("id").eq("unit_id", unitId),
  ]);
  for (const res of [latestRes, unfinishedRes, todayRes, lessonsRes]) {
    if (res.error) throw new Error(`check state read failed: ${res.error.message}`);
  }

  const lessonIds = (lessonsRes.data ?? []).map((l) => l.id);
  let hasLessonProgress = false;
  if (lessonIds.length > 0) {
    const { data, error } = await admin
      .from("lesson_progress")
      .select("lesson_id")
      .eq("user_id", studentId)
      .in("lesson_id", lessonIds)
      .limit(1);
    if (error) throw new Error(`check state read failed: ${error.message}`);
    hasLessonProgress = (data?.length ?? 0) > 0;
  }

  const parsed = latestRes.data ? CheckResultSchema.safeParse(latestRes.data.result) : null;
  const latest =
    latestRes.data?.completed_at && parsed?.success
      ? { attemptId: latestRes.data.id, completedAt: latestRes.data.completed_at, result: parsed.data }
      : null;

  return {
    gate: checkGate({ hasCompletedCheck: latest !== null, hasLessonProgress }),
    latest,
    unfinishedAttemptId: unfinishedRes.data?.id ?? null,
    completedToday: todayRes.count ?? 0,
  };
});
