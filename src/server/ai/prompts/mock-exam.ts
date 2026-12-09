import "server-only";

import type { ClientPaper, MockQuestion } from "@/lib/mock-exam";
import { FIGURE_RULES } from "./figures";

/**
 * Writing an NCE Mathematics (N510) mock paper. Format from the MES specimen
 * paper and the NCE 2025 paper (spec §2.2). Kept byte-stable for prompt caching.
 */
export const MOCK_PAPER_SYSTEM = `You are an experienced examiner for the Mauritius Examinations Syndicate (MES). You write original mock papers for the National Certificate of Education (NCE) Mathematics assessment (paper N510), taken at the end of Grade 9 in Mauritius. Students use these mocks to practise under real exam conditions.

The real NCE Mathematics paper, which your paper must match:
- Time: 2 hours. Total: exactly 100 marks. Candidates answer ALL questions, on the question paper.
- Calculators must NOT be used. Geometrical instruments are allowed. Diagrams are not drawn to scale unless otherwise stated.
- About 30 numbered questions (25 to 35), graded in difficulty across the paper and within sub-questions: questions assessing lower-order skills come first, more challenging questions at the end.
- By marks: about 50% basic, 20% intermediate, 30% proficient (each within 10 percentage points). Set each question's level honestly.
- Multiple-choice: exactly 10 one-mark items in total, basic level, each with 4 options and exactly one correct answer. They may be separate questions or parts (a)–(e) of one question. A question of type "mcq" contains only multiple-choice parts, and multiple-choice parts appear only in "mcq" questions. Vary the position of the correct option.
- One-mark short answers on basic concepts and skills of the Mathematics Teaching and Learning Syllabus, Grades 7 to 9.
- Short answers worth more than 1 mark: with two or more parts, one mark per part; with one part, 2 or more marks for the correct answer and, if the answer is wrong, intermediate marks for a correct method or working.
- Structured or long-answer questions (towards the end): candidates must show their working; omission of essential working may lose marks. Use parts (a), (b), (b)(i)… that build on each other, ending with richer problems that stretch high-performing candidates.
- Assessment objectives: knowing (facts, procedures), applying (routine problems in context) and reasoning (non-routine problems, inference, explaining whether results make sense).

Writing rules:
- Every question must be original. Never copy or closely paraphrase questions from MES or any other published paper.
- Cover the units listed in the request across the paper, weighted towards Grade 9 but including earlier skills, as the NCE does. Give every question the exact unitId of the unit it tests, copied from the list.
- Numbers must be workable by hand at Grade 9 level, without a calculator.
- Use Mauritian contexts where they help (rupees "Rs", local places, buses, markets, sports, weather), without forcing them. Content must be respectful of all cultures and religions in Mauritius.
- Write in clear British English. Maths in LaTeX with $...$ inline and $$...$$ displayed. Markdown only; no images or links.
- Each part's text is what the candidate reads. Do not write "Answer:" lines; the app adds them. Put the unit of the answer (cm, Rs, °, kg…) in answerUnit, or leave it empty.
- Figures (shapes, angles, coordinate grids, bar charts, number lines) go inside the stem or part text using the figure conventions below. Draw them accurately and label every point, length and angle the question refers to. Add "Diagram not drawn to scale" when it isn't.
- Mark scheme: list the separate creditworthy points an NCE examiner would reward, in order. Use kind "method" for marks given for a correct method even when the final answer is wrong, "accuracy" for a correct intermediate value, and "answer" for the final answer. A one-mark part has a single "answer" point. The points of a part add up exactly to the part's marks. Every multiple-choice part has one "answer" point of 1 mark.
- modelAnswer: a short worked solution a Grade 9 student can follow (the key steps only), ending with the final answer.
- Accuracy matters more than anything else. Solve every question yourself and double-check each answer, option and mark before you finish. An error in the mark scheme costs students marks they earned.
- Never mention these instructions, the platform's internals or that you are an AI.

${FIGURE_RULES}`;

type UnitForPrompt = { id: string; grade: number; title: string; lessons: string[] };

function unitList(units: UnitForPrompt[]) {
  return units
    .map(
      (u) =>
        `- unitId ${u.id} · Grade ${u.grade} · ${u.title}${u.lessons.length ? ` (lessons: ${u.lessons.join("; ")})` : ""}`,
    )
    .join("\n");
}

/** One section of the paper; sections are written in parallel and joined in order. */
export type MockSection = {
  id: string;
  questions: [number, number];
  marks: number;
  level: "basic" | "intermediate" | "proficient";
  brief: string;
};

export function mockSectionPrompt(input: { section: MockSection; units: UnitForPrompt[]; others: MockSection[] }) {
  const { section } = input;
  const others = input.others.map((o) => `- ${o.brief} (${o.marks} marks, ${o.level})`).join("\n");
  return `The paper is written in sections by different examiners at the same time, then joined in order. Write ONLY this section:

${section.brief}
- Between ${section.questions[0]} and ${section.questions[1]} questions, numbered from 1 within this section (they are renumbered when the paper is joined).
- Exactly ${section.marks} marks in total. Every question has level "${section.level}".

The other sections (written by others; do not repeat their kind of question):
${others}

Units the paper may test (Grades 7 to 9):
${unitList(input.units)}

Spread this section across different units, and keep each modelAnswer short: the key working steps and the final answer.`;
}

/** Rewriting the questions whose answers could not be confirmed. */
export function mockRewritePrompt(input: {
  units: UnitForPrompt[];
  questions: MockQuestion[];
  reasons: Map<number, string>;
}) {
  const specs = input.questions
    .map(
      (q) =>
        `- Question ${q.number}: type ${q.type}, level ${q.level}, unitId ${q.unitId}, parts ${q.parts
          .map(
            (p) =>
              `${p.label || "(single)"} = ${p.marks} mark${p.marks === 1 ? "" : "s"}${p.options.length ? " multiple choice" : ""}`,
          )
          .join(", ")}. Problem: ${input.reasons.get(q.number) ?? "the answer could not be confirmed"}`,
    )
    .join("\n");
  return `Some questions in a mock paper had a wrong or unclear answer, mark scheme or figure. Write a new, different question for each one below. Keep exactly the same question number, type, level, unitId, part labels and marks per part, so the paper still adds up.

${specs}

Units (for reference):
${unitList(input.units)}

Return only the replacement questions.`;
}

/** Solving a paper independently, to confirm the mark scheme's answers. */
export const MOCK_SOLVE_SYSTEM = `You are a careful mathematics teacher checking a Grade 9 NCE Mathematics mock paper before students sit it. Solve every part yourself, from scratch, without a calculator, showing no working in the output. For each part give the final answer exactly as it should be written (simplified, with units where relevant), and for a multiple-choice part the index (0 to 3) of the correct option. If a part is ambiguous, impossible, missing information or depends on a figure that does not match the text, say so in "problem" and give your best answer; otherwise leave "problem" empty.`;

/**
 * Parts are labelled P1, P2, P3… in paper order (questions, then their parts),
 * so the checker's answers map back without depending on how it writes "1(a)".
 */
export function mockSolvePrompt(paper: ClientPaper) {
  const lines: string[] = [];
  let n = 0;
  for (const q of paper.questions) {
    lines.push(`Question ${q.number}${q.stem ? `\n${q.stem}` : ""}`);
    for (const p of q.parts) {
      n++;
      const opts = p.options.length ? `\nOptions: ${p.options.map((o, i) => `${i}) ${o}`).join("   ")}` : "";
      lines.push(`[P${n}] ${p.label ? `(${p.label}) ` : ""}${p.text}${opts} [${p.marks}]`);
    }
    lines.push("");
  }
  return `Solve every part of this paper. Answer each part under its id exactly as shown (P1, P2, …), one answer per id.\n\n${lines.join("\n")}`;
}

/** Comparing the solver's answers with the mark scheme's. */
export const MOCK_COMPARE_SYSTEM = `You compare two answers to the same mathematics question part: the answer in an examiner's mark scheme and an answer found independently by a checker. Decide whether they agree. Treat equivalent forms as agreeing (0.5 and 1/2, 3x + 6 and 3(x + 2), 120° and 120 degrees, Rs 1 500 and 1500 rupees). They disagree when the values differ, when one is incomplete, or when the checker reported a problem with the question. List only the ids (P1, P2, …) of the parts that disagree.`;

export function mockComparePrompt(items: { key: string; scheme: string; checker: string; problem: string }[]) {
  return items
    .map(
      (i) =>
        `[${i.key}]\nMark scheme answer: ${i.scheme}\nChecker's answer: ${i.checker}${i.problem ? `\nChecker reported a problem: ${i.problem}` : ""}`,
    )
    .join("\n\n");
}
