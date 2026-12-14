"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { familyCookieName } from "@/server/family";

export type ConfirmState = { error: "name" | "confirm" | "link" | "own" | "save" | null };

const ConfirmSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  parentName: z.string().trim().min(1).max(80),
});

/** The parent confirms once, with their name; the consent id is kept in a cookie for this link only. */
export async function confirmParent(_prev: ConfirmState, formData: FormData): Promise<ConfirmState> {
  const token = String(formData.get("token") ?? "");
  if (formData.get("confirm") !== "on") return { error: "confirm" };
  const parsed = ConfirmSchema.safeParse({ token, parentName: formData.get("parentName") ?? "" });
  if (!parsed.success) {
    return { error: parsed.error.issues.some((i) => i.path[0] === "token") ? "link" : "name" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("confirm_parent", {
    p_token: parsed.data.token,
    p_parent_name: parsed.data.parentName,
  });
  if (error || !data) {
    if (error?.message.includes("invalid_link")) return { error: "link" };
    if (error?.message.includes("invalid_name")) return { error: "name" };
    if (error?.message.includes("not_allowed")) return { error: "own" };
    console.error("parent confirmation failed", error?.message);
    return { error: "save" };
  }

  (await cookies()).set(familyCookieName(parsed.data.token), data, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: `/family/${parsed.data.token}`,
    maxAge: 60 * 60 * 24 * 400,
  });
  redirect(`/family/${parsed.data.token}`);
}

/** The student replaces their parent link; the old one stops working at once. */
export async function replaceParentLink(): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("replace_parent_link");
  if (error) {
    console.error("parent link replace failed", error.message);
    return { ok: false };
  }
  revalidatePath("/settings");
  revalidatePath("/progress");
  return { ok: true };
}
