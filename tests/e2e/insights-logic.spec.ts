import { expect, test } from "@playwright/test";
import { focusAction, helpTips, weekChange, type FocusTopic, type Reason } from "../../src/lib/insights";

test.skip(({ isMobile }) => isMobile, "pure logic, runs once");

const topic = (kind: Reason["kind"], inGrade = true): FocusTopic => ({
  unitId: "u1",
  unitTitle: { en: "Topic" },
  subjectId: "mathematics",
  position: 1,
  inGrade,
  reasons: [{ kind, value: 10 }],
});

test("each weak topic opens the page that helps with its first reason", () => {
  expect(focusAction(topic("lessons")).href).toBe("/learn/mathematics/u1");
  expect(focusAction(topic("quiz")).href).toBe("/revision/mathematics/u1");
  expect(focusAction(topic("flashcards")).href).toBe("/revision/mathematics/u1/flashcards");
  // Earlier-grade units have no page for this student.
  expect(focusAction(topic("mock", false)).href).toBe("/chat?subject=mathematics&unit=u1");
});

test("week change ignores small differences and empty weeks", () => {
  expect(weekChange(0, 0)).toBeNull();
  expect(weekChange(3600, 3500)).toEqual({ kind: "same", minutes: 0 });
  expect(weekChange(3600, 1800)).toEqual({ kind: "more", minutes: 30 });
  expect(weekChange(0, 1800)).toEqual({ kind: "less", minutes: 30 });
});

test("parent tips vary when topics share a reason", () => {
  expect(helpTips(["mock", "mock", "exam", "mock", "mock"].map((k) => topic(k as Reason["kind"])))).toEqual([
    "mock.1", "mock.2", "exam.1", "mock.3", "mock.1",
  ]);
});
