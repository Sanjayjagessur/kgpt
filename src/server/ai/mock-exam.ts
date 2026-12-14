import "server-only";

import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { layoutPlot } from "@/lib/figures/plot";
import { sanitizeSvg } from "@/lib/figures/svg";
import {
  MOCK_GRADE,
  MOCK_SUBJECT,
  MockQuestionSchema,
  paperForClient,
  partKey,
  basicShortAnswerProblem,
  partProblem,
  questionProblem,
  splitUnits,
  validatePaper,
  type MockPaper,
  type MockQuestion,
} from "@/lib/mock-exam";
import { localized } from "@/lib/supabase/database.types";
import { createAdminClient } from "@/server/supabase-admin";
import { anthropic } from "./client";
import { trackAiCall } from "./usage-log";
import { MODELS } from "./models";
import {
  MOCK_COMPARE_SYSTEM,
  MOCK_PAPER_SYSTEM,
  MOCK_REPEAT_SYSTEM,
  MOCK_SOLVE_SYSTEM,
  mockComparePrompt,
  mockRepeatPrompt,
  mockSectionPrompt,
  mockRewritePrompt,
  mockSolvePrompt,
  type MockSection,
} from "./prompts/mock-exam";

export class MockGenerationError extends Error {}

/** Rounds of rewriting questions whose answers the checker disputes, before giving up. */
const MAX_REWRITE_ROUNDS = 2;
/** More disputed questions than this and the paper is dropped rather than patched. */
const MAX_DISPUTED_QUESTIONS = 10;
/** Questions per parallel answer-check request. */
const CHECK_GROUP = 8;
/** No rewrite round starts after this long: the route is stopped at 300 s. */
const REWRITE_DEADLINE_MS = 190_000;

type UnitForPrompt = { id: string; grade: number; title: string; lessons: string[] };

async function loadUnits(): Promise<UnitForPrompt[]> {
  const { data, error } = await createAdminClient()
    .from("units")
    .select("id, grade, position, title, lessons(position, title)")
    .eq("subject_id", MOCK_SUBJECT)
    .in("grade", [7, 8, MOCK_GRADE])
    .order("grade")
    .order("position");
  if (error || !data?.length) throw new MockGenerationError(`units read failed: ${error?.message ?? "none"}`);
  return data.map((u) => ({
    id: u.id,
    grade: u.grade,
    title: localized(u.title, "en"),
    lessons: [...u.lessons].sort((a, b) => a.position - b.position).map((l) => localized(l.title, "en")),
  }));
}

function logUsage(step: string, started: number, usage: { input_tokens: number; output_tokens: number }) {
  console.info(
    `mock ${step}: ${Math.round((Date.now() - started) / 1000)}s, in ${usage.input_tokens}, out ${usage.output_tokens}`,
  );
}

const FIGURE_BLOCK = /^\s{0,3}```\s*(svg|plot)\s*\n([\s\S]*?)^\s{0,3}```\s*$/gim;

/** Figures that the app can't draw (fail the SVG allowlist or plot spec). */
function brokenFigure(markdown: string): boolean {
  for (const m of markdown.matchAll(FIGURE_BLOCK)) {
    const ok = m[1].toLowerCase() === "svg" ? sanitizeSvg(m[2]) !== null : layoutPlot(m[2]) !== null;
    if (!ok) return true;
  }
  return false;
}

function questionsWithBrokenFigures(paper: MockPaper): Map<number, string> {
  const out = new Map<number, string>();
  for (const q of paper.questions) {
    if (brokenFigure(q.stem) || q.parts.some((p) => brokenFigure(p.text))) {
      out.set(q.number, "its figure could not be drawn; draw it again following the figure conventions exactly");
    }
  }
  return out;
}

/**
 * The NCE paper's shape, fixed in code so the level split holds by construction:
 * 10 + 40 basic, 20 intermediate, 30 proficient = 100 marks, 26–33 questions.
 */
const SECTIONS: MockSection[] = [
  {
    id: "A",
    questions: [10, 10],
    marks: 10,
    level: "basic",
    brief:
      'Section A, multiple choice: exactly 10 questions of type "mcq", each with a single one-mark part with 4 options and one correct answer (label ""). Basic recall and simple skills, spread across your units.',
  },
  {
    id: "B",
    questions: [9, 14],
    marks: 40,
    level: "basic",
    brief:
      'Section B, basic short answers: questions of type "short" (no multiple choice). Start with 6 one-mark items, each a single part (work out, simplify, convert, state). Then short questions: a question with 2 or 3 parts (a), (b), (c) gives exactly 1 mark per part, each part testing something different; a one-part question is worth 2 to 5 marks and gives method marks. For example: 6 one-mark items, 2 three-part questions and 6 one-part questions of 4 or 5 marks.',
  },
  {
    id: "C",
    questions: [3, 5],
    marks: 20,
    level: "intermediate",
    brief:
      'Section C, intermediate: questions of type "short" or "structured" (no multiple choice) applying skills to routine problems in context, worth 3 to 6 marks each, with method marks.',
  },
  {
    id: "D",
    questions: [4, 6],
    marks: 30,
    level: "proficient",
    brief:
      'Section D, proficient: questions of type "structured" (no multiple choice), each with 2 to 4 parts that build on each other, worth 5 to 8 marks each, ending with the most demanding, non-routine problems of the paper (reasoning, multi-step problems, interpreting results).',
  },
];

const SectionSchema = z.object({
  questions: z.array(MockQuestionSchema).describe("The questions of this section only"),
});

function sectionProblem(section: MockSection, questions: MockQuestion[]): string | null {
  const [min, max] = section.questions;
  if (questions.length < min || questions.length > max) return `${questions.length} questions`;
  for (const q of questions) {
    const problem = questionProblem(q);
    if (problem) return problem;
  }
  const parts = questions.flatMap((q) => q.parts);
  for (const p of parts) {
    const problem = partProblem(p);
    if (problem) return `part ${p.label || "?"}: ${problem}`;
  }
  const marks = parts.reduce((n, p) => n + p.marks, 0);
  if (marks !== section.marks) return `${marks} marks`;
  if (questions.some((q) => q.level !== section.level)) return "wrong level";
  const mcq = parts.filter((p) => p.options.length > 0).length;
  if (section.id === "A" ? mcq !== 10 || parts.length !== 10 : mcq !== 0) return `${mcq} multiple-choice parts`;
  if (section.id === "B") return basicShortAnswerProblem(questions);
  return null;
}

/** Writes one section, once more if it comes back the wrong shape. */
async function writeSection(section: MockSection, units: UnitForPrompt[]): Promise<MockQuestion[]> {
  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    // Streamed: the SDK requires streaming for long requests.
    const stream = anthropic().messages.stream({
      model: MODELS.main,
      max_tokens: 32000,
      system: [{ type: "text", text: MOCK_PAPER_SYSTEM, cache_control: { type: "ephemeral" } }],
      output_config: { effort: "low", format: zodOutputFormat(SectionSchema) },
      messages: [
        {
          role: "user",
          content: mockSectionPrompt({ section, units, others: SECTIONS.filter((s) => s.id !== section.id) }),
        },
      ],
    });
    let problem: string;
    try {
      const response = await trackAiCall("mock_paper", MODELS.main, () => stream.finalMessage());
      logUsage(`section ${section.id}`, started, response.usage);
      const questions = response.parsed_output?.questions;
      problem = questions ? (sectionProblem(section, questions) ?? "") : `no output (${response.stop_reason})`;
      if (!problem && questions) return questions;
    } catch (err) {
      const m = stream.currentMessage;
      problem = `${(err as Error).message.slice(0, 120)} (stop ${m?.stop_reason ?? "?"}, out ${m?.usage.output_tokens ?? "?"})`;
    }
    if (attempt === 2) throw new MockGenerationError(`section ${section.id} failed twice: ${problem}`);
    console.warn(`mock section ${section.id} unusable, writing again: ${problem}`);
  }
}

/** Writes all sections in parallel and joins them into one paper, numbered 1, 2, 3… */
async function generatePaper(units: UnitForPrompt[]): Promise<MockPaper> {
  // Each section tests its own units, so sections written in parallel don't repeat each other.
  const shares = splitUnits(
    units,
    SECTIONS.map((s) => s.questions[1]),
  );
  const sections = await Promise.all(SECTIONS.map((s, i) => writeSection(s, shares[i])));
  let n = 0;
  return { questions: sections.flat().map((q) => ({ ...q, number: ++n })) };
}

const SolveSchema = z.object({
  answers: z.array(
    z.object({
      key: z.string().describe("The part id, e.g. P7"),
      finalAnswer: z.string().describe("Final answer, simplified, with units"),
      option: z
        .number()
        .int()
        .nullable()
        .describe("For multiple choice: index 0–3 of the correct option; otherwise null"),
      problem: z.string().describe("Empty, or what is wrong or ambiguous about the part"),
    }),
  ),
});

const CompareSchema = z.object({
  disagree: z.array(z.string()).describe("Ids (P1, P2, …) of the parts whose answers disagree"),
});

/**
 * Solves the given questions independently and returns the numbers of the
 * questions whose mark scheme it disagrees with, with the reason.
 */
async function disputedQuestions(questions: MockQuestion[]): Promise<Map<number, string>> {
  const started = Date.now();
  const client = paperForClient({ questions });
  const solved = await trackAiCall("mock_paper", MODELS.main, () =>
    anthropic().messages.parse({
      model: MODELS.main,
      max_tokens: 16000,
      system: MOCK_SOLVE_SYSTEM,
      output_config: { effort: "medium", format: zodOutputFormat(SolveSchema) },
      messages: [{ role: "user", content: mockSolvePrompt(client) }],
    }),
  );
  logUsage("solve", started, solved.usage);
  if (!solved.parsed_output) throw new MockGenerationError(`answer check failed: ${solved.stop_reason}`);
  const normalise = (id: string) =>
    id
      .trim()
      .toUpperCase()
      .replace(/^\[|\]$/g, "");
  const byId = new Map(solved.parsed_output.answers.map((a) => [normalise(a.key), a]));

  const disputed = new Map<number, string>();
  const toCompare: { key: string; scheme: string; checker: string; problem: string }[] = [];
  const questionOf = new Map<string, number>();
  const partOf = new Map<string, string>();
  let n = 0;
  for (const q of questions) {
    for (const p of q.parts) {
      const id = `P${++n}`; // same order as mockSolvePrompt
      questionOf.set(id, q.number);
      partOf.set(id, partKey(q, p));
      const a = byId.get(id);
      if (!a) {
        disputed.set(q.number, "the checker could not answer it");
        continue;
      }
      if (p.options.length) {
        if (a.option !== p.correctOption || a.problem.trim()) {
          disputed.set(q.number, `the checker chose option ${a.option ?? "none"}${a.problem ? ` (${a.problem})` : ""}`);
        }
        continue;
      }
      const scheme =
        p.markScheme
          .filter((m) => m.kind === "answer")
          .map((m) => m.point)
          .join("; ") || p.modelAnswer;
      toCompare.push({ key: id, scheme, checker: a.finalAnswer, problem: a.problem.trim() });
    }
  }

  if (toCompare.length) {
    const startedCompare = Date.now();
    const compared = await trackAiCall("mock_paper", MODELS.main, () =>
      anthropic().messages.parse({
        model: MODELS.main,
        max_tokens: 2000,
        system: MOCK_COMPARE_SYSTEM,
        output_config: { effort: "low", format: zodOutputFormat(CompareSchema) },
        messages: [{ role: "user", content: mockComparePrompt(toCompare) }],
      }),
    );
    logUsage("compare", startedCompare, compared.usage);
    if (!compared.parsed_output) throw new MockGenerationError(`answer compare failed: ${compared.stop_reason}`);
    for (const raw of compared.parsed_output.disagree) {
      const id = normalise(raw);
      const n = questionOf.get(id);
      const item = toCompare.find((t) => t.key === id);
      if (n !== undefined && !disputed.has(n)) {
        disputed.set(
          n,
          `part ${partOf.get(id)}: the mark scheme says "${item?.scheme ?? "?"}" but an independent solution gave "${item?.checker ?? "?"}"${item?.problem ? ` (${item.problem})` : ""}`,
        );
      }
    }
  }
  return disputed;
}

/** Same number, type, level, unit, part labels and marks: the replacement keeps the paper's shape. */
function sameShape(a: MockQuestion, b: MockQuestion) {
  return (
    a.number === b.number &&
    a.type === b.type &&
    a.level === b.level &&
    a.unitId === b.unitId &&
    a.parts.length === b.parts.length &&
    a.parts.every(
      (p, i) =>
        p.label === b.parts[i].label &&
        p.marks === b.parts[i].marks &&
        p.options.length > 0 === b.parts[i].options.length > 0,
    )
  );
}

const RepeatSchema = z.object({
  repeats: z.array(
    z.object({
      question: z.number().int().describe("The later question number of the pair"),
      repeats: z.number().int().describe("The earlier question it repeats"),
      why: z.string().describe("What the two questions share, in a few words"),
    }),
  ),
});

/**
 * Questions that repeat an earlier one (same fact, skill with the same numbers,
 * or the same figure). Reads the whole paper at once; the answer check sees
 * only groups. A failed check never fails the paper.
 */
async function repeatedQuestions(paper: MockPaper): Promise<Map<number, string>> {
  const started = Date.now();
  try {
    const response = await anthropic().messages.parse({
      model: MODELS.fast,
      max_tokens: 4000,
      system: MOCK_REPEAT_SYSTEM,
      output_config: { format: zodOutputFormat(RepeatSchema) },
      messages: [{ role: "user", content: mockRepeatPrompt(paperForClient(paper)) }],
    });
    logUsage("repeat check", started, response.usage);
    const numbers = new Set(paper.questions.map((q) => q.number));
    return new Map(
      (response.parsed_output?.repeats ?? [])
        .filter((r) => numbers.has(r.question) && r.question !== r.repeats)
        .map((r) => [r.question, `it repeats question ${r.repeats} (${r.why}); write a question on a different skill`]),
    );
  } catch (err) {
    console.warn("mock repeat check failed, skipped:", (err as Error).message.slice(0, 160));
    return new Map();
  }
}

async function rewriteQuestions(
  units: UnitForPrompt[],
  old: MockQuestion[],
  reasons: Map<number, string>,
): Promise<MockQuestion[]> {
  const started = Date.now();
  const response = await trackAiCall("mock_paper", MODELS.main, () =>
    anthropic()
      .messages.stream({
        model: MODELS.main,
        max_tokens: 32000,
        system: [{ type: "text", text: MOCK_PAPER_SYSTEM, cache_control: { type: "ephemeral" } }],
        output_config: {
          effort: "medium",
          format: zodOutputFormat(z.object({ questions: z.array(MockQuestionSchema) })),
        },
        messages: [{ role: "user", content: mockRewritePrompt({ units, questions: old, reasons }) }],
      })
      .finalMessage(),
  );
  logUsage("rewrite", started, response.usage);
  if (!response.parsed_output) throw new MockGenerationError(`rewrite failed: ${response.stop_reason}`);
  const byNumber = new Map(response.parsed_output.questions.map((q) => [q.number, q]));
  return old.map((q) => {
    const next = byNumber.get(q.number);
    return next && sameShape(q, next) ? next : q; // a malformed replacement stays disputed and fails the next check
  });
}

/**
 * Writes a fresh, checked NCE Mathematics paper and stores it.
 * The paper must pass the format checks, and an independent solution must
 * agree with every mark scheme answer, before it is saved.
 */
export async function writeMockPaper(): Promise<{ paperId: string }> {
  const units = await loadUnits();
  const unitIds = new Set(units.map((u) => u.id));

  const started = Date.now();
  let paper = await generatePaper(units);
  const check = validatePaper(paper, unitIds);
  if (!check.ok) throw new MockGenerationError(`joined paper failed validation: ${check.reason}`);

  let toCheck = paper.questions;
  let disputed = new Map<number, string>();
  for (let round = 0; ; round++) {
    // The independent solution runs on groups of questions in parallel, to stay within the time limit.
    const groups: MockQuestion[][] = [];
    for (let i = 0; i < toCheck.length; i += CHECK_GROUP) groups.push(toCheck.slice(i, i + CHECK_GROUP));
    const [repeats, ...results] = await Promise.all([
      round === 0 ? repeatedQuestions(paper) : Promise.resolve(new Map<number, string>()),
      ...groups.map((g) => disputedQuestions(g)),
    ]);
    disputed = new Map([
      ...repeats,
      ...questionsWithBrokenFigures({ questions: toCheck }),
      ...results.flatMap((r) => [...r]),
    ]);
    if (disputed.size === 0) break;
    // A paper with this many wrong answers isn't worth patching question by question.
    if (disputed.size > MAX_DISPUTED_QUESTIONS) {
      throw new MockGenerationError(
        `${disputed.size} questions disputed: ${[...disputed.entries()]
          .slice(0, 5)
          .map(([q, why]) => `Q${q}: ${why}`.slice(0, 160))
          .join(" | ")}`,
      );
    }
    if (round === MAX_REWRITE_ROUNDS) {
      throw new MockGenerationError(
        `answers still disputed after ${MAX_REWRITE_ROUNDS} rewrites: ${[...disputed.keys()].join(", ")}`,
      );
    }
    // Better to fail now (it costs the student nothing) than be killed at the route's limit.
    if (Date.now() - started > REWRITE_DEADLINE_MS) {
      throw new MockGenerationError(`out of time with ${disputed.size} questions disputed`);
    }
    console.warn(
      `mock answer check round ${round + 1}: rewriting ${disputed.size} questions:`,
      [...disputed.entries()].map(([q, why]) => `Q${q}: ${why}`.slice(0, 200)).join(" | "),
    );
    const old = paper.questions.filter((q) => disputed.has(q.number));
    const replaced = new Map((await rewriteQuestions(units, old, disputed)).map((q) => [q.number, q]));
    paper = { questions: paper.questions.map((q) => replaced.get(q.number) ?? q) };
    const recheck = validatePaper(paper, unitIds);
    if (!recheck.ok) throw new MockGenerationError(`rewritten paper failed validation: ${recheck.reason}`);
    toCheck = paper.questions.filter((q) => disputed.has(q.number));
  }

  const { data, error } = await createAdminClient()
    .from("mock_papers")
    .insert({ subject_id: MOCK_SUBJECT, grade: MOCK_GRADE, content: paper, model: MODELS.main })
    .select("id")
    .single();
  if (error || !data) throw new MockGenerationError(`paper save failed: ${error?.message}`);
  console.info(`mock paper written in ${Math.round((Date.now() - started) / 1000)}s`);
  return { paperId: data.id };
}
