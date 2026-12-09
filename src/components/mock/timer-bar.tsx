import { Clock } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const TEN_MINUTES = 10 * 60_000;

function format(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Counts down to the server's deadline; calls `onExpire` once when it is reached. */
export function TimerBar({ deadlineAt, onExpire }: { deadlineAt: string; onExpire: () => void }) {
  const t = useTranslations("mock");
  const deadline = new Date(deadlineAt).getTime();
  const [left, setLeft] = useState(() => deadline - Date.now());
  const fired = useRef(false);
  const expire = useRef(onExpire);
  useEffect(() => {
    expire.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    const tick = () => {
      const ms = deadline - Date.now();
      setLeft(ms);
      if (ms <= 0 && !fired.current) {
        fired.current = true;
        expire.current();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [deadline]);

  const low = left <= TEN_MINUTES;
  return (
    <div className="flex items-center gap-2">
      <Clock className={cn("size-4", low ? "text-destructive" : "text-muted-foreground")} aria-hidden="true" />
      <span
        data-testid="time-left"
        data-deadline={deadlineAt}
        role="timer"
        suppressHydrationWarning
        aria-label={t("timeLeft")}
        className={cn("font-mono text-lg font-bold tabular-nums", low && "text-destructive")}
      >
        {format(left)}
      </span>
      <span aria-live="polite" className="sr-only">
        {low && left > 0 ? t("tenMinutes") : ""}
      </span>
    </div>
  );
}
