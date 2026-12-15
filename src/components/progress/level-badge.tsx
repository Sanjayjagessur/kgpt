import { Sprout, Star, Target, TrendingUp } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Level, Reason } from "@/lib/insights";
import { cn } from "@/lib/utils";

const STYLE: Record<Level, { icon: typeof Star; className: string }> = {
  starting: { icon: Sprout, className: "bg-card text-foreground ring-1 ring-border" },
  needs_work: { icon: Target, className: "bg-foreground text-background" },
  getting_there: { icon: TrendingUp, className: "bg-secondary text-secondary-foreground" },
  strong: { icon: Star, className: "bg-pollen/25 text-foreground" },
};

/** Where a student is in one subject, in words (never by colour alone). */
export function LevelBadge({ level }: { level: Level }) {
  const t = useTranslations("insights");
  const { icon: Icon, className } = STYLE[level];
  return (
    <span
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold", className)}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {t(`level.${level}`)}
    </span>
  );
}

/** Why a topic is on the list, e.g. "Latest quiz 40%". */
export function ReasonChips({ reasons, onSunken = false }: { reasons: Reason[]; onSunken?: boolean }) {
  const t = useTranslations("insights");
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      {reasons.map((r) => (
        <span
          key={r.kind}
          className={cn(
            "text-2xs text-foreground rounded-full px-2 py-0.5 font-semibold",
            onSunken ? "bg-card" : "bg-sunken",
          )}
        >
          {t(`reason.${r.kind}`, { value: r.value })}
        </span>
      ))}
    </span>
  );
}
