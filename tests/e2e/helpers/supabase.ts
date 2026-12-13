import { createClient } from "@supabase/supabase-js";
import { loadEnvConfig } from "@next/env";
import type { CheckResult } from "../../../src/lib/starting-check";

loadEnvConfig(process.cwd());

/** Service-role client for creating and removing throwaway test students. */
export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function createTestStudent(tag: string) {
  const admin = adminClient();
  if (!admin) return null;
  const email = `e2e-${tag}-${Date.now()}@example.com`;
  const password = `pw-${crypto.randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("createUser failed");
  return { id: data.user.id, email, password };
}

export async function deleteTestStudent(id: string) {
  await adminClient()?.auth.admin.deleteUser(id);
}

/** Marks a unit's starting check as done for a student, so the unit opens without the check. */
export async function passStartingCheck(
  studentId: string,
  unitId: string,
  result: CheckResult = { lessons: [], prerequisites: [] },
): Promise<void> {
  const { error } = await adminClient()!
    .from("check_attempts")
    .insert({
      user_id: studentId,
      unit_id: unitId,
      locale: "en",
      questions: [],
      answers: [],
      result,
      completed_at: new Date().toISOString(),
    });
  if (error) throw error;
}

export type TestRole = "student" | "teacher" | "ministry_admin";

/** Throwaway user with the given role (set with the service role; roles are never browser-writable). */
export async function createTestUser(tag: string, role: TestRole = "student") {
  const user = await createTestStudent(tag);
  if (!user) return null;
  if (role !== "student") {
    const { error } = await adminClient()!
      .from("profiles")
      .update({ role })
      .eq("id", user.id);
    if (error) {
      await deleteTestStudent(user.id);
      throw error;
    }
  }
  return user;
}

/** Anon-key client signed in as the given user, so RLS and role checks apply. */
export async function signedInClient(email: string, password: string) {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // Supabase limits sign-ins per IP; wait and retry rather than fail the test.
  for (let attempt = 0; ; attempt++) {
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (!error) return client;
    if (error.status !== 429 || attempt >= 10) throw error;
    await new Promise((r) => setTimeout(r, 30_000));
  }
}
