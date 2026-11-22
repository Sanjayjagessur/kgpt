import { expect, test } from "@playwright/test";
import {
  checkGate,
  checkMinutes,
  DONT_KNOW,
  markCheck,
  validateCheckBank,
  type CheckBank,
  type CheckQuestion,
} from "../../src/lib/starting-check";

// Pure logic: no browser or server needed, so run it once.
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "pure logic runs in one project");
});

const OPTS = ["a", "b", "c", "d"];
function lq(positions: number[], correctOption = 0): CheckQuestion {
  return { question: "q", options: OPTS, correctOption, lessonPositions: positions, prerequisite: "", explanation: "e" };
}
function pq(skill: string, correctOption = 0): CheckQuestion {
  return { question: "q", options: OPTS, correctOption, lessonPositions: [], prerequisite: skill, explanation: "e" };
}
const bank = (questions: CheckQuestion[]): CheckBank => ({ questions });

test.describe("validateCheckBank", () => {
  test("keeps a valid bank", () => {
    const b = bank([lq([1]), lq([2]), lq([3]), lq([4]), pq("Fractions"), pq("Rearranging formulas")]);
    expect(validateCheckBank(b, 4)).toEqual(b);
  });

  test("rejects invalid banks", () => {
    const base = () => [lq([1]), lq([2]), lq([3]), lq([4]), pq("Fractions")];
    // (a) 9 questions
    expect(validateCheckBank(bank([...Array.from({ length: 4 }, (_, i) => lq([i + 1])), ...Array.from({ length: 5 }, (_, i) => lq([1 + (i % 4)]))]), 4)).toBeNull();
    // (b) 3 prerequisites
    expect(validateCheckBank(bank([...base(), pq("B"), pq("C")]), 4)).toBeNull();
    // (c) 3 options
    expect(validateCheckBank(bank([{ ...lq([1]), options: ["a", "b", "c"] }, lq([2]), lq([3]), lq([4])]), 4)).toBeNull();
    // (d) correctOption 4
    expect(validateCheckBank(bank([lq([1], 4), lq([2]), lq([3]), lq([4])]), 4)).toBeNull();
    // (e) position 5 with 4 lessons
    expect(validateCheckBank(bank([lq([1]), lq([2]), lq([3]), lq([4]), lq([5])]), 4)).toBeNull();
    // (f) lesson 3 uncovered
    expect(validateCheckBank(bank([lq([1]), lq([2]), lq([4])]), 4)).toBeNull();
    // (g) both set
    expect(validateCheckBank(bank([{ ...lq([1]), prerequisite: "X" }, lq([2]), lq([3]), lq([4])]), 4)).toBeNull();
  });

  test("rejects an empty bank", () => {
    expect(validateCheckBank(bank([]), 3)).toBeNull();
  });

  test("allows combined questions", () => {
    const b = bank([lq([1, 2]), lq([3]), lq([4]), lq([5]), lq([6]), lq([7, 8]), pq("A"), pq("B")]);
    expect(validateCheckBank(b, 8)).toEqual(b);
  });
});

test.describe("markCheck", () => {
  test("marks lessons and prerequisites", () => {
    const qs = [lq([1]), lq([2]), lq([3]), pq("Rearranging formulas"), pq("Fractions")];
    expect(markCheck(qs, [0, 1, DONT_KNOW, 0, 2], 3)).toEqual({
      lessons: [
        { position: 1, status: "known" },
        { position: 2, status: "learn" },
        { position: 3, status: "learn" },
      ],
      prerequisites: [
        { skill: "Rearranging formulas", status: "ok" },
        { skill: "Fractions", status: "refresh" },
      ],
    });
  });

  test("combined questions need every covering question right", () => {
    const r = markCheck([lq([1, 2]), lq([2])], [0, 1], 2)!;
    expect(r.lessons).toEqual([
      { position: 1, status: "known" },
      { position: 2, status: "learn" },
    ]);
  });

  test("a lesson no question covers is to learn", () => {
    const r = markCheck([lq([1]), lq([3])], [0, 0], 3)!;
    expect(r.lessons).toEqual([
      { position: 1, status: "known" },
      { position: 2, status: "learn" },
      { position: 3, status: "known" },
    ]);
  });

  test("refuses gaps", () => {
    const qs = [lq([1]), lq([2])];
    expect(markCheck(qs, [0], 2)).toBeNull();
    expect(markCheck(qs, [0, 5], 2)).toBeNull();
  });
});

test("checkGate", () => {
  expect(checkGate({ hasCompletedCheck: false, hasLessonProgress: false })).toBe("required");
  expect(checkGate({ hasCompletedCheck: false, hasLessonProgress: true })).toBe("optional");
  expect(checkGate({ hasCompletedCheck: true, hasLessonProgress: false })).toBe("open");
  expect(checkGate({ hasCompletedCheck: true, hasLessonProgress: true })).toBe("open");
});

test("checkMinutes", () => {
  expect(checkMinutes(8)).toBe(4);
  expect(checkMinutes(5)).toBe(3);
  expect(checkMinutes(1)).toBe(1);
});
