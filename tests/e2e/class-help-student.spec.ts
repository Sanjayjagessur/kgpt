import { expect, test, type Page } from "@playwright/test";
import { onboard, signIn } from "./helpers/flows";
import { adminClient, createTestStudent, createTestUser, deleteTestStudent, signedInClient } from "./helpers/supabase";

// Grade 10 Mathematics, Unit 1: its English quiz bank and starting check are cached.
const UNIT = "7899c924-4998-5184-bbda-1a63f3c18c3b";

test.skip(!adminClient(), "Supabase keys are not configured");

let student: { id: string; email: string; password: string } | null = null;
const extra: string[] = [];

test.beforeEach(async ({ page }, testInfo) => {
  student = await createTestStudent(`chs-${testInfo.project.name}`);
  await signIn(page, student!);
  await onboard(page);
});

test.afterEach(async () => {
  if (student) await deleteTestStudent(student.id);
  await Promise.all(extra.splice(0).map((id) => deleteTestStudent(id)));
});

/** A Grade 10 maths class with the student in it, and practice set on UNIT. */
async function practiceSet(tag: string) {
  const admin = adminClient()!;
  const t = (await createTestUser(`chs-${tag}-t`, "teacher"))!;
  extra.push(t.id);
  const { data: school } = await admin.from("schools").select("id").limit(1).single();
  await admin.from("teacher_applications").insert({
    user_id: t.id,
    full_name: "Test Teacher",
    school_id: school!.id,
    subjects: ["mathematics"],
    status: "approved",
  });
  await admin.from("profiles").update({ school_id: school!.id, display_name: "Teacher" }).eq("id", t.id);
  const tc = await signedInClient(t.email, t.password);
  const { data, error } = await tc.rpc("create_class", {
    p_name: "Practice class",
    p_subject_id: "mathematics",
    p_grade: 10,
    p_academic_year: 2026,
  });
  expect(error).toBeNull();
  const classId = (data as { id: string }[])[0].id;
  expect((await admin.from("class_members").insert({ class_id: classId, student_id: student!.id })).error).toBeNull();
  const set = await tc.rpc("assign_practice", { p_class_id: classId, p_unit_id: UNIT, p_student_ids: [student!.id] });
  expect(set.data).toBe(1);
}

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

test("practice set by a teacher is first on Today and opens the unit quiz", async ({ page }, testInfo) => {
  await practiceSet(testInfo.project.name);
  await page.goto("/learn");
  const plan = page.getByRole("region", { name: "Today's plan" });
  const first = plan.getByRole("link").first();
  await expect(first).toContainText("Your teacher set you practice:");
  await expect(first).toHaveAttribute("href", `/revision/mathematics/${UNIT}/quiz`);
});

test("finishing the practice quiz removes it from Today", async ({ page }, testInfo) => {
  await practiceSet(`${testInfo.project.name}-done`);
  await page.goto("/learn");
  await expect(page.getByText("Your teacher set you practice:")).toBeVisible();
  await finishQuiz(page);
  await page.goto("/learn");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Your teacher set you practice:")).toHaveCount(0);
});
