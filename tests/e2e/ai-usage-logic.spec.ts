import { expect, test } from "@playwright/test";
import { aiCallRow, costUsd, insertSafely, tokensFrom } from "../../src/server/ai/pricing";

// Pure logic: no browser or server needed, so run it once.
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "pure logic runs in one project");
});

test("costUsd prices a sonnet call", () => {
  expect(costUsd("claude-sonnet-5", { input: 1_000_000, output: 100_000, cacheRead: 0, cacheWrite: 0 })).toBeCloseTo(3, 6);
});

test("costUsd counts cache reads and writes", () => {
  expect(
    costUsd("claude-haiku-4-5", { input: 0, output: 0, cacheRead: 1_000_000, cacheWrite: 1_000_000 }),
  ).toBeCloseTo(1.35, 6);
});

test("costUsd of an unknown model is 0", () => {
  expect(costUsd("some-other-model", { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 })).toBe(0);
});

test("tokensFrom handles missing cache fields", () => {
  expect(tokensFrom({ input_tokens: 5, output_tokens: 7 })).toEqual({ input: 5, cacheRead: 0, cacheWrite: 0, output: 7 });
  expect(tokensFrom({ input_tokens: 5, output_tokens: 7, cache_read_input_tokens: null })).toEqual({
    input: 5,
    cacheRead: 0,
    cacheWrite: 0,
    output: 7,
  });
  expect(tokensFrom(undefined)).toEqual({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
});

test("aiCallRow maps an event to a table row with its cost", () => {
  expect(
    aiCallRow({
      kind: "tutor",
      model: "claude-sonnet-5",
      tokens: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 },
      firstTextMs: 1200,
      durationMs: 4000,
      outcome: "ok",
    }),
  ).toEqual({
    kind: "tutor",
    model: "claude-sonnet-5",
    input_tokens: 1_000_000,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    output_tokens: 0,
    cost_usd: 2,
    first_text_ms: 1200,
    duration_ms: 4000,
    outcome: "ok",
  });
});

test("insertSafely never throws, whatever the insert does", async () => {
  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => errors.push(args);
  try {
    await expect(insertSafely(async () => { throw new Error("network down"); })).resolves.toBeUndefined();
    await expect(insertSafely(async () => ({ error: { message: "permission denied" } }))).resolves.toBeUndefined();
    await expect(insertSafely(async () => ({ error: null }))).resolves.toBeUndefined();
  } finally {
    console.error = original;
  }
  expect(errors).toHaveLength(2);
});
