// No "server-only" import: pure functions, loaded by the logic tests too.

/** Anthropic list prices in US dollars per million tokens (cache write = 5-minute cache). */
export const PRICES_USD_PER_MTOK: Record<
  string,
  { input: number; output: number; cacheRead: number; cacheWrite: number }
> = {
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
};

export type TokenCounts = { input: number; cacheRead: number; cacheWrite: number; output: number };

/** Cost of one call in US dollars. An unknown model costs 0 (and warns, so the table gets updated). */
export function costUsd(model: string, t: TokenCounts): number {
  const p = PRICES_USD_PER_MTOK[model];
  if (!p) {
    console.warn("ai_price_unknown", model);
    return 0;
  }
  return (
    (t.input * p.input + t.output * p.output + t.cacheRead * p.cacheRead + t.cacheWrite * p.cacheWrite) / 1_000_000
  );
}

/** Token counts from an API usage object; missing or null fields count as 0. */
export function tokensFrom(
  usage:
    | {
        input_tokens: number;
        output_tokens: number;
        cache_read_input_tokens?: number | null;
        cache_creation_input_tokens?: number | null;
      }
    | undefined,
): TokenCounts {
  return {
    input: usage?.input_tokens ?? 0,
    cacheRead: usage?.cache_read_input_tokens ?? 0,
    cacheWrite: usage?.cache_creation_input_tokens ?? 0,
    output: usage?.output_tokens ?? 0,
  };
}

export type AiCallKind =
  "tutor" | "title" | "lesson" | "revision" | "starting_check" | "moderation" | "mock_paper" | "mock_marking";
/** ok; failed = our error or the AI service's; blocked = safety filter; refused = usage limit; cancelled = student stopped. */
export type AiOutcome = "ok" | "failed" | "blocked" | "refused" | "cancelled";

export type AiCallEvent = {
  kind: AiCallKind;
  model: string;
  tokens: TokenCounts;
  firstTextMs?: number | null;
  durationMs: number;
  outcome: AiOutcome;
};

/** The ai_calls row for one call. No user id and no content, by design. */
export function aiCallRow(e: AiCallEvent) {
  return {
    kind: e.kind,
    model: e.model,
    input_tokens: e.tokens.input,
    cache_read_tokens: e.tokens.cacheRead,
    cache_write_tokens: e.tokens.cacheWrite,
    output_tokens: e.tokens.output,
    cost_usd: costUsd(e.model, e.tokens),
    first_text_ms: e.firstTextMs == null ? null : Math.max(0, Math.round(e.firstTextMs)),
    duration_ms: Math.max(0, Math.round(e.durationMs)),
    outcome: e.outcome,
  };
}

/** Runs an insert and swallows any failure: logging must never break a student's request. */
export async function insertSafely(insert: () => PromiseLike<{ error: { message: string } | null }>): Promise<void> {
  try {
    const { error } = await insert();
    if (error) console.error("ai_call_log_failed", error.message);
  } catch (err) {
    console.error("ai_call_log_failed", (err as Error).message);
  }
}

/**
 * Runs one AI call and hands its record to `record` without waiting for it:
 * "ok" with its tokens, or "failed" (then re-throws). The call behaves exactly as before.
 */
export async function runTracked<T extends { usage: Parameters<typeof tokensFrom>[0] }>(
  kind: AiCallKind,
  model: string,
  call: () => Promise<T>,
  record: (e: AiCallEvent) => unknown,
): Promise<T> {
  const started = Date.now();
  try {
    const result = await call();
    record({ kind, model, tokens: tokensFrom(result.usage), durationMs: Date.now() - started, outcome: "ok" });
    return result;
  } catch (err) {
    record({ kind, model, tokens: tokensFrom(undefined), durationMs: Date.now() - started, outcome: "failed" });
    throw err;
  }
}

/** Times a tutor reply from the student's request to the first words released to them. */
export function tutorTimer(now: () => number = Date.now) {
  const started = now();
  let firstShown: number | null = null;
  return {
    shown() {
      firstShown ??= now();
    },
    firstTextMs: () => (firstShown === null ? null : firstShown - started),
    durationMs: () => now() - started,
  };
}
