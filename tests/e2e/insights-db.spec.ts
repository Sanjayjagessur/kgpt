import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { adminClient, createTestUser, deleteTestStudent, signedInClient, type TestRole } from "./helpers/supabase";

// Database-level checks for the Ministry dashboard data. One browser project is enough.
test.skip(({ isMobile }) => isMobile || !adminClient(), "runs once, needs Supabase keys");
// Serial, with shared accounts: Supabase rate-limits sign-ins per IP.
test.describe.configure({ mode: "serial", timeout: 600_000 });

type User = { id: string; email: string; password: string; client: SupabaseClient };

const created: string[] = [];
test.afterAll(async () => {
  await Promise.all(created.map((id) => deleteTestStudent(id)));
});

async function user(tag: string, role: TestRole = "student"): Promise<User> {
  const u = (await createTestUser(`ins-${tag}`, role))!;
  created.push(u.id);
  return { ...u, client: await signedInClient(u.email, u.password) };
}

let sharedStudent: Promise<User> | null = null;
function student(): Promise<User> {
  sharedStudent ??= user("student");
  return sharedStudent;
}

async function schoolIds(): Promise<string[]> {
  const { data, error } = await adminClient()!.from("schools").select("id").order("name");
  expect(error).toBeNull();
  return (data ?? []).map((s) => s.id as string);
}

async function profileSchool(id: string) {
  const { data, error } = await adminClient()!
    .from("profiles")
    .select("school_id, school_status")
    .eq("id", id)
    .single();
  expect(error).toBeNull();
  return data as { school_id: string | null; school_status: string | null };
}

test("students cannot read ai_calls, lesson_views or usd_rates", async () => {
  const s = await student();
  for (const table of ["ai_calls", "lesson_views", "usd_rates"]) {
    const { data, error } = await s.client.from(table).select("*").limit(1);
    // RLS with no policies: the table exists, and a student gets no rows.
    expect(error).toBeNull();
    expect(data).toEqual([]);
  }
});

test("set_student_school stores a listed school", async () => {
  const s = await student();
  const [schoolId] = await schoolIds();
  const { error } = await s.client.rpc("set_student_school", { p_school_id: schoolId, p_status: "listed" });
  expect(error).toBeNull();
  expect(await profileSchool(s.id)).toEqual({ school_id: schoolId, school_status: "listed" });
});

test("set_student_school with no_school clears school_id", async () => {
  const s = await student();
  const [schoolId] = await schoolIds();
  const { error } = await s.client.rpc("set_student_school", { p_school_id: schoolId, p_status: "no_school" });
  expect(error).toBeNull();
  expect(await profileSchool(s.id)).toEqual({ school_id: null, school_status: "no_school" });
});

test("set_student_school rejects an unknown school id", async () => {
  const s = await student();
  const { error } = await s.client.rpc("set_student_school", {
    p_school_id: crypto.randomUUID(),
    p_status: "listed",
  });
  expect(error?.message).toContain("invalid_school");
});

test("teachers cannot call set_student_school", async () => {
  const t = await user("teacher", "teacher");
  const [schoolId] = await schoolIds();
  const { error } = await t.client.rpc("set_student_school", { p_school_id: schoolId, p_status: "listed" });
  expect(error).not.toBeNull();
});
