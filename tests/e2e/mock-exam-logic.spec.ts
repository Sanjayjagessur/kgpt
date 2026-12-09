import { expect, test } from "@playwright/test";
import {
  answerWindowOpen,
  combineResult,
  countsTowardLimit,
  gradeFor,
  markMcq,
  effectiveStatus,
  MOCK_WRITING_STALE_MS,
  MOCK_MARKING_STALE_MS,
  MOCK_MAX_UPLOADS,
  validateUploads,
  mergeRemark,
  MOCK_GRACE_MS,
  paperForClient,
  partKey,
  basicShortAnswerProblem,
  partProblem,
  questionProblem,
  splitUnits,
  validatePaper,
  type MockAnswer,
  type MockPaper,
  type MockStatus,
  type PartMark,
} from "../../src/lib/mock-exam";
import { FIXTURE_UNITS, fixturePaper } from "./helpers/mock-paper";

// Pure logic: no browser or server needed, so run it once.
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "pure logic runs in one project");
});

const U = new Set<string>(FIXTURE_UNITS);
const clone = (p: MockPaper): MockPaper => structuredClone(p);
const q = (p: MockPaper, n: number) => p.questions.find((x) => x.number === n)!;
const mark = (awarded: number, extra: Partial<PartMark> = {}): Omit<PartMark, "marks"> => ({
  key: "",
  awarded,
  comment: "",
  readable: true,
  transcription: "",
  page: null,
  ...extra,
});

test("validatePaper accepts the fixture", () => {
  expect(validatePaper(fixturePaper(), U)).toEqual({ ok: true });
});

test.describe("validatePaper rejects", () => {
  const bad = (label: string, change: (p: MockPaper) => void) =>
    test(label, () => {
      const p = clone(fixturePaper());
      change(p);
      expect(validatePaper(p, U).ok).toBe(false);
    });

  bad("total 99", (p) => {
    const part = q(p, 11).parts[0];
    part.marks = 3;
    part.markScheme = [
      { point: "m", marks: 2, kind: "method" },
      { point: "a", marks: 1, kind: "answer" },
    ];
  });
  bad("9 mcq parts", (p) => {
    const part = q(p, 1).parts[0];
    part.options = [];
    part.correctOption = -1;
  });
  bad("an mcq with 3 options", (p) => {
    q(p, 2).parts[0].options = ["A", "B", "C"];
  });
  bad("24 questions", (p) => {
    p.questions = p.questions.slice(0, 24);
  });
  bad("36 questions", (p) => {
    for (let n = 31; n <= 36; n++) p.questions.push({ ...structuredClone(q(p, 11)), number: n });
  });
  bad("a mark scheme that does not add up", (p) => {
    q(p, 12).parts[0].markScheme[0].marks -= 1;
  });
  bad("basic at 61% by marks", (p) => {
    // Move 11 intermediate/proficient marks to basic: Q21–Q23 (15 marks) become basic → 65%.
    for (const n of [21, 22, 23]) q(p, n).level = "basic";
  });
  bad("a unit outside the list", (p) => {
    q(p, 5).unitId = "44444444-4444-4444-8444-444444444444";
  });
  bad("correctOption 4", (p) => {
    q(p, 3).parts[0].correctOption = 4;
  });
});

test("paperForClient hides answers", () => {
  const json = JSON.stringify(paperForClient(fixturePaper()));
  expect(json).not.toContain("markScheme");
  expect(json).not.toContain("modelAnswer");
  expect(json).not.toContain("correctOption");
});

test("gradeFor boundaries", () => {
  const cases: [number, number][] = [
    [100, 1], [85, 1], [84, 2], [75, 2], [74, 3], [65, 3], [64, 4], [55, 4], [45, 5], [35, 6], [34, 7], [0, 7],
  ];
  for (const [total, grade] of cases) expect(gradeFor(total), `total ${total}`).toBe(grade);
});

test("combineResult clamps and totals", () => {
  const p = fixturePaper();
  // Q25(a) is worth 2, Q25(b) 3, Q11 4.
  const marks = new Map([
    ["25b", mark(7)],
    ["25a", mark(-2)],
    ["11", mark(2.6)],
  ]);
  const r = combineResult(p, marks);
  const by = new Map(r.parts.map((x) => [x.key, x]));
  expect(by.get("25b")!.awarded).toBe(3);
  expect(by.get("25a")!.awarded).toBe(0);
  expect(by.get("11")!.awarded).toBe(3);
  expect(by.get("12")!.awarded).toBe(0);
  expect(by.get("12")!.marks).toBe(4);
  expect(r.total).toBe(6);
  expect(r.parts).toHaveLength(p.questions.reduce((n, x) => n + x.parts.length, 0));
});

test("combineResult weak units", () => {
  const p = fixturePaper();
  // Full marks everywhere except Q11 (unit index 11 % 3 = 2) loses 4, Q12 (index 0) loses 1.
  const marks = new Map<string, Omit<PartMark, "marks">>();
  for (const x of p.questions) for (const part of x.parts) marks.set(partKey(x, part), mark(part.marks));
  marks.set("11", mark(0));
  marks.set("12", mark(3));
  const r = combineResult(p, marks);
  expect(r.total).toBe(95);
  expect(r.weakUnits).toEqual([
    { unitId: FIXTURE_UNITS[2], lost: 4 },
    { unitId: FIXTURE_UNITS[0], lost: 1 },
  ]);
});

test("markMcq", () => {
  const p = fixturePaper();
  const ans = (option: number | null): MockAnswer => ({ answer: "", working: "", option });
  // Q1 correctOption 1, Q2 correctOption 2.
  const m = markMcq(p, { "1": ans(1), "2": ans(0), "3": ans(null), "11": ans(2) });
  expect(m.get("1")!.awarded).toBe(1);
  expect(m.get("2")!.awarded).toBe(0);
  expect(m.get("3")!.awarded).toBe(0);
  expect(m.get("4")!.awarded).toBe(0); // unanswered
  expect(m.has("11")).toBe(false);
  expect(m.size).toBe(10);
});

test("mergeRemark only replaces unreadable parts", () => {
  const p = fixturePaper();
  const first = combineResult(
    p,
    new Map([
      ["11", mark(4)],
      ["12", mark(0, { readable: false, comment: "Couldn't read" })],
    ]),
  );
  const merged = mergeRemark(
    first,
    p,
    new Map([
      ["11", mark(1)],
      ["12", mark(3)],
    ]),
  );
  const by = new Map(merged.parts.map((x) => [x.key, x]));
  expect(by.get("11")!.awarded).toBe(4);
  expect(by.get("12")!.awarded).toBe(3);
  expect(by.get("12")!.readable).toBe(true);
  expect(merged.total).toBe(7);
});

test("answerWindowOpen", () => {
  const deadline = new Date("2026-12-10T10:00:00Z");
  const at = (s: number) => new Date(deadline.getTime() + s * 1000);
  expect(MOCK_GRACE_MS).toBe(120_000);
  expect(answerWindowOpen(deadline, at(119))).toBe(true);
  expect(answerWindowOpen(deadline, at(120))).toBe(true);
  expect(answerWindowOpen(deadline, at(121))).toBe(false);
});

test("countsTowardLimit", () => {
  const all: MockStatus[] = ["writing", "ready", "in_progress", "submitted", "marking", "marked", "failed", "abandoned"];
  for (const s of all) expect(countsTowardLimit(s), s).toBe(s !== "failed");
});

test("effectiveStatus: writing that outlives the function limit counts as failed", () => {
  const created = new Date("2026-12-10T10:00:00Z");
  const at = (ms: number) => new Date(created.getTime() + ms);
  expect(MOCK_WRITING_STALE_MS).toBe(6 * 60_000);
  expect(effectiveStatus("writing", created, at(MOCK_WRITING_STALE_MS))).toBe("writing");
  expect(effectiveStatus("writing", created, at(MOCK_WRITING_STALE_MS + 1))).toBe("failed");
  expect(effectiveStatus("ready", created, at(60 * 60_000))).toBe("ready");
  expect(effectiveStatus("marked", created, at(60 * 60_000))).toBe("marked");
});

test("effectiveStatus: marking that outlives the function limit goes back", () => {
  const created = new Date("2026-12-10T10:00:00Z");
  const since = new Date("2026-12-10T12:00:00Z");
  const at = (ms: number) => new Date(since.getTime() + ms);
  // First marking goes back to "submitted"; a re-mark goes back to "marked" (the old result stands).
  expect(effectiveStatus("marking", created, at(MOCK_MARKING_STALE_MS), { markingStartedAt: since, hasResult: false })).toBe("marking");
  expect(effectiveStatus("marking", created, at(MOCK_MARKING_STALE_MS + 1), { markingStartedAt: since, hasResult: false })).toBe("submitted");
  expect(effectiveStatus("marking", created, at(MOCK_MARKING_STALE_MS + 1), { markingStartedAt: since, hasResult: true })).toBe("marked");
  expect(effectiveStatus("marking", created, at(60 * 60_000), { markingStartedAt: null, hasResult: false })).toBe("submitted");
});

test("validateUploads: at most 30 files, only in this attempt's folder", () => {
  const user = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const other = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const attempt = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const file = (owner: string, n: number) => ({
    path: `${owner}/mock/${attempt}/0000000${n % 10}-0000-4000-8000-00000000000${n % 10}.jpg`,
    name: `page ${n}.jpg`,
    type: "image/jpeg" as const,
  });
  const ok = Array.from({ length: MOCK_MAX_UPLOADS }, (_, i) => file(user, i));
  expect(validateUploads(ok, user, attempt)).toEqual({ ok: true, uploads: ok });
  expect(validateUploads([...ok, file(user, 31)], user, attempt)).toEqual({ ok: false });
  expect(validateUploads([file(other, 1)], user, attempt)).toEqual({ ok: false });
  expect(validateUploads([{ ...file(user, 1), path: `${user}/0000-chat.jpg` }], user, attempt)).toEqual({ ok: false });
  expect(validateUploads([{ ...file(user, 1), type: "text/html" }], user, attempt)).toEqual({ ok: false });
  expect(validateUploads([], user, attempt)).toEqual({ ok: false });
});

test.describe("partProblem (used on each section before the paper is joined)", () => {
  const part = () => structuredClone(fixturePaper().questions[12].parts[0]);
  test("accepts a fixture part", () => {
    expect(partProblem(part())).toBeNull();
  });
  test("rejects a part worth 0 marks", () => {
    const p = part();
    p.marks = 0;
    p.markScheme = [];
    expect(partProblem(p)).toBe("marks");
  });
  test("rejects a fractional mark", () => {
    const p = part();
    p.marks = 1.5;
    expect(partProblem(p)).toBe("marks");
  });
  test("rejects a mark scheme that doesn't add up", () => {
    const p = part();
    p.markScheme = [{ ...p.markScheme[0], marks: p.marks + 1 }];
    expect(partProblem(p)).toBe("scheme total");
  });
});

test.describe("splitUnits (each section gets its own units)", () => {
  const units = Array.from({ length: 30 }, (_, i) => ({ id: `u${i}`, grade: 7 + (i % 3) }));
  const weights = [10, 12, 5, 6];
  test("every unit goes to exactly one section", () => {
    const groups = splitUnits(units, weights);
    expect(groups).toHaveLength(4);
    const ids = groups.flat().map((u) => u.id);
    expect(new Set(ids).size).toBe(30);
    expect(ids).toHaveLength(30);
  });
  test("bigger sections get more units, and every section gets each grade", () => {
    const groups = splitUnits(units, weights);
    expect(groups[1].length).toBeGreaterThan(groups[2].length);
    for (const g of groups) expect(new Set(g.map((u) => u.grade))).toEqual(new Set([7, 8, 9]));
  });
  test("with fewer units than sections, every section gets them all", () => {
    for (const g of splitUnits(units.slice(0, 3), weights)) expect(g).toHaveLength(3);
  });
  test("is shuffled, so papers differ", () => {
    const a = splitUnits(units, weights).map((g) => g.map((u) => u.id).join());
    const b = splitUnits(units, weights, () => 0.999).map((g) => g.map((u) => u.id).join());
    expect(a).not.toEqual(b);
  });
});

test.describe("basicShortAnswerProblem (section B, NCE short answers)", () => {
  const q = (number: number, marks: number[]) => {
    const base = fixturePaper().questions[12];
    const tmpl = base.parts[0];
    return {
      ...base,
      number,
      parts: marks.map((m, i) => ({
        ...tmpl,
        label: marks.length > 1 ? "abcd"[i] : "",
        marks: m,
        markScheme: [{ ...tmpl.markScheme[0], marks: m }],
      })),
    };
  };
  const ones = (n: number) => Array.from({ length: n }, (_, i) => q(i + 1, [1]));
  test("accepts five one-mark items, then one-mark parts and one-part method questions", () => {
    expect(basicShortAnswerProblem([...ones(5), q(6, [1, 1, 1]), q(7, [5])])).toBeNull();
  });
  test("rejects a question with parts worth more than 1 mark each", () => {
    expect(basicShortAnswerProblem([...ones(6), q(7, [2, 2])])).toBe("question 7: one mark per part");
  });
  test("rejects a question with more than 3 parts", () => {
    expect(basicShortAnswerProblem([...ones(6), q(7, [1, 1, 1, 1])])).toBe("question 7: 4 parts");
  });
  test("rejects a one-part question worth more than 5 marks", () => {
    expect(basicShortAnswerProblem([...ones(6), q(7, [6])])).toBe("question 7: 6 marks in one part");
  });
  test("rejects fewer than five one-mark items", () => {
    expect(basicShortAnswerProblem([...ones(4), q(5, [3])])).toBe("4 one-mark items");
  });
});

test.describe("questionProblem (part labels)", () => {
  const base = () => structuredClone(fixturePaper().questions.find((x) => x.parts.length > 1)!);
  test("accepts a fixture question with parts", () => {
    expect(questionProblem(base())).toBeNull();
  });
  test("rejects two parts with the same label", () => {
    const q = base();
    q.parts[1].label = q.parts[0].label;
    expect(questionProblem(q)).toBe(`question ${q.number}: part labels`);
  });
  test("rejects an unlabelled part in a question with parts", () => {
    const q = base();
    q.parts[0].label = "";
    expect(questionProblem(q)).toBe(`question ${q.number}: part labels`);
  });
});
