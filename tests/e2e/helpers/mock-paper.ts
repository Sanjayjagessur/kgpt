import type { MockPaper, MockPart, MockQuestion } from "../../../src/lib/mock-exam";

/** Grade 7–9 maths unit ids used by fixture papers (any uuids work for pure-logic tests). */
export const FIXTURE_UNITS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
] as const;

function part(label: string, marks: number, extra: Partial<MockPart> = {}): MockPart {
  return {
    label,
    text: `Part ${label || "only"}`,
    marks,
    answerUnit: "",
    options: [],
    correctOption: -1,
    markScheme:
      marks === 1
        ? [{ point: "Correct answer", marks: 1, kind: "answer" }]
        : [
            { point: "Correct method", marks: marks - 1, kind: "method" },
            { point: "Correct answer", marks: 1, kind: "answer" },
          ],
    modelAnswer: "Fixture model answer: 42",
    ...extra,
  };
}

/**
 * A valid NCE-style paper: 30 questions, 100 marks.
 * Q1–10 one-mark MCQs (basic), Q11–20 four-mark short (basic, 40),
 * Q21–24 five-mark short (intermediate, 20), Q25–30 structured 2+3 (proficient, 30).
 */
export function fixturePaper(units: readonly string[] = FIXTURE_UNITS): MockPaper {
  const questions: MockQuestion[] = [];
  for (let n = 1; n <= 30; n++) {
    const unitId = units[n % units.length];
    if (n <= 10) {
      questions.push({
        number: n,
        stem: `MCQ ${n}`,
        type: "mcq",
        level: "basic",
        unitId,
        parts: [part("", 1, { options: ["A", "B", "C", "D"], correctOption: n % 4 })],
      });
    } else if (n <= 20) {
      questions.push({ number: n, stem: `Short ${n}`, type: "short", level: "basic", unitId, parts: [part("", 4)] });
    } else if (n <= 24) {
      questions.push({ number: n, stem: `Short ${n}`, type: "short", level: "intermediate", unitId, parts: [part("", 5)] });
    } else {
      questions.push({
        number: n,
        stem: `Structured ${n}`,
        type: "structured",
        level: "proficient",
        unitId,
        parts: [part("a", 2), part("b", 3)],
      });
    }
  }
  return { questions };
}

type Admin = NonNullable<ReturnType<typeof import("./supabase").adminClient>>;

/** Inserts a fixture paper and an attempt for the student; returns the attempt id. */
export async function seedMockAttempt(
  admin: Admin,
  userId: string,
  attempt: Record<string, unknown> = {},
  paper: MockPaper = fixturePaper(),
): Promise<{ attemptId: string; paperId: string }> {
  const { data: p, error: pe } = await admin
    .from("mock_papers")
    .insert({ subject_id: "mathematics", grade: 9, content: paper, model: "fixture" })
    .select("id")
    .single();
  if (pe || !p) throw pe ?? new Error("paper insert failed");
  const { data: a, error: ae } = await admin
    .from("mock_attempts")
    .insert({ user_id: userId, paper_id: p.id, mode: "screen", status: "ready", ...attempt })
    .select("id")
    .single();
  if (ae || !a) throw ae ?? new Error("attempt insert failed");
  return { attemptId: a.id, paperId: p.id };
}

/** Ids of the Grade 7–9 Mathematics units (the units a mock may test). */
export async function mathsUnitIds(admin: Admin): Promise<Set<string>> {
  const { data } = await admin.from("units").select("id").eq("subject_id", "mathematics").in("grade", [7, 8, 9]);
  return new Set((data ?? []).map((u) => u.id as string));
}
