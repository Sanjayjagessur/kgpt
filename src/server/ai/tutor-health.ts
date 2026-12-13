/** Fewer tutor replies than this in the window: not enough to judge, so count as healthy. */
const MIN_REPLIES = 3;

/**
 * True unless most recent tutor replies failed. Catches what a key check can't, such as
 * running out of AI credit. Safety blocks, usage-limit refusals and cancellations don't count.
 */
export function recentTutorHealthy(outcomes: string[]): boolean {
  const ok = outcomes.filter((o) => o === "ok").length;
  const failed = outcomes.filter((o) => o === "failed").length;
  if (ok + failed < MIN_REPLIES) return true;
  return failed / (ok + failed) <= 0.5;
}
