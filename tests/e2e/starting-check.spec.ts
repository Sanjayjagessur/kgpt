import { expect, test } from "@playwright/test";
import { CheckBankSchema, validateCheckBank } from "../../src/lib/starting-check";
import { onboard, signIn } from "./helpers/flows";
import { adminClient, createTestStudent, deleteTestStudent } from "./helpers/supabase";

// Grade 10 Mathematics, Unit 1. The first run generates its English check (one
// real AI call); later runs read the cached row.
const UNIT = "7899c924-4998-5184-bbda-1a63f3c18c3b";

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
