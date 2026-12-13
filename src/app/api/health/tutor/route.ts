import { anthropic } from "@/server/ai/client";
import { healthResponse, passes } from "@/server/health";

export const dynamic = "force-dynamic";

/**
 * For the up-time checker: can we reach the AI service with our key?
 * Lists one model, which costs no tokens. Running out of credit shows up as
 * failed tutor replies on the Ministry dashboard, not here.
 */
export async function GET() {
  const ok = await passes(async () => {
    await anthropic().models.list({ limit: 1 });
    return true;
  });
  return healthResponse(ok);
}
