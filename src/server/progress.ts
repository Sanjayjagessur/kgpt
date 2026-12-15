import "server-only";

import { isSubjectId, type SubjectId } from "@/config/subjects";
import { parseInsights, type Insights } from "@/lib/insights";
import { addDays, currentStreak, longestStreak } from "@/lib/streak";
import { createClient } from "@/lib/supabase/server";
import type { Student } from "@/server/session";

type Enrolled = Student & { profile: { grade: number } };

export type SubjectProgress = {
  id: SubjectId;
  units: number;
  mastered: number;
  learning: number;
  lessons: number;
  completedLessons: number;
};

export type ProgressOverview = {
  streak: number;
  bestStreak: number;
  /** Seconds studied per day for the last 14 days, oldest first. */
  days: { day: string; seconds: number }[];
  weekSeconds: number;
  totalSeconds: number;
  completedLessons: number;
  masteredUnits: number;
  subjects: SubjectProgress[];
};

export async function getProgressOverview(student: Enrolled, today: string): Promise<ProgressOverview> {
  const supabase = await createClient();
  const [{ data: studyDays }, { data: units }, { data: mastery }, { data: progress }] = await Promise.all([
    supabase.from("study_days").select("day, seconds").eq("user_id", student.id).gt("seconds", 0).order("day"),
    supabase
      .from("units")
      .select("id, subject_id, lessons(id)")
      .eq("grade", student.profile.grade)
      .in("subject_id", student.subjects),
    supabase.from("topic_mastery").select("unit_id, level").eq("user_id", student.id),
    supabase.from("lesson_progress").select("lesson_id, status").eq("user_id", student.id),
  ]);

  // Streaks and time studied.
  const seconds = new Map((studyDays ?? []).map((d) => [d.day, d.seconds]));
  const studied = new Set(seconds.keys());
  const days = Array.from({ length: 14 }, (_, i) => {
    const day = addDays(today, i - 13);
    return { day, seconds: seconds.get(day) ?? 0 };
  });
  const weekSeconds = days.slice(-7).reduce((n, d) => n + d.seconds, 0);
  const totalSeconds = [...seconds.values()].reduce((n, s) => n + s, 0);

  const levels = new Map((mastery ?? []).map((m) => [m.unit_id, m.level]));
  const lessonProgress = new Map((progress ?? []).map((p) => [p.lesson_id, p]));

  const bySubject = new Map<SubjectId, SubjectProgress>(
    student.subjects.map((id) => [id, { id, units: 0, mastered: 0, learning: 0, lessons: 0, completedLessons: 0 }]),
  );
  let completedLessons = 0;
  let masteredUnits = 0;

  for (const unit of units ?? []) {
    if (!isSubjectId(unit.subject_id)) continue;
    const subject = bySubject.get(unit.subject_id);
    if (!subject) continue;

    const level = levels.get(unit.id) ?? "not_started";
    subject.units += 1;
    if (level === "mastered") {
      subject.mastered += 1;
      masteredUnits += 1;
    } else if (level === "learning") subject.learning += 1;

    for (const lesson of unit.lessons) {
      subject.lessons += 1;
      const p = lessonProgress.get(lesson.id);
      if (p?.status !== "completed") continue;
      subject.completedLessons += 1;
      completedLessons += 1;
    }
  }

  return {
    streak: currentStreak(studied, today),
    bestStreak: longestStreak(studied),
    days,
    weekSeconds,
    totalSeconds,
    completedLessons,
    masteredUnits,
    subjects: [...bySubject.values()],
  };
}

/** Where the signed-in student is, their weak topics and strengths. Null when it can't be read. */
export async function getMyInsights(): Promise<Insights | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_progress_insights");
  if (error) {
    console.error("progress insights failed", error.message);
    return null;
  }
  return data ? parseInsights(data) : null;
}
