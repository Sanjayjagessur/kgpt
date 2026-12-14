import { expect, test } from "@playwright/test";
import { recentTutorHealthy } from "../../src/server/ai/tutor-health";
import { aiCallRow, costUsd, insertSafely, runTracked, tokensFrom, tutorTimer, type AiCallEvent } from "../../src/server/ai/pricing";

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

// The record is handed off, never awaited: a slow or stuck database must not hold up the student.
const NEVER = () => new Promise<void>(() => {});
const settle = <T>(p: Promise<T>) =>
  Promise.race([p, new Promise<"stuck">((r) => setTimeout(() => r("stuck"), 500))]);

test("runTracked returns the reply without waiting for the record to be saved", async () => {
  const seen: AiCallEvent[] = [];
  const result = await settle(
    runTracked("lesson", "claude-haiku-4-5", async () => ({ usage: { input_tokens: 3, output_tokens: 4 } }), (e) => {
      seen.push(e);
      return NEVER();
    }),
  );
  expect(result).not.toBe("stuck");
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({ kind: "lesson", outcome: "ok", tokens: { input: 3, output: 4 } });
});

test("runTracked re-throws a failed call without waiting for the record", async () => {
  const seen: AiCallEvent[] = [];
  const outcome = await settle(
    runTracked("revision", "claude-sonnet-5", async () => {
      throw new Error("overloaded");
    }, (e) => {
      seen.push(e);
      return NEVER();
    }).then(
      () => "resolved",
      (err: Error) => err.message,
    ),
  );
  expect(outcome).toBe("overloaded");
  expect(seen[0]).toMatchObject({ kind: "revision", outcome: "failed" });
});

test("tutorTimer measures from the student's request to the first words they see", () => {
  let now = 1_000;
  const timer = tutorTimer(() => now);
  now = 1_900; // moderation, history, retrieval...
  expect(timer.firstTextMs()).toBeNull();
  now = 2_500;
  timer.shown(); // first chunk released by the output guard
  now = 3_000;
  timer.shown(); // later chunks don't move it
  now = 6_000;
  expect(timer.firstTextMs()).toBe(1_500);
  expect(timer.durationMs()).toBe(5_000);
});

test("recentTutorHealthy fails when most recent tutor replies failed (e.g. credit ran out)", () => {
  expect(recentTutorHealthy([])).toBe(true); // quiet night: nothing to judge
  expect(recentTutorHealthy(["failed", "failed"])).toBe(true); // too few to judge
  expect(recentTutorHealthy(["failed", "failed", "failed"])).toBe(false);
  expect(recentTutorHealthy(["ok", "failed", "failed", "ok"])).toBe(true); // half is not most
  expect(recentTutorHealthy(["ok", "failed", "failed", "failed"])).toBe(false);
  // Safety blocks, refusals and cancellations are not failures.
  expect(recentTutorHealthy(["blocked", "refused", "cancelled", "ok"])).toBe(true);
});
