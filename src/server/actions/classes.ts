"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isValidJoinCode, normalizeJoinCode } from "@/lib/join-code";
import { createClient } from "@/lib/supabase/server";
import { getStudent } from "@/server/session";

export type JoinState =
  | { status: "idle" }
  | { status: "joined"; className: string }
  | { status: "error"; error: "format" | "notFound" | "archived" | "generic"; code?: string };

/** Joins the class with the typed code. Unknown codes and ended classes get their own messages. */
export async function joinClass(_prev: JoinState, formData: FormData): Promise<JoinState> {
  const typed = String(formData.get("code") ?? "");
  const code = normalizeJoinCode(typed);
  if (!isValidJoinCode(code)) return { status: "error", error: "format", code: typed };
  if (!(await getStudent())) return { status: "error", error: "generic", code: typed };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_class", { p_code: code });
  if (error) {
    return { status: "error", error: error.message.includes("class_archived") ? "archived" : "generic", code: typed };
  }
  const row = data?.[0];
  if (!row) return { status: "error", error: "notFound", code: typed };
  revalidatePath("/classes");
  return { status: "joined", className: row.class_name };
}

/** Leaves one of the student's own classes (the database limits it to their own membership). */
export async function leaveClass(formData: FormData): Promise<void> {
  const parsed = z.uuid().safeParse(formData.get("classId"));
  if (!parsed.success || !(await getStudent())) return;
  const supabase = await createClient();
  await supabase.rpc("leave_class", { p_class_id: parsed.data });
  revalidatePath("/classes");
}
