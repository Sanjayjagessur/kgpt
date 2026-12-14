import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { onboard, signIn } from "./helpers/flows";
import { adminClient, createTestStudent, deleteTestStudent, passStartingCheck } from "./helpers/supabase";

// Grade 10 Mathematics, Unit 1, Lesson 1. Its English content is already cached,
// so these tests never call the AI.
const UNIT = "7899c924-4998-5184-bbda-1a63f3c18c3b";
const LESSON = "be0da5e5-db62-57bc-b7a5-dc927f299571";
const LESSON_URL = `/learn/mathematics/${UNIT}/${LESSON}`;

test.skip(!adminClient(), "Supabase keys are not configured");

let student: { id: string; email: string; password: string } | null = null;

test.beforeEach(async ({ page }, testInfo) => {
  student = await createTestStudent(`learn-${testInfo.project.name}`);
  await signIn(page, student!);
  await onboard(page);
  await passStartingCheck(student!.id, UNIT);
});

test.afterEach(async () => {
  if (student) await deleteTestStudent(student.id);
});

test("browse from subject to unit to lesson", async ({ page }) => {
  await page.getByRole("link", { name: /Mathematics/ }).first().click();
  await expect(page).toHaveURL(/\/learn\/mathematics$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mathematics");

  await page.getByRole("link", { name: /Numbers and number systems/ }).click();
  await expect(page).toHaveURL(new RegExp(`/learn/mathematics/${UNIT}$`));
  await page.getByRole("link", { name: "Start", exact: true }).click();

  await expect(page).toHaveURL(new RegExp(LESSON_URL));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sets and Venn diagrams");
  await expect(page.getByRole("heading", { name: "Check your understanding" })).toBeVisible();
  // Maths is rendered with KaTeX.
  await expect(page.locator(".katex").first()).toBeVisible();
});

test("completing a lesson updates progress and the Today plan", async ({ page }) => {
  await page.goto(LESSON_URL);
  const checks = page.locator('section[aria-labelledby="checks-title"] article');
  const count = await checks.count();
  expect(count).toBeGreaterThanOrEqual(3);

  for (let i = 0; i < count; i++) {
    const q = checks.nth(i);
    if ((await q.getByRole("radio").count()) > 0) {
      await q.locator("label").first().click();
      await q.getByRole("button", { name: "Check answer" }).click();
      await expect(q.getByText(/Correct|Not quite/)).toBeVisible();
    } else {
      await q.getByRole("button", { name: "Show model answer" }).click();
      await q.getByRole("button", { name: "Yes, I got it" }).click();
    }
  }
  await expect(page.getByText(new RegExp(`of ${count} correct`))).toBeVisible();

  await page.getByRole("button", { name: "Mark lesson as complete" }).click();
  await expect(page.getByText("Lesson complete")).toBeVisible();
  await expect(page.getByRole("link", { name: "Next lesson" })).toBeVisible();

  // The Today plan now points to the next lesson in the unit.
  await page.goto("/learn");
  const plan = page.getByRole("region", { name: "Today's plan" });
  await expect(plan).toContainText("Start: Indices and laws of indices");
});

test("worked examples reveal one step at a time", async ({ page }) => {
  await page.goto(LESSON_URL);
  const example = page.locator("article").filter({ hasText: "Example 1" });
  await expect(example.locator("[data-step]")).toHaveCount(0);
  await example.getByRole("button", { name: "Show next step" }).click();
  await expect(example.locator("[data-step]")).toHaveCount(1);
  await expect(example.locator("[data-step]").first()).toBeFocused();
  await example.getByRole("button", { name: "Show all steps" }).click();
  await expect(example.getByText("Answer", { exact: true })).toBeVisible();
});

test("subject search filters and shows an empty state", async ({ page }) => {
  const search = page.getByRole("searchbox", { name: "Search your subjects" });
  await search.fill("phy");
  const grid = page.getByRole("region", { name: "Your subjects" });
  await expect(grid.getByRole("link")).toHaveCount(1);
  await search.fill("zzz");
  await expect(grid.getByText(/No subjects match/)).toBeVisible();
  await grid.getByRole("button", { name: "Clear search" }).click();
  await expect(grid.getByRole("link")).toHaveCount(2);
});

test("learning pages have no WCAG A/AA violations", async ({ page }) => {
  for (const url of ["/learn/mathematics", `/learn/mathematics/${UNIT}`, LESSON_URL]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations, `${url}: ${results.violations.map((v) => `${v.id} (${v.nodes[0]?.target})`).join(", ")}`).toEqual([]);
  }
});

test("subjects outside the student's grade or unknown ids are not found", async ({ page }) => {
  // Pages stream inside the shell, so check the not-found view rather than the status code.
  await page.goto("/learn/life-skills"); // Life Skills is Grades 7–9 only
  await expect(page.getByRole("heading", { name: "We can't find that page" })).toBeVisible();
  await page.goto("/learn/mathematics/not-a-uuid");
  await expect(page.getByRole("heading", { name: "We can't find that page" })).toBeVisible();
});

test("the lesson API rejects signed-out requests", async ({ request }) => {
  const res = await request.post(`/api/lessons/${LESSON}/content`);
  expect(res.status()).toBe(401);
});

test("mastering a unit shows the celebration once", async ({ page }) => {
  const admin = adminClient()!;
  // Every other lesson in the unit is done and a quiz scored 100%, so finishing this lesson masters the unit.
  const { data: lessons } = await admin.from("lessons").select("id").eq("unit_id", UNIT).neq("id", LESSON);
  const now = new Date().toISOString();
  await admin.from("lesson_progress").insert(
    lessons!.map((l) => ({
      user_id: student!.id,
      lesson_id: l.id,
      status: "completed" as const,
      best_score: 100,
      last_viewed_at: now,
      completed_at: now,
    })),
  );
  await admin
    .from("quiz_attempts")
    .insert({ user_id: student!.id, unit_id: UNIT, questions: [], answers: [], score: 100, completed_at: now });

  await page.goto(LESSON_URL);
  const checks = page.locator('section[aria-labelledby="checks-title"] article');
  const count = await checks.count();
  for (let i = 0; i < count; i++) {
    const q = checks.nth(i);
    if ((await q.getByRole("radio").count()) > 0) {
      await q.locator("label").first().click();
      await q.getByRole("button", { name: "Check answer" }).click();
    } else {
      await q.getByRole("button", { name: "Show model answer" }).click();
      await q.getByRole("button", { name: "Yes, I got it" }).click();
    }
  }
  await page.getByRole("button", { name: "Mark lesson as complete" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Numbers and number systems" })).toBeVisible();
  await expect(dialog).toContainText("Unit mastered");
  await expect(dialog).toContainText(/1 of \d+ units mastered/);
  await expect(dialog.getByRole("link", { name: /^Next: / })).toBeVisible();

  const results = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByText("Lesson complete").or(page.getByRole("heading", { name: "Check your understanding" })).first()).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("opening a lesson adds a lesson_views row each time", async ({ page }) => {
  const views = async () => {
    const { count, error } = await adminClient()!
      .from("lesson_views")
      .select("id", { count: "exact", head: true })
      .eq("user_id", student!.id);
    expect(error).toBeNull();
    return count;
  };
  await page.goto(LESSON_URL);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sets and Venn diagrams");
  await expect.poll(views, { timeout: 15_000 }).toBe(1);
  await page.reload();
  await expect.poll(views, { timeout: 15_000 }).toBe(2);
});
