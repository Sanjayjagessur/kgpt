import { z } from "zod";

/**
 * NCE Mathematics mock exams (Grade 9). Format from the MES N510 specimen paper
 * and the NCE 2025 paper: 2 hours, 100 marks, no calculator.
 * See docs/superpowers/specs/2026-12-09-mock-exam-design.md §2.
 */
export const MOCK_SUBJECT = "mathematics";
export const MOCK_GRADE = 9;
export const MOCK_DURATION_MS = 120 * 60_000;
export const MOCK_TOTAL_MARKS = 100;
export const MOCK_MCQ_PARTS = 10;
export const MOCK_MIN_QUESTIONS = 25;
export const MOCK_MAX_QUESTIONS = 35;
export const MOCK_STARTS_PER_DAY = 2;
/** Saves arriving up to this long after the deadline are still accepted (slow networks). */
export const MOCK_GRACE_MS = 120_000;
export const MOCK_MAX_UPLOADS = 30;
/** Share of the paper's marks per level, in percent, and the allowed deviation. */
export const LEVEL_TARGETS = { basic: 50, intermediate: 20, proficient: 30 } as const;
export const LEVEL_TOLERANCE = 10;
/** Longest typed answer or working, in characters. */
export const MOCK_MAX_ANSWER_CHARS = 2000;

export type MockStatus =
  "writing" | "ready" | "in_progress" | "submitted" | "marking" | "marked" | "failed" | "abandoned";
export type MockMode = "screen" | "paper";
export const MOCK_STATUSES: readonly MockStatus[] = [
  "writing",
  "ready",
  "in_progress",
  "submitted",
  "marking",
  "marked",
  "failed",
  "abandoned",
];

export const MarkPointSchema = z.object({
  point: z.string().describe("What the examiner rewards, e.g. 'Correct method: 3 × 4 = 12' or 'Answer: 12 cm'"),
  marks: z.number().int().describe("Marks for this point (1 or more)"),
  kind: z
    .enum(["method", "accuracy", "answer"])
    .describe(
      "method: credit for correct working even if the answer is wrong; accuracy: a correct intermediate value; answer: the final answer",
    ),
});
export type MarkPoint = z.infer<typeof MarkPointSchema>;

export const MockPartSchema = z.object({
  label: z.string().describe("'' when the question has a single part, otherwise 'a', 'b', 'b(i)'…"),
  text: z.string().describe("Markdown; maths in $...$; figures as ```svg or ```plot blocks"),
  marks: z.number().int().describe("Marks for this part; equals the sum of its mark scheme"),
  answerUnit: z.string().describe("Unit printed after the answer line (cm, Rs, °, …) or ''"),
  options: z.array(z.string()).describe("Exactly 4 options for a multiple-choice part, otherwise empty"),
  correctOption: z.number().int().describe("Index 0–3 of the correct option for multiple choice, otherwise -1"),
  markScheme: z.array(MarkPointSchema),
  modelAnswer: z.string().describe("Full worked solution in Markdown"),
});
export type MockPart = z.infer<typeof MockPartSchema>;

export const MockQuestionSchema = z.object({
  number: z.number().int().describe("Question number, 1, 2, 3… in paper order"),
  stem: z.string().describe("Shared text before the parts (Markdown), or ''"),
  type: z.enum(["mcq", "short", "structured"]),
  level: z.enum(["basic", "intermediate", "proficient"]),
  unitId: z.string().describe("The id of the unit this question tests, copied exactly from the list given"),
  parts: z.array(MockPartSchema),
});
export type MockQuestion = z.infer<typeof MockQuestionSchema>;

export const MockPaperSchema = z.object({
  questions: z
    .array(MockQuestionSchema)
    .describe(
      "25 to 35 questions, 100 marks in total, getting harder through the paper; exactly 10 one-mark multiple-choice parts with 4 options; about 50% of marks basic, 20% intermediate, 30% proficient",
    ),
});
export type MockPaper = z.infer<typeof MockPaperSchema>;

export function partKey(q: Pick<MockQuestion, "number">, p: Pick<MockPart, "label">): string {
  return `${q.number}${p.label}`;
}

function isMcq(p: MockPart) {
  return p.options.length > 0;
}

/**
 * Deals the units out to the sections so no two sections test the same unit:
 * bigger sections (by weight) get more units, and each grade is spread across
 * sections. Shuffled, so each paper differs. With fewer units than sections,
 * every section gets them all.
 */
export function splitUnits<T extends { grade: number }>(
  units: readonly T[],
  weights: readonly number[],
  random: () => number = Math.random,
): T[][] {
  if (units.length < weights.length) return weights.map(() => [...units]);
  const shuffled = [...units];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  shuffled.sort((a, b) => a.grade - b.grade); // stable: shuffled within each grade
  const groups: T[][] = weights.map(() => []);
  // Each grade is dealt starting from a different section, so small sections still see every grade.
  const offset = Math.floor(random() * weights.length);
  let grade = -1;
  let start = offset;
  for (const unit of shuffled) {
    if (unit.grade !== grade) {
      grade = unit.grade;
      start = (start + 1) % weights.length;
    }
    // The section furthest below its share takes the unit; ties go round from `start`.
    let best = -1;
    for (let k = 0; k < weights.length; k++) {
      const i = (start + k) % weights.length;
      const hasGrade = groups[i].some((u) => u.grade === grade);
      if (best === -1) {
        best = i;
        continue;
      }
      const bestHas = groups[best].some((u) => u.grade === grade);
      if (hasGrade !== bestHas) {
        if (!hasGrade) best = i;
        continue;
      }
      if (groups[i].length / weights[i] < groups[best].length / weights[best]) best = i;
    }
    groups[best].push(unit);
  }
  return groups;
}

/** Most parts in one basic short-answer question ((a), (b), (c)). */
export const MOCK_SHORT_MAX_PARTS = 3;

/** A question with several parts labels each one, and no label twice. */
export function questionProblem(q: MockQuestion): string | null {
  if (q.parts.length < 2) return null;
  const labels = q.parts.map((p) => p.label.trim());
  if (labels.some((l) => !l) || new Set(labels).size !== labels.length) return `question ${q.number}: part labels`;
  return null;
}

/** Most marks for a one-part basic short answer (method marks, not a long problem). */
export const MOCK_SHORT_MAX_MARKS = 5;

/** Fewest one-mark short answers section B opens with, like the real paper. */
export const MOCK_ONE_MARK_MIN = 5;

/**
 * NCE rule for basic short answers: a question with two or more parts gives one
 * mark per part. Section B also opens with a run of one-mark items.
 */
export function basicShortAnswerProblem(questions: readonly MockQuestion[]): string | null {
  for (const q of questions) {
    if (q.parts.length > MOCK_SHORT_MAX_PARTS) return `question ${q.number}: ${q.parts.length} parts`;
    if (q.parts.length > 1 && q.parts.some((p) => p.marks !== 1)) return `question ${q.number}: one mark per part`;
    if (q.parts.length === 1 && q.parts[0].marks > MOCK_SHORT_MAX_MARKS)
      return `question ${q.number}: ${q.parts[0].marks} marks in one part`;
  }
  const oneMark = questions.filter((q) => q.parts.length === 1 && q.parts[0].marks === 1).length;
  if (oneMark < MOCK_ONE_MARK_MIN) return `${oneMark} one-mark items`;
  return null;
}

/** Checks one part's marks, mark scheme and options; null when the part is usable. */
export function partProblem(p: MockPart): string | null {
  if (!Number.isInteger(p.marks) || p.marks < 1) return "marks";
  if (p.markScheme.length === 0 || p.markScheme.some((m) => !Number.isInteger(m.marks) || m.marks < 1)) {
    return "mark scheme";
  }
  if (p.markScheme.reduce((n, m) => n + m.marks, 0) !== p.marks) return "scheme total";
  if (isMcq(p)) {
    if (p.options.length !== 4) return "options";
    if (!Number.isInteger(p.correctOption) || p.correctOption < 0 || p.correctOption > 3) return "correct option";
    if (p.marks !== 1) return "mcq marks";
  } else if (p.correctOption !== -1) {
    return "correct option without options";
  }
  return null;
}

/** Checks a generated paper against the NCE format. */
export function validatePaper(
  paper: MockPaper,
  unitIds: ReadonlySet<string>,
): { ok: true } | { ok: false; reason: string } {
  const qs = paper.questions;
  if (qs.length < MOCK_MIN_QUESTIONS || qs.length > MOCK_MAX_QUESTIONS)
    return { ok: false, reason: `${qs.length} questions` };

  const numbers = new Set<number>();
  const keys = new Set<string>();
  const levelMarks = { basic: 0, intermediate: 0, proficient: 0 };
  let total = 0;
  let mcqParts = 0;
  for (const q of qs) {
    if (numbers.has(q.number)) return { ok: false, reason: `question ${q.number} repeated` };
    numbers.add(q.number);
    if (!unitIds.has(q.unitId)) return { ok: false, reason: `question ${q.number}: unknown unit` };
    if (q.parts.length === 0) return { ok: false, reason: `question ${q.number}: no parts` };
    for (const p of q.parts) {
      const key = partKey(q, p);
      if (keys.has(key)) return { ok: false, reason: `part ${key} repeated` };
      keys.add(key);
      const problem = partProblem(p);
      if (problem) return { ok: false, reason: `part ${key}: ${problem}` };
      if (isMcq(p)) mcqParts++;
      total += p.marks;
      levelMarks[q.level] += p.marks;
    }
  }
  if (total !== MOCK_TOTAL_MARKS) return { ok: false, reason: `total ${total}` };
  if (mcqParts !== MOCK_MCQ_PARTS) return { ok: false, reason: `${mcqParts} mcq parts` };
  for (const level of Object.keys(LEVEL_TARGETS) as (keyof typeof LEVEL_TARGETS)[]) {
    const share = (levelMarks[level] / total) * 100;
    if (Math.abs(share - LEVEL_TARGETS[level]) > LEVEL_TOLERANCE) return { ok: false, reason: `${level} at ${share}%` };
  }
  return { ok: true };
}

export type ClientPart = Pick<MockPart, "label" | "text" | "marks" | "answerUnit" | "options">;
export type ClientQuestion = Pick<MockQuestion, "number" | "stem" | "type"> & { parts: ClientPart[] };
export type ClientPaper = { questions: ClientQuestion[] };

/** What the browser may see before marking: no answers, mark schemes or units. */
export function paperForClient(paper: MockPaper): ClientPaper {
  return {
    questions: paper.questions.map((q) => ({
      number: q.number,
      stem: q.stem,
      type: q.type,
      parts: q.parts.map((p) => ({
        label: p.label,
        text: p.text,
        marks: p.marks,
        answerUnit: p.answerUnit,
        options: p.options,
      })),
    })),
  };
}

export const MockAnswerSchema = z.object({
  answer: z.string().max(MOCK_MAX_ANSWER_CHARS),
  working: z.string().max(MOCK_MAX_ANSWER_CHARS),
  option: z.number().int().min(0).max(3).nullable(),
});
export type MockAnswer = z.infer<typeof MockAnswerSchema>;
export const MockAnswersSchema = z.record(z.string(), MockAnswerSchema);

export type PartMark = {
  key: string;
  awarded: number;
  marks: number;
  comment: string;
  readable: boolean;
  transcription: string;
  page: number | null;
};

export type MockResult = {
  parts: PartMark[];
  total: number;
  grade: number;
  weakUnits: { unitId: string; lost: number }[];
};

export const MockResultSchema = z.object({
  parts: z.array(
    z.object({
      key: z.string(),
      awarded: z.number(),
      marks: z.number(),
      comment: z.string(),
      readable: z.boolean(),
      transcription: z.string(),
      page: z.number().nullable(),
    }),
  ),
  total: z.number(),
  grade: z.number(),
  weakUnits: z.array(z.object({ unitId: z.string(), lost: z.number() })),
});

/** Marks multiple-choice parts in code: 1 for the correct option, 0 otherwise. */
export function markMcq(paper: MockPaper, answers: Record<string, MockAnswer>): Map<string, Omit<PartMark, "marks">> {
  const out = new Map<string, Omit<PartMark, "marks">>();
  for (const q of paper.questions) {
    for (const p of q.parts) {
      if (!isMcq(p)) continue;
      const key = partKey(q, p);
      const option = answers[key]?.option ?? null;
      out.set(key, {
        key,
        awarded: option === p.correctOption ? p.marks : 0,
        comment: "",
        readable: true,
        transcription: option === null ? "" : (p.options[option] ?? ""),
        page: null,
      });
    }
  }
  return out;
}

/** Builds the result from per-part marks. Marks are clamped and the total recomputed here, never trusted. */
export function combineResult(paper: MockPaper, marks: Map<string, Omit<PartMark, "marks">>): MockResult {
  const parts: PartMark[] = [];
  const lost = new Map<string, number>();
  for (const q of paper.questions) {
    for (const p of q.parts) {
      const key = partKey(q, p);
      const m = marks.get(key);
      const raw = Number.isFinite(m?.awarded) ? (m!.awarded as number) : 0;
      const awarded = Math.max(0, Math.min(p.marks, Math.round(raw)));
      parts.push({
        key,
        awarded,
        marks: p.marks,
        comment: m?.comment ?? "",
        readable: m?.readable ?? true,
        transcription: m?.transcription ?? "",
        page: m?.page ?? null,
      });
      if (awarded < p.marks) lost.set(q.unitId, (lost.get(q.unitId) ?? 0) + p.marks - awarded);
    }
  }
  const total = parts.reduce((n, p) => n + p.awarded, 0);
  const weakUnits = [...lost.entries()].map(([unitId, l]) => ({ unitId, lost: l })).sort((a, b) => b.lost - a.lost);
  return { parts, total, grade: gradeFor(total), weakUnits };
}

/** Applies a re-mark: only parts that were unreadable before take the new marks. */
export function mergeRemark(
  previous: MockResult,
  paper: MockPaper,
  remarked: Map<string, Omit<PartMark, "marks">>,
): MockResult {
  const marks = new Map<string, Omit<PartMark, "marks">>();
  for (const p of previous.parts) {
    const next = !p.readable ? remarked.get(p.key) : undefined;
    marks.set(p.key, next ?? p);
  }
  return combineResult(paper, marks);
}

/** NCE numerical grade for a mark out of 100. */
export function gradeFor(total: number): 1 | 2 | 3 | 4 | 5 | 6 | 7 {
  if (total >= 85) return 1;
  if (total >= 75) return 2;
  if (total >= 65) return 3;
  if (total >= 55) return 4;
  if (total >= 45) return 5;
  if (total >= 35) return 6;
  return 7;
}

/** Lowest mark for each grade 1–6, for the results screen. */
export const GRADE_FLOORS = [85, 75, 65, 55, 45, 35] as const;

export function answerWindowOpen(deadline: Date, now: Date): boolean {
  return now.getTime() <= deadline.getTime() + MOCK_GRACE_MS;
}

/** Failed paper writing doesn't count against the daily limit. */
export function countsTowardLimit(status: MockStatus): boolean {
  return status !== "failed";
}

/**
 * A paper is written in the background within the route's 300 s limit. If the
 * function is killed, its error handler never runs and the attempt would stay
 * "writing" forever; after this long it counts as failed instead.
 */
export const MOCK_WRITING_STALE_MS = 6 * 60_000;

/** Marking runs inside one request (300 s limit); past this it was stopped and can run again. */
export const MOCK_MARKING_STALE_MS = 6 * 60_000;

/**
 * The status to act on. A background write that was stopped counts as failed;
 * marking that was stopped goes back to "submitted" (or "marked" for a re-mark,
 * whose earlier result stands).
 */
export function effectiveStatus(
  status: MockStatus,
  createdAt: Date,
  now: Date,
  marking?: { markingStartedAt: Date | null; hasResult: boolean },
): MockStatus {
  if (status === "writing" && now.getTime() - createdAt.getTime() > MOCK_WRITING_STALE_MS) return "failed";
  if (status === "marking" && marking) {
    const since = marking.markingStartedAt?.getTime() ?? 0;
    if (now.getTime() - since > MOCK_MARKING_STALE_MS) return marking.hasResult ? "marked" : "submitted";
  }
  return status;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** A page of a paper script, stored at attachments/<user>/mock/<attempt>/<uuid>.<ext>. */
export const MockUploadSchema = z.object({
  path: z.string().regex(new RegExp(`^${UUID}/mock/${UUID}/${UUID}\.(png|jpg|webp|gif|pdf)$`)),
  name: z.string().trim().min(1).max(200),
  type: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"]),
});
export type MockUpload = z.infer<typeof MockUploadSchema>;

/** Between 1 and MOCK_MAX_UPLOADS pages, every one in this student's folder for this attempt. */
export function validateUploads(
  uploads: unknown,
  userId: string,
  attemptId: string,
): { ok: true; uploads: MockUpload[] } | { ok: false } {
  const parsed = z.array(MockUploadSchema).min(1).max(MOCK_MAX_UPLOADS).safeParse(uploads);
  if (!parsed.success) return { ok: false };
  const folder = `${userId}/mock/${attemptId}/`;
  if (!parsed.data.every((u) => u.path.startsWith(folder))) return { ok: false };
  return { ok: true, uploads: parsed.data };
}
