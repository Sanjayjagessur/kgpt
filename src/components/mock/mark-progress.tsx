"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { PlanRequired } from "@/components/billing/plan-required";
import { Button } from "@/components/ui/button";

const POLL_MS = 5_000;

type Problem = "failed" | "unsafe" | "support" | "rate_limited" | "plan_required" | null;

/**
 * Asks the server to mark a handed-in script (safe to repeat), then refreshes
 * the page every 5 s until the result is there.
 */
export function MarkProgress({ attemptId }: { attemptId: string }) {
  const t = useTranslations("mock");
  const router = useRouter();
  const [problem, setProblem] = useState<Problem>(null);
  const started = useRef(false);

  const mark = useCallback(async () => {
    setProblem(null);
    try {
      const res = await fetch(`/api/mock-exams/${attemptId}/mark`, { method: "POST" });
      if (res.ok) return router.refresh();
      if (res.status === 402) return setProblem("plan_required");
      if (res.status === 429) return setProblem("rate_limited");
      if (res.status === 422) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        return setProblem(body.error === "support" ? "support" : "unsafe");
      }
      setProblem("failed");
    } catch {
      setProblem("failed");
    }
  }, [attemptId, router]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void mark();
  }, [mark]);

  useEffect(() => {
    if (problem) return;
    const id = window.setInterval(() => router.refresh(), POLL_MS);
    return () => window.clearInterval(id);
  }, [problem, router]);

  if (!problem) return null;
  if (problem === "plan_required") return <PlanRequired />;
  const text =
    problem === "unsafe"
      ? t("markUnsafe")
      : problem === "support"
        ? t("markSupport")
        : problem === "rate_limited"
          ? t("markRateLimited")
          : t("markFailed");
  return (
    <div className="mt-5">
      <p role="alert" className="text-destructive text-sm font-semibold">
        {text}
      </p>
      {(problem === "failed" || problem === "rate_limited") && (
        <Button variant="outline" className="mt-3" onClick={() => void mark()}>
          {t("markRetry")}
        </Button>
      )}
    </div>
  );
}
