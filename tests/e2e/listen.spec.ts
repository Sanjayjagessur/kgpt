import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { onboard, signIn } from "./helpers/flows";
import { adminClient, createTestStudent, deleteTestStudent, passStartingCheck } from "./helpers/supabase";

// Grade 10 Mathematics, Unit 1, Lesson 1 (English content cached; no AI calls).
const UNIT = "7899c924-4998-5184-bbda-1a63f3c18c3b";
const LESSON_URL = `/learn/mathematics/${UNIT}/be0da5e5-db62-57bc-b7a5-dc927f299571`;

type FakeSpeech = { spoken: string[]; cancels: number; end: () => void; fail: () => void };
declare global {
  interface Window {
    fakeSpeech: FakeSpeech;
  }
}

/** Replaces the browser's voices with a fake one that speaks until told to stop. */
async function fakeVoices(page: Page, langs: string[]) {
  await page.addInitScript((voiceLangs) => {
    type Utterance = { text: string; onend?: () => void; onerror?: (e: { error: string }) => void };
    let current: Utterance | null = null;
    const state: FakeSpeech = {
      spoken: [],
      cancels: 0,
      end: () => current?.onend?.(),
      fail: () => current?.onerror?.({ error: "synthesis-failed" }),
    };
    window.fakeSpeech = state;
    class Utt {
      text: string;
      constructor(text: string) {
        this.text = text;
      }
    }
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: Utt });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => voiceLangs.map((lang) => ({ lang, name: lang, localService: true })),
        addEventListener: () => {},
        removeEventListener: () => {},
        speak: (u: Utterance) => {
          current = u;
          state.spoken.push(u.text);
        },
        cancel: () => {
          state.cancels++;
          const old = current;
          current = null;
          old?.onerror?.({ error: "interrupted" }); // what real browsers do
        },
      },
    });
  }, langs);
}

const spoken = (page: Page) => page.evaluate(() => window.fakeSpeech.spoken);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test.skip(!adminClient(), "Supabase keys are not configured");

let student: { id: string; email: string; password: string } | null = null;

test.beforeEach(async ({ page }, testInfo) => {
  student = await createTestStudent(`listen-${testInfo.project.name}`);
  await signIn(page, student!);
  await onboard(page);
  await passStartingCheck(student!.id, UNIT);
});

test.afterEach(async () => {
  if (student) await deleteTestStudent(student.id);
});

test("listen, pause, resume and stop a lesson", async ({ page }) => {
  await fakeVoices(page, ["en-GB"]);
  await page.goto(LESSON_URL);

  await button(page, "Listen").click();
  await expect(button(page, "Pause")).toBeFocused();
  expect(await spoken(page)).toHaveLength(1);

  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  await page.evaluate(() => window.fakeSpeech.end());
  const two = await spoken(page);
  expect(two).toHaveLength(2);

  // Resuming repeats the piece that was cut off.
  await button(page, "Pause").click();
  await button(page, "Resume").click();
  expect((await spoken(page))[2]).toBe(two[1]);

  // Stopping goes back to the start.
  await button(page, "Stop").click();
  await expect(button(page, "Stop")).toHaveCount(0);
  await expect(button(page, "Listen")).toBeFocused();
  await button(page, "Listen").click();
  expect((await spoken(page))[3]).toBe(two[0]);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("reading stops when the student leaves the lesson", async ({ page }) => {
  await fakeVoices(page, ["en-GB"]);
  await page.goto(LESSON_URL);
  await button(page, "Listen").click();
  const before = await page.evaluate(() => window.fakeSpeech.cancels);
  await page.getByRole("link", { name: "Mathematics" }).first().click();
  await expect(page).toHaveURL(/\/learn\/mathematics$/);
  expect(await page.evaluate(() => window.fakeSpeech.cancels)).toBeGreaterThan(before);
});

test("a voice that fails says so and resets", async ({ page }) => {
  await fakeVoices(page, ["en-GB"]);
  await page.goto(LESSON_URL);
  await button(page, "Listen").click();
  await page.evaluate(() => window.fakeSpeech.fail());
  await expect(page.getByText("The voice stopped working")).toBeVisible();
  await expect(button(page, "Listen")).toBeVisible();
});

test("the button is hidden when the device has no voice for the lesson's language", async ({ page }) => {
  await fakeVoices(page, ["fr-FR"]);
  await page.goto(LESSON_URL);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sets and Venn diagrams");
  await expect(page.getByRole("button", { name: "Bookmark" })).toBeEnabled();
  await expect(button(page, "Listen")).toHaveCount(0);
});

/** Seeds a chat with these tutor replies directly in the database (no AI call). */
async function seedReplies(replies: string[]) {
  const admin = adminClient()!;
  const { data: chat } = await admin
    .from("chats")
    .insert({ user_id: student!.id, title: "Voices", subject_id: "mathematics" })
    .select("id")
    .single();
  for (const content of replies) {
    await admin.from("chat_messages").insert([
      { chat_id: chat!.id, user_id: student!.id, role: "user", content: "Help me" },
      { chat_id: chat!.id, user_id: student!.id, role: "assistant", content },
    ]);
  }
  return `/chat/${chat!.id}`;
}

test("tutor replies: one voice at a time, none for Kreol", async ({ page }) => {
  await fakeVoices(page, ["en-GB", "fr-FR"]);
  await page.goto(
    await seedReplies([
      "The first answer is $x^2$.",
      "Pou rezoud sa, ou bizin ajout bann nimero-la.",
      "The second answer is here for you.",
    ]),
  );
  const listen = button(page, "Listen");
  await expect(listen).toHaveCount(2); // not on the Kreol reply

  await listen.first().click();
  expect(await spoken(page)).toEqual(["The first answer is x squared."]);

  // The second reply takes over; the first goes back to Listen without an error.
  await listen.click();
  expect((await spoken(page))[1]).toBe("The second answer is here for you.");
  await expect(button(page, "Pause")).toHaveCount(1);
  await expect(listen).toHaveCount(1);
  await expect(page.getByText("The voice stopped working")).toHaveCount(0);

  await page.evaluate(() => window.fakeSpeech.end());
  await expect(listen).toHaveCount(2);
});
