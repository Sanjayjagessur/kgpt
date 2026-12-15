import type { Insights } from "@/lib/insights";
import type { Json } from "@/lib/supabase/database.types";

/** The weekly report built by private.parent_report in the database. Progress only, never chats. */
export type ParentReport = Insights & {
  firstName: string | null;
  grade: number | null;
  madeOn: string;
  weekSeconds: number;
  weekSecondsPrev: number;
  /** The date only; the exam's name is the student's own words. */
  nextExamOn: string | null;
  streakDays: number;
  unitsMastered: number;
  unitsTotal: number;
  checks: { unitTitle: Json; subjectId: string; known: number; total: number; completedOn: string }[];
  workOn: { unitTitle: Json; subjectId: string; score: number }[];
};

/** Whole minutes, split into hours and minutes. */
export function formatStudyTime(seconds: number): { hours: number; minutes: number } {
  const total = Math.floor(Math.max(0, seconds) / 60);
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}
