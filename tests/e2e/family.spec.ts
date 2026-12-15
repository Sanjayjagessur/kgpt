import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { adminClient, createTestStudent, deleteTestStudent, signedInClient } from "./helpers/supabase";

// The parent's progress page, opened from the student's private link.
test.skip(() => !adminClient(), "needs Supabase keys");
// One student per browser project, used in order; the link is replaced in the last test.
test.describe.configure({ mode: "serial", timeout: 180_000 });

const MARKER = `private-chat-${crypto.randomUUID()}`;
let student: { id: string; email: string; password: string } | null = null;
let token = "";

test.beforeAll(async () => {
  student = (await createTestStudent("family"))!;
  await adminClient()!.from("profiles").update({ display_name: "Aisha Test", grade: 9 }).eq("id", student.id);
  const { data: chat } = await adminClient()!.from("chats").insert({ user_id: student.id }).select("id").single();
  await adminClient()!
    .from("chat_messages")
    .insert({ chat_id: chat!.id, user_id: student.id, role: "user", content: MARKER });
  const client = await signedInClient(student.email, student.password);
  const { data, error } = await client.rpc("my_parent_link");
  if (error) throw error;
  token = (data as { token: string }).token;
});

test.afterAll(async () => {
  if (student) await deleteTestStudent(student.id);
});

async function noViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations, results.violations.map((v) => v.id).join(", ")).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
}

test("an unknown link says it doesn't work", async ({ page }) => {
  const res = await page.goto(`/family/${"z".repeat(43)}`);
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "This link doesn't work any more" })).toBeVisible();
});

test("parent page is not indexed and sends no referrer", async ({ page }) => {
  const res = await page.goto(`/family/${token}`);
  const headers = res!.headers();
  expect(headers["referrer-policy"]).toBe("no-referrer");
  // Production sends "private, no-cache, no-store"; the dev server always sends its own "no-cache".
  expect(headers["cache-control"]).toMatch(/no-store|no-cache/);
  expect(headers["cache-control"]).not.toMatch(/public|s-maxage/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});

test("first visit asks the parent to confirm, then shows the report", async ({ page }) => {
  await page.goto(`/family/${token}`);
  const check = page.getByRole("checkbox", { name: "I am Aisha's parent or guardian" });
  await expect(check).toBeVisible();
  await noViolations(page);
  await check.check();
  await page.getByRole("button", { name: "Show progress" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Type your name" })).toBeVisible();
  await page.getByLabel("Your name").fill("Mrs Test");
  await page.getByRole("button", { name: "Show progress" }).click();
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();
});

test("a second visit goes straight to the report, with nothing private", async ({ page, context }) => {
  // Confirm in this browser first (each test has a fresh browser context).
  await page.goto(`/family/${token}`);
  await page.getByLabel("Your name").fill("Mrs Test");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Show progress" }).click();
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();

  const again = await context.newPage();
  await again.goto(`/family/${token}`);
  await expect(again.getByRole("heading", { name: "This week" })).toBeVisible();
  await expect(again.getByRole("heading", { name: "Chats stay private" })).toBeVisible();
  // A new student: empty sections say so, rather than looking broken.
  await expect(again.getByRole("heading", { name: "Where your child is" })).toBeVisible();
  await expect(again.getByText("Nothing stands out yet", { exact: false })).toBeVisible();
  await expect(again.getByText(MARKER)).toHaveCount(0);
  await noViolations(again);
});

test("the language links switch to French", async ({ page }) => {
  await page.goto(`/family/${token}`);
  await page.getByRole("button", { name: "Français" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
});

test("a replaced link stops working, even with the old cookie", async ({ page }) => {
  await page.goto(`/family/${token}`);
  await page.getByLabel("Your name").fill("Mrs Test");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Show progress" }).click();
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();

  const client = await signedInClient(student!.email, student!.password);
  expect((await client.rpc("replace_parent_link")).error).toBeNull();
  await page.goto(`/family/${token}`);
  await expect(page.getByRole("heading", { name: "This link doesn't work any more" })).toBeVisible();
});
