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
