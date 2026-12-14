import "server-only";

import { NextResponse } from "next/server";

const TIMEOUT_MS = 5000;

/** Resolves true when the check finishes within the time limit without throwing. */
export async function passes(check: () => Promise<boolean>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      check(),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), TIMEOUT_MS);
      }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** `{ ok }` with 200 or 503, never cached and never with details. */
export function healthResponse(ok: boolean) {
  return NextResponse.json({ ok }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
