import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { aiCallRow, insertSafely, tokensFrom, type AiCallEvent, type AiCallKind } from "@/server/ai/pricing";
import { createAdminClient } from "@/server/supabase-admin";

export type { AiCallEvent, AiCallKind, AiOutcome } from "@/server/ai/pricing";

/** Saves one AI call (tokens, cost, timing, outcome) for the Ministry dashboard. Never throws. */
export async function recordAiCall(e: AiCallEvent): Promise<void> {
  await insertSafely(async () => {
    // Untyped until the Supabase types are regenerated after the migration is pushed.
    const admin = createAdminClient() as unknown as SupabaseClient;
    return admin.from("ai_calls").insert(aiCallRow(e));
  });
}

/**
 * Runs one AI call and records it: "ok" with its tokens, or "failed" (then re-throws).
 * The call itself behaves exactly as before.
 */
export async function trackAiCall<T extends { usage: Parameters<typeof tokensFrom>[0] }>(
  kind: AiCallKind,
  model: string,
  call: () => Promise<T>,
): Promise<T> {
  const started = Date.now();
  try {
    const result = await call();
    await recordAiCall({
      kind,
      model,
      tokens: tokensFrom(result.usage),
      durationMs: Date.now() - started,
      outcome: "ok",
    });
    return result;
  } catch (err) {
    await recordAiCall({
      kind,
      model,
      tokens: tokensFrom(undefined),
      durationMs: Date.now() - started,
      outcome: "failed",
    });
    throw err;
  }
}
