import { expect, test } from "@playwright/test";
import { validatePaper, MockPaperSchema, MockResultSchema } from "../../src/lib/mock-exam";
import { onboard, signIn } from "./helpers/flows";
import { FIXTURE_UNITS, fixturePaper, mathsUnitIds, seedMockAttempt } from "./helpers/mock-paper";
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

test.describe("marking and results", () => {
  test.skip(!switchedOn, "MOCK_EXAMS_ENABLED is off");

  function resultFor(paper: ReturnType<typeof fixturePaper>, total: number, weakUnit: string) {
    // Every MCQ right plus `total - 10` marks spread over the longer parts.
    let left = total - 10;
    const parts = paper.questions.flatMap((q) =>
      q.parts.map((p) => {
        const key = `${q.number}${p.label}`;
        const awarded = p.options.length ? 1 : Math.min(p.marks, Math.max(0, left));
        if (!p.options.length) left -= awarded;
        return { key, awarded, marks: p.marks, comment: `Comment on ${key}`, readable: true, transcription: "", page: null };
      }),
    );
    return { parts, total, grade: 4, weakUnits: [{ unitId: weakUnit, lost: 100 - total }] };
  }

  test("results page shows total, grade and weak units", async ({ page }) => {
    const s = await grade9(page, "results");
    const admin = adminClient()!;
    const unitIn = async (grade: number) => {
      const { data } = await admin.from("units").select("id, title").eq("subject_id", "mathematics").eq("grade", grade).order("position").limit(1).single();
      return { id: data!.id as string, title: (data!.title as Record<string, string>).en };
    };
    const [{ id: unit, title }, earlier] = await Promise.all([unitIn(9), unitIn(8)]);
    const paper = fixturePaper();
    const result = resultFor(paper, 63, unit);
    result.weakUnits.push({ unitId: earlier.id, lost: 6 });
    const { attemptId } = await seedMockAttempt(
      admin,
      s.id,
      { status: "marked", total: 63, grade: 4, result, submitted_at: new Date().toISOString() },
      paper,
    );

    await page.goto(`/revision/mathematics/mock/${attemptId}`);
    await expect(page.getByTestId("mock-total")).toHaveText("63");
    await expect(page.getByText("Grade 4", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: title }).first()).toBeVisible();
    await expect(page.getByText("Comment on 11")).toBeVisible();
    // Model answers only on request.
    await expect(page.getByText("Fixture model answer: 42")).toHaveCount(0);
    await page.getByRole("button", { name: "Show model answers" }).click();
    await expect(page.getByText("Fixture model answer: 42").first()).toBeVisible();
    await axe(page, "results");

    // Every link on the list opens: own-grade units have pages, earlier grades go to the tutor with the topic filled in.
    const revise = page.getByRole("region", { name: "What to revise" });
    const hrefs = await revise.getByRole("link").evaluateAll((links) => links.map((l) => l.getAttribute("href")!));
    expect(hrefs).toHaveLength(5);
    for (const href of hrefs) expect((await page.request.get(href)).status(), href).toBe(200);
    await revise.getByRole("link", { name: "Ask the tutor" }).click();
    await expect(page).toHaveURL(new RegExp(`/chat\\?subject=mathematics&unit=${earlier.id}$`));
    await expect(page.getByRole("textbox").first()).toHaveValue(new RegExp(earlier.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  });

  test("marking is idempotent", async ({ page, isMobile }) => {
    test.skip(isMobile, "API checks run once");
    const s = await grade9(page, "idem");
    const admin = adminClient()!;
    const paper = fixturePaper();
    const submittedAt = "2026-12-01T08:00:00.000Z";
    const { attemptId } = await seedMockAttempt(
      admin,
      s.id,
      { status: "marked", total: 63, grade: 4, result: resultFor(paper, 63, FIXTURE_UNITS[0]), submitted_at: submittedAt },
      paper,
    );
    const res = await page.request.post(`/api/mock-exams/${attemptId}/mark`);
    expect(res.status()).toBe(200);
    expect((await res.json()).total).toBe(63);
    const { data } = await admin.from("mock_attempts").select("submitted_at, status").eq("id", attemptId).single();
    expect(new Date(data!.submitted_at!).toISOString()).toBe(submittedAt);
    expect(data!.status).toBe("marked");
  });

  test("concurrent mark returns marking", async ({ page, isMobile }) => {
    test.skip(isMobile, "API checks run once");
    const s = await grade9(page, "conc");
    const now = new Date().toISOString();
    const { attemptId } = await seedMockAttempt(adminClient()!, s.id, {
      status: "marking",
      submitted_at: now,
      marking_started_at: now,
    });
    const res = await page.request.post(`/api/mock-exams/${attemptId}/mark`);
    expect(res.status()).toBe(202);
    expect(await res.json()).toEqual({ status: "marking" });
  });

  test("marking that was stopped runs again", async ({ page, isMobile }) => {
    test.skip(isMobile, "API checks run once");
    const s = await grade9(page, "stalemark");
    const admin = adminClient()!;
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    // Blank script: marked in code, no AI call.
    const { attemptId } = await seedMockAttempt(admin, s.id, {
      status: "marking",
      submitted_at: tenMinutesAgo,
      marking_started_at: tenMinutesAgo,
    });
    const res = await page.request.post(`/api/mock-exams/${attemptId}/mark`);
    expect(res.status()).toBe(200);
    const { data } = await admin.from("mock_attempts").select("status, total").eq("id", attemptId).single();
    expect(data).toEqual({ status: "marked", total: 0 });
  });

  test("marks an on-screen script (real AI)", async ({ page, isMobile }) => {
    test.skip(isMobile, "calls the AI once");
    test.setTimeout(330_000);
    const s = await grade9(page, "mark");
    const admin = adminClient()!;
    const paper = fixturePaper();
    const q11 = paper.questions[10];
    q11.stem = "Solve the equation $3x + 5 = 20$.";
    q11.parts[0].text = "Find $x$.";
    q11.parts[0].markScheme = [
      { point: "Subtracts 5 from both sides: $3x = 15$", marks: 2, kind: "method" },
      { point: "Divides both sides by 3", marks: 1, kind: "method" },
      { point: "$x = 5$", marks: 1, kind: "answer" },
    ];
    const q12 = paper.questions[11];
    q12.stem = "Expand and simplify $2(x + 3) + 4(x - 1)$.";
    q12.parts[0].text = "Give your answer in its simplest form.";
    q12.parts[0].markScheme = [
      { point: "Expands both brackets correctly: $2x + 6 + 4x - 4$", marks: 3, kind: "method" },
      { point: "$6x + 2$", marks: 1, kind: "answer" },
    ];
    const answers: Record<string, { answer: string; working: string; option: number | null }> = {};
    for (const q of paper.questions.slice(0, 10)) answers[String(q.number)] = { answer: "", working: "", option: q.parts[0].correctOption };
    answers["11"] = { answer: "x = 5", working: "3x = 20 - 5 = 15\nx = 15 / 3", option: null };
    answers["12"] = { answer: "6x + 10", working: "2x + 6 + 4x - 4", option: null };
    const { attemptId } = await seedMockAttempt(
      admin,
      s.id,
      { status: "submitted", answers, started_at: new Date(Date.now() - 3600_000).toISOString(), submitted_at: new Date().toISOString() },
      paper,
    );

    const res = await page.request.post(`/api/mock-exams/${attemptId}/mark`, { timeout: 310_000 });
    expect(res.status()).toBe(200);
    const { data } = await admin.from("mock_attempts").select("status, total, result").eq("id", attemptId).single();
    expect(data!.status).toBe("marked");
    const result = MockResultSchema.parse(data!.result);
    const byKey = new Map(result.parts.map((p) => [p.key, p]));
    expect(result.parts.slice(0, 10).reduce((n, p) => n + p.awarded, 0)).toBe(10);
    expect(byKey.get("11")!.awarded).toBe(4);
    expect(byKey.get("12")!.awarded).toBeGreaterThan(0);
    expect(byKey.get("12")!.awarded).toBeLessThan(4);
    expect(byKey.get("13")!.awarded).toBe(0);
    expect(data!.total).toBe(result.parts.reduce((n, p) => n + p.awarded, 0));
  });
});

test.describe("on paper", () => {
  test.skip(!switchedOn, "MOCK_EXAMS_ENABLED is off");

  test("print layout shows every question and its marks", async ({ page }) => {
    const s = await grade9(page, "print");
    const { attemptId } = await seedMockAttempt(adminClient()!, s.id, { mode: "paper", status: "ready" });
    await page.goto(`/revision/mathematics/mock/${attemptId}/print`);
    await expect(page.getByText("TIME: 2 HOURS")).toBeVisible();
    await expect(page.getByText("Calculators must NOT be used.")).toBeVisible();
    const paper = page.getByTestId("print-paper");
    for (const n of [1, 10, 11, 25, 30]) await expect(paper.getByTestId(`question-${n}`)).toBeVisible();
    const text = await paper.innerText();
    const marks = [...text.matchAll(/\[(\d+)\]/g)].reduce((n, m) => n + Number(m[1]), 0);
    expect(marks).toBe(100);
    await expect(page.getByText("myKPT mock · not an official MES paper")).toBeAttached();
    await axe(page, "print");

    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeHidden();
    await expect(page.getByText("myKPT mock · not an official MES paper")).toBeVisible();
  });

  test("paper mode shows print link, upload and the optional timer", async ({ page }) => {
    const s = await grade9(page, "paperhome");
    const { attemptId } = await seedMockAttempt(adminClient()!, s.id, { mode: "paper", status: "ready" });
    await page.goto(`/revision/mathematics/mock/${attemptId}`);
    await expect(page.getByRole("link", { name: "Open the printable paper" })).toBeVisible();
    await page.getByRole("button", { name: "Start a 2-hour timer" }).click();
    await expect(page.getByTestId("paper-timer")).toHaveText(/^1:59:|^2:00:/);
    await page.reload();
    await expect(page.getByTestId("paper-timer")).toHaveText(/^1:5\d:|^2:00:/);
    await page.setInputFiles('input[type="file"]', {
      name: "page1.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await expect(page.getByText("Page 1", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Hand in for marking" })).toBeEnabled();
    await axe(page, "paper mode");
  });

  test("the route refuses a second re-mark", async ({ page, isMobile }) => {
    test.skip(isMobile, "API checks run once");
    const s = await grade9(page, "remark");
    const admin = adminClient()!;
    const paper = fixturePaper();
    const parts = paper.questions.flatMap((q) =>
      q.parts.map((p) => ({
        key: `${q.number}${p.label}`,
        awarded: 0,
        marks: p.marks,
        comment: "",
        readable: q.number !== 12,
        transcription: "",
        page: 1,
      })),
    );
    const result = { parts, total: 0, grade: 7, weakUnits: [] };
    const used = await seedMockAttempt(admin, s.id, { mode: "paper", status: "marked", result, total: 0, grade: 7, remark_used: true }, paper);
    const res = await page.request.post(`/api/mock-exams/${used.attemptId}/mark`, { data: { remark: true } });
    expect(res.status()).toBe(409);
    expect(await res.json()).toEqual({ error: "remark_used" });

    const readable = { ...result, parts: parts.map((p) => ({ ...p, readable: true })) };
    const clean = await seedMockAttempt(admin, s.id, { mode: "paper", status: "marked", result: readable, total: 0, grade: 7 }, paper);
    const res2 = await page.request.post(`/api/mock-exams/${clean.attemptId}/mark`, { data: { remark: true } });
    expect(res2.status()).toBe(409);
    expect(await res2.json()).toEqual({ error: "nothing_to_remark" });
  });

  test("marks a handwritten script (real AI)", async ({ page, isMobile }) => {
    test.skip(isMobile || !process.env.MOCK_TEST_SCRIPT_DIR, "needs MOCK_TEST_SCRIPT_DIR with the owner's photos");
    test.setTimeout(330_000);
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = process.env.MOCK_TEST_SCRIPT_DIR!;
    const s = await grade9(page, "hand");
    const admin = adminClient()!;
    // The folder holds paper.json (the paper the student answered), key.json ({ "11": true, ... } = right on the script)
    // and the page photos, sorted by file name.
    const paper = MockPaperSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, "paper.json"), "utf8")));
    const key = JSON.parse(fs.readFileSync(path.join(dir, "key.json"), "utf8")) as Record<string, boolean>;
    const { attemptId } = await seedMockAttempt(admin, s.id, { mode: "paper", status: "ready" }, paper);
    const files = fs.readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
    const uploads = [];
    for (const f of files) {
      const ext = f.toLowerCase().endsWith(".png") ? "png" : f.toLowerCase().endsWith(".webp") ? "webp" : "jpg";
      const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
      const p = `${s.id}/mock/${attemptId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await admin.storage.from("attachments").upload(p, fs.readFileSync(path.join(dir, f)), { contentType: type });
      expect(error).toBeNull();
      uploads.push({ path: p, name: f, type });
    }
    await admin.from("mock_attempts").update({ uploads, status: "submitted", submitted_at: new Date().toISOString() }).eq("id", attemptId);
    const res = await page.request.post(`/api/mock-exams/${attemptId}/mark`, { timeout: 310_000 });
    expect(res.status()).toBe(200);
    const { data } = await admin.from("mock_attempts").select("status, result").eq("id", attemptId).single();
    expect(data!.status).toBe("marked");
    const result = MockResultSchema.parse(data!.result);
    const wrong = result.parts.filter((p) => p.readable && key[p.key] === true && p.awarded < p.marks).map((p) => p.key);
    expect(wrong).toEqual([]);
    await admin.storage.from("attachments").remove(uploads.map((u) => u.path));
  });
});
