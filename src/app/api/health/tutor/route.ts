import { anthropic } from "@/server/ai/client";
import { recentTutorHealthy } from "@/server/ai/tutor-health";
import { healthResponse, passes } from "@/server/health";
import { createAdminClient } from "@/server/supabase-admin";

export const dynamic = "force-dynamic";

const WINDOW_MS = 15 * 60 * 1000;

/**
 * For the up-time checker: is the tutor working? Fails when our key can't reach the AI
 * service, or when most tutor replies in the last 15 minutes failed (for example when
 * the AI credit has run out). Costs no tokens.
 */
export async function GET() {
  const ok = await passes(async () => {
    const [, recent] = await Promise.all([
      anthropic().models.list({ limit: 1 }),
      createAdminClient()
        .from("ai_calls")
        .select("outcome")
        .eq("kind", "tutor")
        .gte("created_at", new Date(Date.now() - WINDOW_MS).toISOString()),
    ]);
    if (recent.error) return false;
    return recentTutorHealthy(recent.data.map((r) => r.outcome));
  });
  return healthResponse(ok);
}
