"use client";

import { FileText, Monitor, PencilRuler } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { PlanRequired } from "@/components/billing/plan-required";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import type { MockMode } from "@/lib/mock-exam";
import { cn } from "@/lib/utils";
import { abandonAttempt } from "@/server/actions/mock-exam";

type Problem = "daily_limit" | "rate_limited" | "plan_required" | "failed" | null;

/** Mode choice and the start button, or the open mock when there is one. */
export function StartMock({ basePath, openAttemptId }: { basePath: string; openAttemptId: string | null }) {
  const t = useTranslations("mock");
  const router = useRouter();
  const name = useId();
  const [mode, setMode] = useState<MockMode>("screen");
  const [problem, setProblem] = useState<Problem>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  function start() {
    setProblem(null);
    startTransition(async () => {
      try {
        const res = await fetch("/api/mock-exams", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ mode }),
        });
        const body = (await res.json().catch(() => ({}))) as { attemptId?: string; error?: string };
        if ((res.status === 202 || res.status === 409) && body.attemptId) {
          return router.push(`${basePath}/${body.attemptId}`);
        }
        if (res.status === 402) return setProblem("plan_required");
        if (res.status === 429) return setProblem(body.error === "daily_limit" ? "daily_limit" : "rate_limited");
        setProblem("failed");
      } catch {
        setProblem("failed");
      }
    });
  }

  function abandon() {
    if (!openAttemptId) return;
    startTransition(async () => {
      await abandonAttempt(openAttemptId);
      setConfirming(false);
      router.refresh();
    });
  }

  if (openAttemptId) {
    return (
      <section aria-labelledby={`${name}-open`} className="bg-card rounded-xl p-5 shadow-sm sm:p-6">
        <h2 id={`${name}-open`} className="text-xl font-bold">
          {t("openTitle")}
        </h2>
        <p className="text-muted-foreground mt-1 text-sm">{t("openBody")}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <ButtonLink href={`${basePath}/${openAttemptId}`}>{t("continue")}</ButtonLink>
          {confirming ? (
            <Button variant="destructive" disabled={pending} onClick={abandon}>
              {t("abandon")}
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setConfirming(true)}>
              {t("abandon")}
            </Button>
          )}
        </div>
        {confirming && (
          <p role="status" className="text-muted-foreground mt-3 text-sm">
            {t("abandonConfirm")}
          </p>
        )}
      </section>
    );
  }

  if (problem === "plan_required") return <PlanRequired />;

  const modes: { id: MockMode; icon: typeof Monitor; title: string; body: string }[] = [
    { id: "screen", icon: Monitor, title: t("modeScreen"), body: t("modeScreenBody") },
    { id: "paper", icon: FileText, title: t("modePaper"), body: t("modePaperBody") },
  ];

  return (
    <section aria-labelledby={`${name}-mode`} className="bg-card rounded-xl p-5 shadow-sm sm:p-6">
      <fieldset>
        <legend id={`${name}-mode`} className="text-xl font-bold">
          {t("modeTitle")}
        </legend>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {modes.map((m) => (
            <label
              key={m.id}
              className={cn(
                "has-[:focus-visible]:ring-ring flex cursor-pointer items-start gap-3 rounded-lg border-2 p-4 transition-colors has-[:focus-visible]:ring-2",
                mode === m.id ? "border-primary bg-secondary" : "border-border hover:border-input",
              )}
            >
              <input
                type="radio"
                name={name}
                value={m.id}
                checked={mode === m.id}
                onChange={() => setMode(m.id)}
                className="sr-only"
              />
              <m.icon className="text-primary mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <span>
                <span className="block font-bold">{m.title}</span>
                <span className="text-muted-foreground mt-1 block text-sm">{m.body}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="bg-sunken mt-5 flex items-start gap-3 rounded-lg p-4">
        <PencilRuler className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <p className="text-sm">
          <span className="font-bold">{t("needTitle")}: </span>
          {t("needBody")}
        </p>
      </div>

      <Button className="mt-5" disabled={pending} onClick={start}>
        {pending ? t("starting") : t("start")}
      </Button>
      {problem && (
        <p role="alert" className="text-destructive mt-3 text-sm font-semibold">
          {problem === "daily_limit"
            ? t("dailyLimit")
            : problem === "rate_limited"
              ? t("rateLimited")
              : t("startFailed")}
        </p>
      )}
    </section>
  );
}
