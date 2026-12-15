import { z } from "zod";
import { SUBJECT_IDS, type SubjectId } from "@/config/subjects";
import { revisionHref } from "@/lib/revision";

/**
 * "Where you are", built by private.progress_insights in the database. The
 * student's Progress page and the parent page both read this, so they always agree.
 */
const subjectId = z.enum(SUBJECT_IDS as unknown as [SubjectId, ...SubjectId[]]);
const title = z.record(z.string(), z.string());

export const LEVELS = ["starting", "needs_work", "getting_there", "strong"] as const;
export type Level = (typeof LEVELS)[number];

const ReasonSchema = z.object({
  kind: z.enum(["quiz", "mock", "exam", "lessons", "check", "flashcards"]),
  value: z.number(),
});
export type Reason = z.infer<typeof ReasonSchema>;

export const InsightsSchema = z.object({
  standing: z.array(
    z.object({
      subjectId,
      level: z.enum(LEVELS),
      mastered: z.number(),
      units: z.number(),
      mock: z.object({ total: z.number(), on: z.string() }).nullable(),
    }),
  ),
  focus: z.array(
    z.object({
      unitId: z.string(),
      unitTitle: title,
      subjectId,
      position: z.number(),
      /** False for a topic from an earlier grade that a mock exam tested. */
      inGrade: z.boolean(),
      reasons: z.array(ReasonSchema).min(1),
    }),
  ),
  strengths: z.array(
    z.object({
      unitId: z.string(),
      unitTitle: title,
      subjectId,
      position: z.number(),
      mastered: z.boolean(),
      percent: z.number().nullable(),
    }),
  ),
});
export type Insights = z.infer<typeof InsightsSchema>;
export type FocusTopic = Insights["focus"][number];

export function parseInsights(data: unknown): Insights | null {
  const parsed = InsightsSchema.safeParse(data);
  if (!parsed.success) console.error("progress insights have an unexpected shape", parsed.error.message);
  return parsed.success ? parsed.data : null;
}

/** Opens the tutor with a first question about this topic ready to send. */
export function tutorHref(subjectId: string, unitId: string): string {
  return `/chat?subject=${subjectId}&unit=${unitId}`;
}

/** The one next step for a weak topic, from its first reason. Earlier-grade topics have no unit page, so they go to the tutor. */
export function focusAction(topic: FocusTopic): { href: string; label: "study" | "revise" | "tutor" | "cards" } {
  if (!topic.inGrade) return { href: tutorHref(topic.subjectId, topic.unitId), label: "tutor" };
  const kind = topic.reasons[0].kind;
  if (kind === "check" || kind === "lessons")
    return { href: `/learn/${topic.subjectId}/${topic.unitId}`, label: "study" };
  if (kind === "flashcards") return { href: revisionHref(topic.subjectId, topic.unitId, "flashcards"), label: "cards" };
  return { href: revisionHref(topic.subjectId, topic.unitId), label: "revise" };
}

/** This week against the week before, in whole minutes; under 5 minutes either way counts as the same. */
export function weekChange(
  seconds: number,
  previous: number,
): { kind: "more" | "less" | "same"; minutes: number } | null {
  if (seconds < 60 && previous < 60) return null;
  const minutes = Math.round((seconds - previous) / 60);
  if (Math.abs(minutes) < 5) return { kind: "same", minutes: 0 };
  return { kind: minutes > 0 ? "more" : "less", minutes: Math.abs(minutes) };
}

/** How many different "How you can help" tips each reason has (family.help.<kind>.<n>). */
const TIPS: Record<Reason["kind"], number> = { quiz: 3, mock: 3, exam: 1, lessons: 1, check: 1, flashcards: 1 };

export type HelpTip = `${Reason["kind"]}.1` | `${"quiz" | "mock"}.${2 | 3}`;

/** A tip per topic for parents, varied when several topics share the same reason. */
export function helpTips(focus: Pick<FocusTopic, "reasons">[]): HelpTip[] {
  const used = new Map<Reason["kind"], number>();
  return focus.map(({ reasons: [{ kind }] }) => {
    const n = used.get(kind) ?? 0;
    used.set(kind, n + 1);
    return `${kind}.${(n % TIPS[kind]) + 1}` as HelpTip;
  });
}
