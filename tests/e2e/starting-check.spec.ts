import { expect, test, type Page } from "@playwright/test";
import { CheckBankSchema, validateCheckBank } from "../../src/lib/starting-check";
import { onboard, signIn } from "./helpers/flows";
import { adminClient, createTestStudent, deleteTestStudent } from "./helpers/supabase";

// Grade 10 Mathematics, Unit 1. The first run generates its English check (one
// real AI call); later runs read the cached row.
const UNIT = "7899c924-4998-5184-bbda-1a63f3c18c3b";

test.skip(!adminClient(), "Supabase keys are not configured");

let student: { id: string; email: string; password: string } | null = null;

test.beforeEach(async ({ page }, testInfo) => {
  student = await createTestStudent(`chk-${testInfo.project.name}`);
  await signIn(page, student!);
  await onboard(page);
});

test.afterEach(async () => {
  if (student) await deleteTestStudent(student.id);
});

test("the unit's check is generated and cached", async ({ page, isMobile }) => {
  test.skip(isMobile, "API checks run once");
  test.setTimeout(240_000);

  const res = await page.request.post(`/api/units/${UNIT}/check`, { timeout: 200_000 });
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ ok: true });

  const { data } = await adminClient()!
    .from("unit_checks")
    .select("content")
    .eq("unit_id", UNIT)
    .eq("locale", "en")
    .maybeSingle();
  const parsed = CheckBankSchema.safeParse(data?.content);
  expect(parsed.success).toBe(true);
  const questions = parsed.data!.questions;
  expect(questions.length).toBeLessThanOrEqual(8);
  const { count: lessonCount } = await adminClient()!
    .from("lessons")
    .select("id", { count: "exact", head: true })
    .eq("unit_id", UNIT);
  expect(lessonCount).toBeGreaterThan(0);
  expect(validateCheckBank(parsed.data!, lessonCount!)).not.toBeNull();
  expect(questions.filter((q) => q.prerequisite.trim() !== "")).toHaveLength(2);
});

const CHECK_URL = `/learn/mathematics/${UNIT}/check`;

async function totalQuestions(page: Page) {
  const text = await page.getByText(/^Question \d+ of \d+$/).textContent();
  return Number(/of (\d+)/.exec(text ?? "")![1]);
}

/** Answers the current question with its first option, then goes on. */
async function answerAndNext(page: Page) {
  await page.getByRole("radio").first().check({ force: true });
  await page.getByRole("button", { name: "Next", exact: true }).click();
}

async function attemptsFor(studentId: string) {
  const { data } = await adminClient()!
    .from("check_attempts")
    .select("id, result, completed_at, answers")
    .eq("user_id", studentId)
    .eq("unit_id", UNIT);
  return data ?? [];
}

test("resumes an unfinished check", async ({ page }) => {
  await page.goto(CHECK_URL);
  await page.getByRole("button", { name: "Start the check" }).click();
  const total = await totalQuestions(page);
  for (let i = 0; i < 3; i++) await answerAndNext(page);
  await expect(page.getByText(`Question 4 of ${total}`)).toBeVisible();

  // Answers are saved as they are chosen; wait for the third before reloading.
  await expect
    .poll(async () => ((await attemptsFor(student!.id))[0]?.answers as unknown[] | undefined)?.filter((a) => a !== null).length)
    .toBe(3);

  await page.reload();
  await expect(page.getByText(`Question 4 of ${total}`)).toBeVisible();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByText(`Question 1 of ${total}`)).toBeVisible();
  await expect(page.getByRole("radio").first()).toBeChecked();
  expect(await attemptsFor(student!.id)).toHaveLength(1);
});

test("submitting twice keeps the first result", async ({ page }) => {
  await page.goto(CHECK_URL);
  await page.getByRole("button", { name: "Start the check" }).click();
  const total = await totalQuestions(page);
  for (let i = 0; i < total - 1; i++) await answerAndNext(page);
  await page.getByRole("radio").first().check({ force: true });
  await page.getByRole("button", { name: "See where you are" }).dblclick();
  await expect(page.getByRole("heading", { name: "Where you are" })).toBeVisible();

  const before = await attemptsFor(student!.id);
  expect(before).toHaveLength(1);
  expect(before[0].completed_at).not.toBeNull();
  expect(before[0].result).not.toBeNull();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Where you are" })).toBeVisible();
  const after = await attemptsFor(student!.id);
  expect(after).toHaveLength(1);
  expect(after[0].result).toEqual(before[0].result);
  expect(after[0].completed_at).toBe(before[0].completed_at);
});

test("an incomplete check cannot be submitted", async ({ page }) => {
  await page.goto(CHECK_URL);
  await page.getByRole("button", { name: "Start the check" }).click();
  const total = await totalQuestions(page);
  // Skip the first question, answer the rest (the last with "I don't know yet").
  await page.getByRole("button", { name: "Next", exact: true }).click();
  for (let i = 1; i < total - 1; i++) await answerAndNext(page);
  await page.getByRole("radio", { name: "I don't know yet" }).check({ force: true });
  const submit = page.getByRole("button", { name: "See where you are" });
  await expect(submit).toBeDisabled();

  for (let i = 0; i < total - 1; i++) await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("radio").first().check({ force: true });
  for (let i = 0; i < total - 1; i++) await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(submit).toBeEnabled();
});

test("retakes are limited", async ({ page }) => {
  const now = new Date().toISOString();
  const { error } = await adminClient()!
    .from("check_attempts")
    .insert(
      [0, 1, 2].map(() => ({
        user_id: student!.id,
        unit_id: UNIT,
        locale: "en" as const,
        questions: [],
        answers: [],
        result: { lessons: [], prerequisites: [] },
        created_at: now,
        completed_at: now,
      })),
    );
  expect(error).toBeNull();

  await page.goto(CHECK_URL);
  await expect(page.getByRole("button", { name: "Retake the check" })).toBeDisabled();
  await expect(page.getByText("You can retake this check again tomorrow")).toBeVisible();
});
