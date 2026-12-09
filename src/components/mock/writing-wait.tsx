"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const POLL_MS = 5_000;

/** Re-renders the server page every 5 s while the paper is being written or marked. */
export function WritingWait() {
  const router = useRouter();
  useEffect(() => {
    const id = window.setInterval(() => router.refresh(), POLL_MS);
    return () => window.clearInterval(id);
  }, [router]);
  return null;
}
