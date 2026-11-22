import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { CheckBankSchema, validateCheckBank } from "../../src/lib/starting-check";
import { onboard, signIn } from "./helpers/flows";
import { adminClient, createTestStudent, deleteTestStudent, passStartingCheck } from "./helpers/supabase";

// Grade 10 Mathematics, Unit 1. The first run generates its English check (one
// real AI call); later runs read the cached row.
const UNIT = "7899c924-4998-5184-bbda-1a63f3c18c3b";
const LESSON = "be0da5e5-db62-57bc-b7a5-dc927f299571";
const UNIT_URL = `/learn/mathematics/${UNIT}`;
const LESSON_URL = `${UNIT_URL}/${LESSON}`;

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
  // The dev server renders the result page on demand after the refresh, which can
  // take longer than the default wait when the whole suite is running.
  await expect(page.getByRole("heading", { name: "Where you are" })).toBeVisible({ timeout: 45_000 });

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

test("a new unit asks for the check first", async ({ page }) => {
  await page.goto(UNIT_URL);
  await expect(page.getByRole("heading", { name: "Before you start: a quick check" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Start the check" })).toHaveAttribute("href", `${UNIT_URL}/check`);
  await expect(page.getByRole("link", { name: "Start", exact: true })).toHaveCount(0);

  const items = page.locator("ol", { hasText: "Lesson 1" }).locator("> li");
  expect(await items.count()).toBeGreaterThan(0);
  await expect(items.locator("a")).toHaveCount(0);
  for (const item of await items.all()) await expect(item).toContainText("Locked until you take the check");
});

test("lesson links are blocked until the check is done", async ({ page }) => {
  await page.goto(LESSON_URL);
  await expect(page).toHaveURL(new RegExp(`${UNIT_URL}$`));

  const res = await page.request.post(`/api/lessons/${LESSON}/content`);
  expect(res.status()).toBe(403);
  expect(await res.json()).toEqual({ error: "check_required" });

  // The view is recorded asynchronously, so give a stray write time to show up.
  const admin = adminClient()!;
  const counts: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { count } = await admin
      .from("lesson_progress")
      .select("lesson_id", { count: "exact", head: true })
      .eq("user_id", student!.id);
    counts.push(count ?? 0);
    await page.waitForTimeout(500);
  }
  expect(counts).toEqual([0, 0, 0, 0]);
});

test("students already partway through are not blocked", async ({ page }) => {
  const { error } = await adminClient()!
    .from("lesson_progress")
    .insert({ user_id: student!.id, lesson_id: LESSON, status: "in_progress" });
  expect(error).toBeNull();

  await page.goto(LESSON_URL);
  await expect(page).toHaveURL(new RegExp(`${LESSON_URL}$`));

  await page.goto(UNIT_URL);
  await expect(page.getByText("Take the quick check")).toBeVisible();
  await expect(page.getByRole("link", { name: "Start the check" })).toHaveAttribute("href", `${UNIT_URL}/check`);
  const items = page.locator("ol", { hasText: "Lesson 1" }).locator("> li");
  await expect(items.locator("a")).toHaveCount(await items.count());
  await expect(page.getByText("Locked until you take the check")).toHaveCount(0);
});

test("after the check, the unit shows where you are", async ({ page }) => {
  const { data: lessons } = await adminClient()!.from("lessons").select("position").eq("unit_id", UNIT).order("position");
  await passStartingCheck(student!.id, UNIT, {
    lessons: lessons!.map((l, i) => ({ position: l.position, status: i === 0 ? ("known" as const) : ("learn" as const) })),
    prerequisites: [],
  });

  await page.goto(UNIT_URL);
  await expect(page.getByRole("heading", { name: "Where you are" })).toBeVisible();
  await expect(page.getByText("%")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "See details" })).toBeVisible();
  const items = page.locator("ol", { hasText: "Lesson 1" }).locator("> li");
  await expect(items.locator("a")).toHaveCount(await items.count());
  await expect(page.getByText("Locked until you take the check")).toHaveCount(0);
});

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.map((v) => `${v.id} (${v.nodes[0]?.target})`)).toEqual([]);
}

/** Starts the check and answers every question: option 1 for odd, "I don't know yet" for even. */
async function takeTheCheck(page: Page, onQuestion?: () => Promise<void>) {
  await page.getByRole("button", { name: "Start the check" }).click();
  const total = await totalQuestions(page);
  for (let n = 1; n <= total; n++) {
    if (n === 1) await onQuestion?.();
    if (n % 2 === 1) await page.getByRole("radio").first().check({ force: true });
    else await page.getByRole("radio", { name: "I don't know yet" }).check({ force: true });
    if (n < total) await page.getByRole("button", { name: "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "See where you are" }).click();
  await expect(page.getByRole("heading", { name: "Where you are" })).toBeVisible();
}

test("take the check and see where you are", async ({ page }) => {
  await page.goto(UNIT_URL);
  await page.getByRole("link", { name: "Start the check" }).click();
  await expect(page).toHaveURL(new RegExp(`${CHECK_URL}$`));
  await expect(page.getByRole("heading", { name: "Before you start: a quick check" })).toBeVisible();
  await expectNoAxeViolations(page);

  await takeTheCheck(page, async () => {
    await expect(page.getByRole("radio").first()).toBeVisible();
    expect(await page.content()).not.toContain("correctOption");
    await expectNoAxeViolations(page);
  });

  const groups = page.getByRole("heading", { name: /^(You already know|You'll learn|Refresh first)$/ });
  expect(await groups.count()).toBeGreaterThan(0);
  expect(await page.content()).not.toContain("correctOption");
  await expectNoAxeViolations(page);
});

test("retake gives the questions in a new attempt", async ({ page }) => {
  await page.goto(CHECK_URL);
  await takeTheCheck(page);
  await page.getByRole("link", { name: "Retake the check" }).click();
  await expect(page.getByRole("heading", { name: "Before you start: a quick check" })).toBeVisible();
  await page.getByRole("button", { name: "Start the check" }).click();
  await expect(page.getByText(/^Question 1 of \d+$/)).toBeVisible();

  await expect.poll(async () => (await attemptsFor(student!.id)).length).toBe(2);
  const attempts = await attemptsFor(student!.id);
  expect(attempts.filter((a) => a.completed_at !== null)).toHaveLength(1);
  expect(attempts.filter((a) => a.completed_at === null)).toHaveLength(1);
});

test("opening a retake without starting it creates no attempt", async ({ page }) => {
  await page.goto(CHECK_URL);
  await takeTheCheck(page);
  await page.getByRole("link", { name: "Retake the check" }).click();
  await expect(page.getByRole("heading", { name: "Before you start: a quick check" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Where you are" })).toBeVisible();

  // A stray start would land asynchronously, so sample a few times.
  const counts: number[] = [];
  for (let i = 0; i < 4; i++) {
    counts.push((await attemptsFor(student!.id)).length);
    await page.waitForTimeout(500);
  }
  expect(counts).toEqual([1, 1, 1, 1]);

  await page.goto(CHECK_URL);
  await expect(page.getByRole("heading", { name: "Where you are" })).toBeVisible();
  expect(await attemptsFor(student!.id)).toHaveLength(1);
});

test("an answer lost on the server is asked again, and the check stays unfinished", async ({ page }) => {
  await page.goto(CHECK_URL);
  await page.getByRole("button", { name: "Start the check" }).click();
  const total = await totalQuestions(page);
  for (let i = 0; i < total - 1; i++) await answerAndNext(page);
  await page.getByRole("radio").first().check({ force: true });

  // Every answer saved, then the second one goes missing on the server.
  await expect
    .poll(async () => ((await attemptsFor(student!.id))[0]?.answers as unknown[] | undefined)?.filter((a) => a !== null).length)
    .toBe(total);
  const [attempt] = await attemptsFor(student!.id);
  const answers = [...(attempt.answers as (number | null)[])];
  answers[1] = null;
  const { error } = await adminClient()!.from("check_attempts").update({ answers }).eq("id", attempt.id);
  expect(error).toBeNull();

  await page.getByRole("button", { name: "See where you are" }).click();
  await expect(page.getByText("One of your answers didn't save. Please answer this question again.")).toBeVisible();
  await expect(page.getByText(`Question 2 of ${total}`)).toBeVisible();
  await expect(page.getByRole("radio").first()).not.toBeChecked();
  await expect(page.getByText("We couldn't check your answers")).toHaveCount(0);

  const after = await attemptsFor(student!.id);
  expect(after).toHaveLength(1);
  expect(after[0].completed_at).toBeNull();
});

test("a lesson cannot be completed while the unit needs the check", async ({ page }) => {
  await passStartingCheck(student!.id, UNIT);
  await page.goto(LESSON_URL);
  const complete = page.getByRole("button", { name: "Mark lesson as complete" });
  await expect(complete).toBeVisible();

  // Opening the lesson records a visit, which would make the check optional: remove it and the check.
  const admin = adminClient()!;
  await expect
    .poll(async () => (await admin.from("lesson_progress").select("lesson_id").eq("user_id", student!.id)).data?.length)
    .toBe(1);
  expect((await admin.from("check_attempts").delete().eq("user_id", student!.id)).error).toBeNull();
  expect((await admin.from("lesson_progress").delete().eq("user_id", student!.id)).error).toBeNull();

  // Answer the lesson's multiple choice questions, then try to complete it.
  const questions = page.locator("article", { has: page.getByRole("button", { name: "Check answer" }) });
  // Each answered question drops out of `questions`, so always take the first one left.
  while ((await questions.count()) > 0) {
    const q = questions.first();
    await q.getByRole("radio").first().check({ force: true });
    await q.getByRole("button", { name: "Check answer" }).click();
  }
  await complete.click();
  await expect(page.getByText("Your progress wasn't saved.")).toBeVisible();
  await expect(page.getByText("Lesson complete")).toHaveCount(0);

  const { data: completed } = await admin
    .from("lesson_progress")
    .select("lesson_id")
    .eq("user_id", student!.id)
    .eq("lesson_id", LESSON)
    .not("completed_at", "is", null);
  expect(completed).toEqual([]);
});

test.describe("when the check can't be prepared", () => {
  const SKIP_UNIT = "fef00bc0-1d89-5217-b52f-a639f75cc06a"; // Grade 10 Mathematics, Unit 2
  const CONTROL_UNIT = "69f4dc7f-21c4-55c9-9683-81af8e1b9861"; // Grade 10 Mathematics, Unit 3

  async function completedAttempts(unitId: string) {
    const { data } = await adminClient()!
      .from("check_attempts")
      .select("id, questions, result")
      .eq("user_id", student!.id)
      .eq("unit_id", unitId)
      .not("completed_at", "is", null);
    return data ?? [];
  }

  test("the student can go on to the lessons, but never skip a real check", async ({ page }) => {
    const admin = adminClient()!;
    // These units must have no English check: nothing here may generate or write one.
    for (const unitId of [SKIP_UNIT, CONTROL_UNIT]) {
      const { data } = await admin.from("unit_checks").select("unit_id").eq("unit_id", unitId).eq("locale", "en");
      expect(data, `unit ${unitId} has a cached check; pick another unit`).toEqual([]);
    }
    await page.route("**/api/units/*/check", (r) =>
      r.fulfill({ status: 502, contentType: "application/json", body: '{"error":"generation_failed"}' }),
    );

    const unitUrl = `/learn/mathematics/${SKIP_UNIT}`;
    await page.goto(`${unitUrl}/check`);
    await expect(
      page.getByText("We couldn't prepare the check right now. You can try again, or go straight to the lessons."),
    ).toBeVisible();
    const actionRequest = page.waitForRequest((r) => r.method() === "POST" && !!r.headers()["next-action"]);
    await page.getByRole("button", { name: "Continue to the lessons" }).click();
    const request = await actionRequest;

    await expect(page).toHaveURL(new RegExp(`${unitUrl}$`));
    const items = page.locator("ol", { hasText: "Lesson 1" }).locator("> li");
    await expect(items.first()).toBeVisible();
    await expect(items.locator("a")).toHaveCount(await items.count());
    await expect(page.getByText("Locked until you take the check")).toHaveCount(0);

    const skipped = await completedAttempts(SKIP_UNIT);
    expect(skipped).toHaveLength(1);
    expect(skipped[0].questions).toEqual([]);
    const lessons = (skipped[0].result as { lessons: { status: string }[] }).lessons;
    expect(lessons.length).toBeGreaterThan(0);
    expect(lessons.every((l) => l.status === "learn")).toBe(true);

    // Replay the same server action directly: it works for another unit without a check ...
    const headers = await request.allHeaders();
    const replay = (unitId: string) =>
      page.request.post(request.url(), {
        headers: { "next-action": headers["next-action"], "content-type": headers["content-type"], accept: "text/x-component" },
        data: JSON.stringify([{ unitId }]),
      });
    expect((await replay(CONTROL_UNIT)).ok()).toBe(true);
    await expect.poll(async () => (await completedAttempts(CONTROL_UNIT)).length).toBe(1);

    // ... and is refused for Unit 1, which has a real check.
    expect((await replay(UNIT)).ok()).toBe(true);
    expect(await completedAttempts(UNIT)).toEqual([]);
  });
});

test("works at 360px", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone width only");
  await page.goto(CHECK_URL);
  await page.getByRole("button", { name: "Start the check" }).click();
  await expect(page.getByText(/^Question 1 of \d+$/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("the unit page has no accessibility violations while the check is required", async ({ page }) => {
  await page.goto(UNIT_URL);
  await expect(page.getByRole("heading", { name: "Before you start: a quick check" })).toBeVisible();
  await expect(page.getByText("Locked until you take the check").first()).toBeAttached();
  await expectNoAxeViolations(page);
});

test("the unit page has no accessibility violations while the check is optional", async ({ page }) => {
  const { error } = await adminClient()!
    .from("lesson_progress")
    .insert({ user_id: student!.id, lesson_id: LESSON, status: "in_progress" });
  expect(error).toBeNull();
  await page.goto(UNIT_URL);
  await expect(page.getByText("Take the quick check")).toBeVisible();
  await expectNoAxeViolations(page);
});

// Run with SCREENSHOTS=1 to refresh docs/screenshots/starting-check/.
test.describe("screenshots", () => {
  test.skip(!process.env.SCREENSHOTS, "Set SCREENSHOTS=1 to take screenshots");
  const dir = "docs/screenshots/starting-check";

  /** Hides the dev-server badge and lets entrance animations finish before a shot. */
  async function shoot(page: Page, name: string, fullPage = false) {
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.waitForTimeout(700);
    // A full-page capture would paste the fixed bottom bar into the middle of the page.
    if (fullPage) {
      await page.evaluate(() => {
        for (const el of document.querySelectorAll<HTMLElement>("body *")) {
          if (getComputedStyle(el).position === "fixed") el.style.display = "none";
        }
      });
    }
    await page.screenshot({ path: `${dir}/${name}.png`, fullPage });
  }

  test("take screenshots", async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    if (isMobile) {
      await page.goto(UNIT_URL);
      await expect(page.getByText("Locked until you take the check").first()).toBeVisible();
      await shoot(page, "unit-locked-mobile", true);
      await page.goto(CHECK_URL);
      await page.getByRole("heading", { name: "Before you start: a quick check" }).waitFor();
      await shoot(page, "check-intro-mobile");
      await page.getByRole("button", { name: "Start the check" }).click();
      await expect(page.getByRole("radio").first()).toBeVisible();
      await shoot(page, "check-question-mobile");
      for (let n = 1; ; n++) {
        const total = await totalQuestions(page);
        if (n % 2 === 1) await page.getByRole("radio").first().check({ force: true });
        else await page.getByRole("radio", { name: "I don't know yet" }).check({ force: true });
        if (n === total) break;
        await page.getByRole("button", { name: "Next", exact: true }).click();
      }
      await page.getByRole("button", { name: "See where you are" }).click();
      await expect(page.getByRole("heading", { name: "Where you are" })).toBeVisible();
      await shoot(page, "check-result-mobile", true);
    } else {
      await page.goto(CHECK_URL);
      await takeTheCheck(page);
      await shoot(page, "check-result-desktop", true);
    }
  });
});
