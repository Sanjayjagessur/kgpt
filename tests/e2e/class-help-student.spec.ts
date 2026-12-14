import { expect, test, type Page } from "@playwright/test";
import { onboard, signIn } from "./helpers/flows";
import { adminClient, createTestStudent, deleteTestStudent } from "./helpers/supabase";

// Grade 10 Mathematics, Unit 1: its English quiz bank and starting check are cached.
const UNIT = "7899c924-4998-5184-bbda-1a63f3c18c3b";

test.skip(!adminClient(), "Supabase keys are not configured");

let student: { id: string; email: string; password: string } | null = null;

test.beforeEach(async ({ page }, testInfo) => {
  student = await createTestStudent(`chs-${testInfo.project.name}`);
  await signIn(page, student!);
  await onboard(page);
});

test.afterEach(async () => {
  if (student) await deleteTestStudent(student.id);
});

async function finishQuiz(page: Page) {
  await page.goto(`/revision/mathematics/${UNIT}/quiz`);
  await page.getByRole("button", { name: "Start quiz" }).click();
  const questions = page.locator("ol > li").filter({ has: page.getByRole("radio") });
  await expect(questions).toHaveCount(6);
  for (let i = 0; i < 6; i++) await questions.nth(i).locator("label").first().click();
  await page.getByRole("button", { name: "Submit answers" }).click();
  await expect(page.getByRole("status")).toContainText(/\d of 6 correct/);
}

type Stored = { bankIndex?: unknown }[];

test("new quizzes and checks record each question's bank position and language", async ({ page }) => {
  await finishQuiz(page);
  await page.goto(`/learn/mathematics/${UNIT}/check`);
  await page.getByRole("button", { name: "Start the check" }).click();
  await expect(page.getByRole("radio").first()).toBeVisible();

  const admin = adminClient()!;
  const { data: quiz } = await admin.from("quiz_attempts").select("questions, locale").eq("user_id", student!.id).single();
  const quizQs = quiz!.questions as Stored;
  expect(quiz!.locale).toBe("en");
  expect(quizQs.every((q) => Number.isInteger(q.bankIndex))).toBe(true);
  expect(new Set(quizQs.map((q) => q.bankIndex)).size).toBe(quizQs.length);

  const { data: check } = await admin.from("check_attempts").select("questions").eq("user_id", student!.id).single();
  const checkQs = check!.questions as Stored;
  expect(checkQs.every((q) => Number.isInteger(q.bankIndex))).toBe(true);
  expect(new Set(checkQs.map((q) => q.bankIndex)).size).toBe(checkQs.length);
});
