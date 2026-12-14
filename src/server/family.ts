import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import type { ParentReport } from "@/lib/parent-report";
import { createClient } from "@/lib/supabase/server";

/** One cookie per link, so a replaced link's cookie never opens the new one. */
export function familyCookieName(token: string): string {
  return `family_${createHash("sha256").update(token).digest("hex").slice(0, 12)}`;
}

export type FamilyState =
  | { state: "invalid" }
  | { state: "confirm"; firstName: string | null }
  | { state: "report"; report: ParentReport };

/** What the parent page shows for a link: nothing, the one-time confirmation, or the report. */
export async function getFamilyState(token: string): Promise<FamilyState> {
  const supabase = await createClient();
  const { data: link } = await supabase.rpc("parent_link_state", { p_token: token });
  const state = link as { valid: boolean; firstName: string | null } | null;
  if (!state?.valid) return { state: "invalid" };

  const consentId = (await cookies()).get(familyCookieName(token))?.value;
  if (consentId && /^[0-9a-f-]{36}$/i.test(consentId)) {
    const { data } = await supabase.rpc("parent_report_by_token", { p_token: token, p_consent_id: consentId });
    if (data) return { state: "report", report: data as unknown as ParentReport };
  }
  return { state: "confirm", firstName: state.firstName };
}
