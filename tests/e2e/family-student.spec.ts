import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers/flows";
import { adminClient, createTestStudent, deleteTestStudent } from "./helpers/supabase";

// The student's side of parent reports: share from Progress, manage in Settings.
test.skip(() => !adminClient(), "needs Supabase keys");
test.describe.configure({ mode: "serial", timeout: 180_000 });

let student: { id: string; email: string; password: string } | null = null;

test.beforeAll(async () => {
  student = (await createTestStudent("family-student"))!;
  await adminClient()!
    .from("profiles")
    .update({ display_name: "Aisha", grade: 10, onboarded_at: new Date().toISOString() })
    .eq("id", student.id);
  await adminClient()!.from("student_subjects").insert({ user_id: student.id, subject_id: "mathematics" });
});

test.afterAll(async () => {
  if (student) await deleteTestStudent(student.id);
});

async function noViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.map((v) => `${v.id} (${v.nodes[0]?.target})`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
}

async function signedIn(page: Page) {
  await signIn(page, student!);
  await expect(page).not.toHaveURL(/sign-in/, { timeout: 20_000 });
}

function familyPath(waHref: string) {
  const text = decodeURIComponent(waHref.slice("https://wa.me/?text=".length));
  const m = text.match(/\/family\/[A-Za-z0-9_-]{43}/);
  expect(m, text).not.toBeNull();
  return m![0];
}

test("Progress page shows the parent card with a WhatsApp link holding the family URL", async ({ page }) => {
  await signedIn(page);
  await page.goto("/progress");
  await expect(page.getByRole("heading", { name: "My parent's view" })).toBeVisible();
  const wa = page.getByRole("link", { name: "Send to my parent on WhatsApp" });
  const href = (await wa.getAttribute("href"))!;
  expect(href.startsWith("https://wa.me/?text=")).toBe(true);
  familyPath(href);
  await noViolations(page);
});

test("a student opening their own link cannot confirm as their parent", async ({ page }) => {
  await signedIn(page);
  await page.goto("/settings");
  const path = familyPath((await page.getByRole("link", { name: "Send to my parent on WhatsApp" }).getAttribute("href"))!);
  await page.goto(path);
  await page.getByLabel("Your name").fill("Me");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Show progress" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This is your own link" })).toBeVisible();
});

test("Settings lists a confirmed parent by name", async ({ page }) => {
  await signedIn(page);
  await page.goto("/settings");
  const path = familyPath((await page.getByRole("link", { name: "Send to my parent on WhatsApp" }).getAttribute("href"))!);
  await expect(page.getByText("No parent has connected yet")).toBeVisible();
  const parent = await page.context().browser()!.newContext();
  const p = await parent.newPage();
  await p.goto(path);
  await p.getByLabel("Your name").fill("Mrs Ramdin");
  await p.getByRole("checkbox").check();
  await p.getByRole("button", { name: "Show progress" }).click();
  await expect(p.getByRole("heading", { name: "This week" })).toBeVisible();
  await parent.close();
  await page.reload();
  await expect(page.getByText("Mrs Ramdin")).toBeVisible();
  await noViolations(page);
});

test("Settings shows the link, and replacing it changes the token and kills the old one", async ({ page }) => {
  await signedIn(page);
  await page.goto("/settings");
  const wa = page.getByRole("link", { name: "Send to my parent on WhatsApp" });
  const before = familyPath((await wa.getAttribute("href"))!);
  await page.getByRole("button", { name: "Replace link" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Replace link" }).click();
  await expect.poll(async () => familyPath((await wa.getAttribute("href"))!)).not.toBe(before);
  await expect(page.getByText("No parent has connected yet")).toBeVisible();
  const old = await page.context().browser()!.newContext();
  const p = await old.newPage();
  await p.goto(before);
  await expect(p.getByRole("heading", { name: "This link doesn't work any more" })).toBeVisible();
  await old.close();
});

test("privacy page has a section about parents", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Your parents" })).toBeVisible();
});
