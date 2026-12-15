import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { parseInsights } from "@/lib/insights";
import type { ParentReport } from "@/lib/parent-report";
import { createClient } from "@/lib/supabase/server";
import { familyUrl } from "@/lib/whatsapp";
import { getOrigin } from "@/server/origin";

/** One cookie per link, so a replaced link's cookie never opens the new one. */
export function familyCookieName(token: string): string {
  return `family_${createHash("sha256").update(token).digest("hex").slice(0, 12)}`;
}

export type FamilyState =
  { state: "invalid" } | { state: "confirm"; firstName: string | null } | { state: "report"; report: ParentReport };

/** What the parent page shows for a link: nothing, the one-time confirmation, or the report. */
export async function getFamilyState(token: string): Promise<FamilyState> {
  const supabase = await createClient();
  const { data: link } = await supabase.rpc("parent_link_state", { p_token: token });
  const state = link as { valid: boolean; firstName: string | null } | null;
  if (!state?.valid) return { state: "invalid" };

  const consentId = (await cookies()).get(familyCookieName(token))?.value;
  if (consentId && /^[0-9a-f-]{36}$/i.test(consentId)) {
    const { data } = await supabase.rpc("parent_report_by_token", { p_token: token, p_consent_id: consentId });
    if (data) {
      const report = data as unknown as ParentReport;
      // Without usable insights the rest of the report still shows.
      const insights = parseInsights(data) ?? { standing: [], focus: [], strengths: [] };
      return {
        state: "report",
        report: {
          ...report,
          ...insights,
          weekSecondsPrev: report.weekSecondsPrev ?? 0,
          nextExamOn: report.nextExamOn ?? null,
        },
      };
    }
  }
  return { state: "confirm", firstName: state.firstName };
}

export type MyParentLink = {
  url: string;
  createdAt: string;
  consents: { parentName: string; consentedAt: string }[];
};

/** The signed-in student's parent link (created on first use), or null if unavailable. */
export async function getMyParentLink(): Promise<MyParentLink | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_parent_link");
  if (error || !data) return null;
  const link = data as unknown as { token: string; createdAt: string; consents: MyParentLink["consents"] };
  return { url: familyUrl(await getOrigin(), link.token), createdAt: link.createdAt, consents: link.consents };
}
