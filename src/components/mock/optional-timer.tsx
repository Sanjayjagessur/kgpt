"use client";

import { Clock } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { MOCK_DURATION_MS } from "@/lib/mock-exam";

function format(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** A 2-hour countdown for paper mocks, kept on this device only (localStorage). */
export function OptionalTimer({ attemptId }: { attemptId: string }) {
  const t = useTranslations("mock");
  const key = `mock-timer-${attemptId}`;
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const stored = Number(window.localStorage.getItem(key));
    // Reading storage after mount keeps the server and first client render the same.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (stored > 0) setEndsAt(stored);
  }, [key]);

  useEffect(() => {
    if (endsAt === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [endsAt]);

  function start() {
    const end = Date.now() + MOCK_DURATION_MS;
    window.localStorage.setItem(key, String(end));
    setNow(Date.now());
    setEndsAt(end);
  }

  function stop() {
    window.localStorage.removeItem(key);
    setEndsAt(null);
  }

  if (endsAt === null) {
    return (
      <div className="mt-5">
        <Button variant="outline" onClick={start}>
          <Clock aria-hidden="true" />
          {t("timerStart")}
        </Button>
        <p className="text-muted-foreground mt-1 text-xs">{t("timerNote")}</p>
      </div>
    );
  }

  const left = endsAt - now;
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3">
      <span className="inline-flex items-center gap-2">
        <Clock className="text-muted-foreground size-4" aria-hidden="true" />
        <span
          data-testid="paper-timer"
          role="timer"
          aria-label={t("timeLeft")}
          className="font-mono text-lg font-bold tabular-nums"
        >
          {format(left)}
        </span>
      </span>
      <Button variant="ghost" size="sm" onClick={stop}>
        {t("timerStop")}
      </Button>
      {left <= 0 && (
        <p role="status" className="w-full text-sm font-semibold">
          {t("timerDone")}
        </p>
      )}
    </div>
  );
}
