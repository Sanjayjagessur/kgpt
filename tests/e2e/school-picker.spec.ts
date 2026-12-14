import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { onboard, signIn } from "./helpers/flows";
import { adminClient, createTestStudent, deleteTestStudent } from "./helpers/supabase";

// The picker is behind STUDENT_SCHOOL_PICKER_ENABLED. Tests for "on" need a server started with it
// set to "true" (and the same value in the test process); the default run checks it stays hidden.
const ON = process.env.STUDENT_SCHOOL_PICKER_ENABLED === "true";

test.skip(!adminClient(), "Supabase keys are not configured");

let student: { id: string; email: string; password: string } | null = null;
test.afterEach(async () => {
  if (student) await deleteTestStudent(student.id);
  student = null;
});

async function profileSchool(id: string) {
  const { data } = await adminClient()!.from("profiles").select("school_id, school_status").eq("id", id).single();
  return data!;
}

/** Onboarding steps without waiting for /learn (with the switch on, the school question comes next). */
async function onboardUntilSchool(page: Page) {
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel("Name").fill("Aisha");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: /Grade 9\b/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Start learning" }).click();
  await expect(page).toHaveURL(/\/school$/, { timeout: 20_000 });
}

test("privacy page explains the school", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Your school" })).toBeVisible();
  await expect(page.getByText(/never who they are/)).toBeVisible();
});

test.describe("switch off", () => {
  test.skip(ON, "the switch is on");

  test("picker is hidden when the switch is off", async ({ page }, info) => {
    student = await createTestStudent(`school-off-${info.project.name}`);
    await signIn(page, student!);
    await onboard(page); // lands on /learn: no school question
    const res = await page.goto("/school");
    expect(res?.status()).toBe(404);
    expect((await profileSchool(student!.id)).school_status).toBeNull();
  });
});

test.describe("switch on", () => {
  test.skip(!ON, "STUDENT_SCHOOL_PICKER_ENABLED is not true");

  test("new student picks a school after onboarding", async ({ page }, info) => {
    student = await createTestStudent(`school-new-${info.project.name}`);
    await signIn(page, student!);
    await onboardUntilSchool(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Which school do you go to?");
    const { data: school } = await adminClient()!.from("schools").select("id, name").order("name").limit(1).single();
    await page.getByLabel("Search for your school").fill(school!.name.slice(0, 6));
    await page.getByRole("radio", { name: new RegExp(school!.name) }).check();
    await page.getByRole("button", { name: "Save my school" }).click();
    await expect(page).toHaveURL(/\/learn$/, { timeout: 20_000 });
    expect(await profileSchool(student!.id)).toEqual({ school_id: school!.id, school_status: "listed" });
  });

  test("existing student without a school is asked once", async ({ page }, info) => {
    student = await createTestStudent(`school-old-${info.project.name}`);
    await signIn(page, student!);
    await onboardUntilSchool(page);
    // Leaving and coming back still asks: there is no skip.
    await page.goto("/learn");
    await expect(page).toHaveURL(/\/school$/);
    await page.getByRole("radio", { name: "I'm not at a school" }).check();
    await page.getByRole("button", { name: "Save my school" }).click();
    await expect(page).toHaveURL(/\/learn$/, { timeout: 20_000 });
    await page.goto("/learn");
    await expect(page).toHaveURL(/\/learn$/);
    expect(await profileSchool(student!.id)).toEqual({ school_id: null, school_status: "no_school" });
  });

  test("saving with nothing chosen says what to do", async ({ page }, info) => {
    student = await createTestStudent(`school-none-${info.project.name}`);
    await signIn(page, student!);
    await onboardUntilSchool(page);
    await page.getByRole("button", { name: "Save my school" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Choose your school" })).toBeVisible();
    await expect(page).toHaveURL(/\/school$/);
  });

  test("school page has no WCAG A/AA violations", async ({ page }, info) => {
    student = await createTestStudent(`school-axe-${info.project.name}`);
    await signIn(page, student!);
    await onboardUntilSchool(page);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
