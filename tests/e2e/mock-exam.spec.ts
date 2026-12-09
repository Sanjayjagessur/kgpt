import { expect, test } from "@playwright/test";
import { validatePaper, MockPaperSchema } from "../../src/lib/mock-exam";
import { onboard, signIn } from "./helpers/flows";
import { mathsUnitIds, seedMockAttempt } from "./helpers/mock-paper";
import { adminClient, createTestStudent, deleteTestStudent } from "./helpers/supabase";

test.skip(!adminClient(), "Supabase keys are not configured");

const switchedOn = process.env.MOCK_EXAMS_ENABLED === "true";
let student: { id: string; email: string; password: string } | null = null;

test.afterEach(async () => {
  if (!student) return;
  const admin = adminClient()!;
  const { data } = await admin.from("mock_attempts").select("paper_id").eq("user_id", student.id);
  await deleteTestStudent(student.id);
  const ids = (data ?? []).map((r) => r.paper_id).filter((x): x is string => !!x);
  if (ids.length) await admin.from("mock_papers").delete().in("id", ids);
  student = null;
});

async function grade9(page: import("@playwright/test").Page, tag: string, grade = 9) {
  student = await createTestStudent(`mock-${tag}`);
  await signIn(page, student!);
  await onboard(page, ["Mathematics"], grade);
  return student!;
}

test.describe("start a mock (API)", () => {
  test.skip(({ isMobile }) => isMobile, "API checks run once");

  test("start refuses a Grade 10 student", async ({ page }) => {
    await grade9(page, "g10", 10);
    const res = await page.request.post("/api/mock-exams", { data: { mode: "screen" } });
    expect(res.status()).toBe(404);
  });

  test("start refuses when the switch is off", async ({ page }) => {
    test.skip(switchedOn, "MOCK_EXAMS_ENABLED is on in this environment; checked by hand in Task 7");
    await grade9(page, "off");
    const res = await page.request.post("/api/mock-exams", { data: { mode: "screen" } });
    expect(res.status()).toBe(404);
  });

  test("second start returns in_progress", async ({ page }) => {
    const s = await grade9(page, "open");
    const { attemptId } = await seedMockAttempt(adminClient()!, s.id, { status: "ready" });
    const res = await page.request.post("/api/mock-exams", { data: { mode: "screen" } });
    expect(res.status()).toBe(409);
    expect(await res.json()).toEqual({ error: "in_progress", attemptId });
  });

  test("daily limit: two mocks today are the limit", async ({ page }) => {
    const s = await grade9(page, "limit");
    const admin = adminClient()!;
    await seedMockAttempt(admin, s.id, { status: "marked" });
    await seedMockAttempt(admin, s.id, { status: "abandoned" });
    const res = await page.request.post("/api/mock-exams", { data: { mode: "screen" } });
    expect(res.status()).toBe(429);
    expect(await res.json()).toEqual({ error: "daily_limit" });
  });

  test("a paper write that was killed no longer blocks the student", async ({ page }) => {
    const s = await grade9(page, "stale");
    const admin = adminClient()!;
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    await seedMockAttempt(admin, s.id, { status: "writing", paper_id: null, created_at: tenMinutesAgo });
    await seedMockAttempt(admin, s.id, { status: "marked" });
    await seedMockAttempt(admin, s.id, { status: "marked" });
    // Not 409 in_progress: the stale write counts as failed, so the daily limit (2 marked) is what stops it.
    const res = await page.request.post("/api/mock-exams", { data: { mode: "screen" } });
    expect(res.status()).toBe(429);
    expect(await res.json()).toEqual({ error: "daily_limit" });
  });

  test("writes a valid paper (failed attempts don't count against the limit)", async ({ page }) => {
    test.setTimeout(600_000);
    const s = await grade9(page, "write");
    const admin = adminClient()!;
    await seedMockAttempt(admin, s.id, { status: "marked" });
    for (let i = 0; i < 3; i++) await seedMockAttempt(admin, s.id, { status: "failed" });

    const res = await page.request.post("/api/mock-exams", { data: { mode: "screen" } });
    expect(res.status()).toBe(202);
    const { attemptId } = (await res.json()) as { attemptId: string };

    const t0 = Date.now();
    let status = "writing";
    let paperId: string | null = null;
    for (let i = 0; i < 80 && status === "writing"; i++) {
      await page.waitForTimeout(5_000);
      const { data } = await admin.from("mock_attempts").select("status, paper_id").eq("id", attemptId).single();
      status = data!.status;
      paperId = data!.paper_id;
    }
    expect(status).toBe("ready");
    // Production stops the background write at 300 s (maxDuration); leave a margin.
    expect(Date.now() - t0).toBeLessThan(270_000);
    const { data: paper } = await admin.from("mock_papers").select("content").eq("id", paperId!).single();
    const parsed = MockPaperSchema.parse(paper!.content);
    expect(validatePaper(parsed, await mathsUnitIds(admin))).toEqual({ ok: true });
  });
});

async function axe(page: import("@playwright/test").Page, label: string) {
  const { default: AxeBuilder } = await import("@axe-core/playwright");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((v) => `${label}: ${v.id} (${v.nodes[0]?.target})`)).toEqual([]);
}

test.describe("sitting a mock on screen", () => {
  test.skip(!switchedOn, "MOCK_EXAMS_ENABLED is off");

  test("the card shows for Grade 9 maths only", async ({ page }) => {
    await grade9(page, "card");
    await page.goto("/revision/mathematics");
    await expect(page.getByRole("heading", { name: "NCE Mathematics mock exam" })).toBeVisible();
    await page.getByRole("link", { name: /mock exam/i }).first().click();
    await expect(page).toHaveURL(/\/revision\/mathematics\/mock$/);
    await expect(page.locator("h1")).toHaveText("NCE Mathematics mock exam");
    await axe(page, "mock home");
  });

  test("a Grade 10 student sees no card and no mock pages", async ({ page }) => {
    await grade9(page, "card10", 10);
    await page.goto("/revision/mathematics");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("NCE Mathematics mock exam")).toHaveCount(0);
    // Streamed pages answer 200 before notFound() runs, so check what the student sees.
    await page.goto("/revision/mathematics/mock");
    await expect(page.getByRole("heading", { name: "We can't find that page" })).toBeVisible();
  });

  test("answers survive a refresh and the timer keeps the server deadline", async ({ page }) => {
    const s = await grade9(page, "sit");
    const { attemptId } = await seedMockAttempt(adminClient()!, s.id, { status: "ready" });
    await page.goto(`/revision/mathematics/mock/${attemptId}`);
    await page.getByRole("button", { name: "Start the timer and begin" }).click();

    // The fixture's Q1 is multiple choice; Q11 a 4-mark short answer.
    const q1 = page.getByRole("group", { name: "Question 1" });
    await q1.locator("label").nth(2).click();
    await page.getByLabel("Answer to question 11").fill("x = 7");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10_000 });
    const before = await page.getByTestId("time-left").getAttribute("data-deadline");

    await page.reload();
    await expect(page.getByRole("group", { name: "Question 1" }).getByRole("radio").nth(2)).toBeChecked();
    await expect(page.getByLabel("Answer to question 11")).toHaveValue("x = 7");
    expect(await page.getByTestId("time-left").getAttribute("data-deadline")).toBe(before);
    await expect(page.getByTestId("time-left")).toHaveText(/^1:59:|^2:00:/);

    // The page never carries the mark scheme or model answers.
    const html = await page.content();
    // As object fields (plain or escaped in the RSC payload), not UI message keys like "markSchemeTitle".
    // "modelAnswer" is also a UI message key, so model answers are checked by the fixture's text.
    expect(html).not.toMatch(/markScheme\\*"\s*:/);
    expect(html).not.toMatch(/correctOption\\*"\s*:/);
    expect(html).not.toContain("Fixture model answer");
    expect(html).not.toContain("Correct method");
    await axe(page, "exam");
  });

  test("an attempt left open past its deadline is submitted when reopened", async ({ page }) => {
    const s = await grade9(page, "late");
    const admin = adminClient()!;
    const started = new Date(Date.now() - 123 * 60_000);
    const deadline = new Date(started.getTime() + 120 * 60_000);
    const { attemptId } = await seedMockAttempt(admin, s.id, {
      status: "in_progress",
      started_at: started.toISOString(),
      deadline_at: deadline.toISOString(),
      answers: { "1": { answer: "", working: "", option: 1 } },
    });
    await page.goto(`/revision/mathematics/mock/${attemptId}`);
    await expect(page.getByRole("heading", { name: /time is up/i })).toBeVisible();
    const { data } = await admin.from("mock_attempts").select("status, submitted_at").eq("id", attemptId).single();
    expect(data!.status).toBe("submitted");
    expect(new Date(data!.submitted_at!).getTime()).toBe(deadline.getTime());
  });
});
