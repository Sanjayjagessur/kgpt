import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers/flows";
import { adminClient, createTestUser, deleteTestStudent, signedInClient } from "./helpers/supabase";

test.skip(!adminClient(), "Supabase keys are not configured");

// One teacher with one class per worker, made through the real application flow.
let teacherClass: { id: string; code: string } | null = null;
const created: string[] = [];

test.beforeAll(async ({}, testInfo) => {
  const tag = `cls-ui-${testInfo.project.name}`;
  const teacher = (await createTestUser(`${tag}-t`))!;
  const admin = (await createTestUser(`${tag}-a`, "ministry_admin"))!;
  created.push(teacher.id, admin.id);
  const teacherClient = await signedInClient(teacher.email, teacher.password);
  const { data: school } = await teacherClient.from("schools").select("id").order("name").limit(1).single();
  const { data: appId, error } = await teacherClient.rpc("submit_teacher_application", {
    p_full_name: "Mrs Test Teacher",
    p_school_id: school!.id,
    p_subjects: ["mathematics"],
    p_staff_number: null,
    p_note: null,
  });
  if (error) throw error;
  const adminCli = await signedInClient(admin.email, admin.password);
  const { error: decideError } = await adminCli.rpc("decide_teacher_application", {
    p_application_id: appId,
    p_decision: "approved",
    p_reason: null,
  });
  if (decideError) throw decideError;
  const approved = await signedInClient(teacher.email, teacher.password);
  const { data: cls, error: classError } = await approved.rpc("create_class", {
    p_name: "Grade 10 Red",
    p_subject_id: "mathematics",
    p_grade: 10,
    p_academic_year: 2026,
  });
  if (classError) throw classError;
  teacherClass = { id: cls[0].id, code: cls[0].join_code };
});

test.afterAll(async () => {
  await Promise.all(created.map((id) => deleteTestStudent(id)));
});

/** A signed-in, onboarded student on the classes page. */
async function studentOnClasses(page: Page, tag: string) {
  const student = (await createTestUser(tag))!;
  created.push(student.id);
  const admin = adminClient()!;
  await admin
    .from("profiles")
    .update({ display_name: "Aisha", grade: 10, onboarded_at: new Date().toISOString() })
    .eq("id", student.id);
  await admin.from("student_subjects").insert({ user_id: student.id, subject_id: "mathematics" });
  await signIn(page, student);
  await expect(page).toHaveURL(/\/learn$/, { timeout: 20_000 });
  await page.goto("/classes");
  await expect(page.getByRole("heading", { name: "My classes", level: 1 })).toBeVisible();
  return student;
}

test("student joins a class with a code typed in lowercase and sees it listed", async ({ page }, testInfo) => {
  await studentOnClasses(page, `cls-join-${testInfo.project.name}`);
  await page.getByLabel("Class code").fill(teacherClass!.code.toLowerCase());
  await page.getByRole("button", { name: "Join class" }).click();
  await expect(page.getByRole("status")).toContainText("You joined Grade 10 Red");
  const card = page.getByRole("listitem").filter({ hasText: "Grade 10 Red" });
  await expect(card).toContainText("Mathematics");
  await expect(card).toContainText("Mrs Test Teacher");
});

test("wrong code shows how to fix it", async ({ page }, testInfo) => {
  await studentOnClasses(page, `cls-wrong-${testInfo.project.name}`);
  await page.getByLabel("Class code").fill("ZZZZ-ZZZZ");
  await page.getByRole("button", { name: "Join class" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "No class has this code" })).toBeVisible();
  await page.getByLabel("Class code").fill("ABC");
  await page.getByRole("button", { name: "Join class" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "8 letters and numbers" })).toBeVisible();
});

test("student leaves a class", async ({ page }, testInfo) => {
  await studentOnClasses(page, `cls-leave-${testInfo.project.name}`);
  await page.getByLabel("Class code").fill(teacherClass!.code);
  await page.getByRole("button", { name: "Join class" }).click();
  const card = page.getByRole("listitem").filter({ hasText: "Grade 10 Red" });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Leave class" }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByText("You haven't joined a class yet")).toBeVisible();
});

test("classes page passes axe", async ({ page }, testInfo) => {
  await studentOnClasses(page, `cls-axe-${testInfo.project.name}`);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.map((v) => `${v.id} (${v.nodes[0]?.target})`)).toEqual([]);
});
