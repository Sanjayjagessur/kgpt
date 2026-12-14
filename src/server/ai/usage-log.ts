import "server-only";

import { after } from "next/server";
import { aiCallRow, insertSafely, runTracked, type AiCallEvent, type AiCallKind, type tokensFrom } from "@/server/ai/pricing";
import { createAdminClient } from "@/server/supabase-admin";

export type { AiCallEvent, AiCallKind, AiOutcome } from "@/server/ai/pricing";

/**
 * Saves one AI call (tokens, cost, timing, outcome) for the Ministry dashboard after the
 * response is sent, so the student never waits on it. Never throws.
 */
export function recordAiCall(e: AiCallEvent): void {
  const save = () => insertSafely(async () => createAdminClient().from("ai_calls").insert(aiCallRow(e)));
  try {
    after(save);
  } catch {
    // Outside a request (no after() scope): save in the background instead.
    void save();
  }
}

/** Runs one AI call and records it: "ok" with its tokens, or "failed" (then re-throws). */
export function trackAiCall<T extends { usage: Parameters<typeof tokensFrom>[0] }>(
  kind: AiCallKind,
  model: string,
  call: () => Promise<T>,
): Promise<T> {
  return runTracked(kind, model, call, recordAiCall);
}
