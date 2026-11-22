import { useTranslations } from "next-intl";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import type { CheckResult as Result } from "@/lib/starting-check";

type ResultLesson = { position: number; id: string; title: string; href: string };

/**
 * "Where you are": what a student already knows in a unit, what they will
 * learn, and which earlier skills to refresh. No scores or percentages.
 */
export function CheckResult({
  result,
  lessons,
  canRetake,
  checkHref,
  variant,
}: {
  result: Result;
  lessons: ResultLesson[];
  canRetake: boolean;
  checkHref: string;
  variant: "full" | "compact";
}) {
  const t = useTranslations("check");

  const statusOf = new Map(result.lessons.map((l) => [l.position, l.status]));
  const sorted = [...lessons].sort((a, b) => a.position - b.position);
  const known = sorted.filter((l) => statusOf.get(l.position) === "known");
  const toLearn = sorted.filter((l) => statusOf.get(l.position) !== "known");
  const refresh = result.prerequisites.filter((p) => p.status === "refresh");

  const lead =
    toLearn.length === 0
      ? t("leadAll")
      : known.length > 0
        ? t("leadSome", { count: known.length, total: sorted.length })
        : t("leadNone");

  if (variant === "compact") {
    return (
      <section aria-labelledby="check-result-title" className="rounded-xl bg-card p-4 shadow-sm">
        <h2 id="check-result-title" className="text-lg font-bold">
          {t("resultTitle")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{lead}</p>
        <ul className="mt-3 flex flex-wrap gap-2 text-sm font-semibold">
          {known.length > 0 && <li className="rounded-full bg-subject-soft px-3 py-1">{t("countKnown", { count: known.length })}</li>}
          {toLearn.length > 0 && <li className="rounded-full bg-sunken px-3 py-1">{t("countLearn", { count: toLearn.length })}</li>}
          {refresh.length > 0 && <li className="rounded-full bg-secondary px-3 py-1 text-secondary-foreground">{t("countRefresh", { count: refresh.length })}</li>}
        </ul>
        <Link href={checkHref} className="mt-3 inline-block rounded-sm text-sm font-semibold text-primary underline underline-offset-4">
          {t("seeDetails")}
        </Link>
      </section>
    );
  }

  const first = toLearn[0] ?? sorted[0];

  return (
    <section aria-labelledby="check-result-title" className="space-y-5">
      <div>
        <h2 id="check-result-title" className="text-2xl font-bold">
          {t("resultTitle")}
        </h2>
        <p className="mt-1 text-lg text-muted-foreground">{lead}</p>
      </div>

      {known.length > 0 && (
        <div className="rounded-xl bg-card p-4 shadow-sm sm:p-5">
          <h3 className="font-bold">{t("known")}</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {known.map((l) => (
              <li key={l.id}>{l.title}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted-foreground">{t("knownNote")}</p>
        </div>
      )}

      {toLearn.length > 0 && (
        <div className="rounded-xl bg-card p-4 shadow-sm sm:p-5">
          <h3 className="font-bold">{t("learn")}</h3>
          <ul className="mt-2 space-y-1">
            {toLearn.map((l) => (
              <li key={l.id}>
                <Link href={l.href} className="rounded-sm font-medium text-primary underline underline-offset-4">
                  {l.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {refresh.length > 0 && (
        <div className="rounded-xl bg-card p-4 shadow-sm sm:p-5">
          <h3 className="font-bold">{t("refresh")}</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {refresh.map((p) => (
              <li key={p.skill}>{p.skill}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted-foreground">{t("refreshNote")}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {first && (
          <ButtonLink href={first.href} size="lg">
            {t("startLearning")}
          </ButtonLink>
        )}
        {canRetake ? (
          <ButtonLink href={`${checkHref}?retake=1`} variant="outline" size="lg">
            {t("retake")}
          </ButtonLink>
        ) : (
          <div>
            <Button variant="outline" size="lg" disabled>
              {t("retake")}
            </Button>
            <p className="mt-1 text-sm text-muted-foreground">{t("retakeTomorrow")}</p>
          </div>
        )}
      </div>
    </section>
  );
}
