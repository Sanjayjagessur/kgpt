import { CalendarCheck, ClipboardCheck, Compass, Flame, LockKeyhole, Target, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { LevelBadge, ReasonChips } from "@/components/progress/level-badge";
import { isSubjectId } from "@/config/subjects";
import { helpTips, weekChange } from "@/lib/insights";
import { formatStudyTime, type ParentReport } from "@/lib/parent-report";
import { localized } from "@/lib/supabase/database.types";

/** The parent's read-only view of one student's progress. */
export async function ParentReportView({ report }: { report: ParentReport }) {
  const [t, ti, ts, format, locale] = await Promise.all([
    getTranslations("family"),
    getTranslations("insights"),
    getTranslations("subjects"),
    getFormatter(),
    getLocale(),
  ]);
  const duration = (seconds: number) => {
    const time = formatStudyTime(seconds);
    return time.hours > 0 ? t("hoursMinutes", time) : t("minutes", { minutes: time.minutes });
  };
  const measured = report.standing.filter((s) => s.level !== "starting");
  const starting = report.standing.filter((s) => s.level === "starting");
  const tips = helpTips(report.focus);
  const change = weekChange(report.weekSeconds, report.weekSecondsPrev);
  const subject = (id: string) => (isSubjectId(id) ? ts(id) : id);
  const date = (d: string) => format.dateTime(new Date(`${d}T12:00:00+04:00`), { dateStyle: "long" });

  return (
    <div className="space-y-6">
      <p className="text-muted-foreground text-sm">
        {report.grade ? `${t("grade", { grade: report.grade })} · ` : ""}
        {t("madeOn", { date: date(report.madeOn) })}
      </p>

      <Section icon={<Compass className="size-5" aria-hidden="true" />} title={t("whereTitle")}>
        <p className="text-muted-foreground mb-3 text-sm">{t("whereIntro")}</p>
        {report.standing.length === 0 ? (
          <p className="text-muted-foreground">{t("nothingYet")}</p>
        ) : (
          <ul className="space-y-2">
            {measured.map((s) => (
              <li key={s.subjectId} className="bg-sunken rounded-lg p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{ts(s.subjectId)}</p>
                  <LevelBadge level={s.level} />
                </div>
                {s.mock && <p className="mt-1 text-sm font-semibold">{ti("mock", { total: s.mock.total })}</p>}
                <p className="text-muted-foreground mt-1 text-sm">
                  {ti("mastered", { mastered: s.mastered, units: s.units })}
                </p>
              </li>
            ))}
            {starting.length > 0 && (
              <li className="bg-sunken rounded-lg p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{starting.map((s) => ts(s.subjectId)).join(", ")}</p>
                  <LevelBadge level="starting" />
                </div>
                <p className="text-muted-foreground mt-1 text-sm">{t("startingHint")}</p>
              </li>
            )}
          </ul>
        )}
      </Section>

      <Section icon={<CalendarCheck className="size-5" aria-hidden="true" />} title={t("weekTitle")}>
        <dl className="grid grid-cols-2 gap-3">
          <div className="bg-sunken rounded-lg p-3">
            <dt className="text-muted-foreground text-sm">{t("studyTime")}</dt>
            <dd className="mt-1 text-2xl font-bold">{duration(report.weekSeconds)}</dd>
          </div>
          <div className="bg-sunken rounded-lg p-3">
            <dt className="text-muted-foreground text-sm">{t("streakLabel")}</dt>
            <dd className="mt-1 flex items-center gap-1.5 text-2xl font-bold">
              <Flame className="text-flame size-5" aria-hidden="true" />
              {t("streakValue", { count: report.streakDays })}
            </dd>
          </div>
        </dl>
        {(change || report.nextExamOn) && (
          <div className="mt-3 space-y-1 text-sm">
            {change && (
              <p>
                {change.kind === "same"
                  ? t("change.same")
                  : t(`change.${change.kind}`, { time: duration(change.minutes * 60) })}
              </p>
            )}
            {report.nextExamOn && <p className="font-semibold">{t("nextExam", { date: date(report.nextExamOn) })}</p>}
          </div>
        )}
      </Section>

      <Section icon={<Target className="size-5" aria-hidden="true" />} title={t("workOnTitle")}>
        {report.focus.length === 0 ? (
          <p className="text-muted-foreground">{t("workOnEmpty")}</p>
        ) : (
          <>
            <p className="text-muted-foreground mb-3 text-sm">{t("workOnIntro")}</p>
            <ul className="space-y-2">
              {report.focus.map((w, i) => (
                <li key={w.unitId} className="bg-sunken rounded-lg p-3">
                  <p className="text-muted-foreground text-sm">
                    {ts(w.subjectId)}
                    {!w.inGrade && ` · ${ti("earlierGrade")}`}
                  </p>
                  <p className="font-semibold">{localized(w.unitTitle, locale)}</p>
                  <ReasonChips reasons={w.reasons} onSunken />
                  <p className="mt-2 text-sm">
                    <strong>{t("helpLabel")}</strong> {t(`help.${tips[i]}`)}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>

      {report.strengths.length > 0 && (
        <Section icon={<ThumbsUp className="size-5" aria-hidden="true" />} title={t("strongTitle")}>
          <ul className="space-y-2">
            {report.strengths.map((g) => (
              <li key={g.unitId} className="bg-sunken rounded-lg p-3">
                <p className="text-muted-foreground text-sm">{ts(g.subjectId)}</p>
                <p className="font-semibold">{localized(g.unitTitle, locale)}</p>
                <p className="text-muted-foreground text-sm">
                  {g.mastered ? ti("unitMastered") : g.percent !== null ? ti("percent", { percent: g.percent }) : null}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section icon={<ClipboardCheck className="size-5" aria-hidden="true" />} title={t("checksTitle")}>
        <p className="text-muted-foreground mb-3 text-sm">{t("checksIntro")}</p>
        {report.checks.length === 0 ? (
          <p className="text-muted-foreground">{t("nothingYet")}</p>
        ) : (
          <ul className="space-y-2">
            {report.checks.map((c, i) => (
              <li key={i} className="bg-sunken rounded-lg p-3">
                <p className="font-semibold">{localized(c.unitTitle, locale)}</p>
                <p className="text-muted-foreground text-sm">
                  {subject(c.subjectId)} · {t("checkLine", { known: c.known, total: c.total })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon={<LockKeyhole className="size-5" aria-hidden="true" />} title={t("privateTitle")}>
        <p>{t("privateBody")}</p>
        <Link href="/privacy" className="text-primary mt-2 inline-block font-semibold underline underline-offset-4">
          {t("privacyLink")}
        </Link>
      </Section>
    </div>
  );
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="bg-card rounded-xl border p-5">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
        <span className="text-primary">{icon}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}
