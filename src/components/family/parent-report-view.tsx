import { CalendarCheck, Flame, LockKeyhole, Star, Target } from "lucide-react";
import Link from "next/link";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { isSubjectId } from "@/config/subjects";
import { formatStudyTime, type ParentReport } from "@/lib/parent-report";
import { localized } from "@/lib/supabase/database.types";

/** The parent's read-only view of one student's progress. */
export async function ParentReportView({ report }: { report: ParentReport }) {
  const [t, ts, format, locale] = await Promise.all([
    getTranslations("family"),
    getTranslations("subjects"),
    getFormatter(),
    getLocale(),
  ]);
  const time = formatStudyTime(report.weekSeconds);
  const subject = (id: string) => (isSubjectId(id) ? ts(id) : id);
  const date = (d: string) => format.dateTime(new Date(`${d}T12:00:00+04:00`), { dateStyle: "long" });

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        {report.grade ? `${t("grade", { grade: report.grade })} · ` : ""}
        {t("madeOn", { date: date(report.madeOn) })}
      </p>

      <Section icon={<CalendarCheck className="size-5" aria-hidden="true" />} title={t("weekTitle")}>
        <dl className="grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-sunken p-3">
            <dt className="text-sm text-muted-foreground">{t("studyTime")}</dt>
            <dd className="mt-1 text-2xl font-bold">
              {time.hours > 0 ? t("hoursMinutes", time) : t("minutes", { minutes: time.minutes })}
            </dd>
          </div>
          <div className="rounded-lg bg-sunken p-3">
            <dt className="text-sm text-muted-foreground">{t("streakLabel")}</dt>
            <dd className="mt-1 flex items-center gap-1.5 text-2xl font-bold">
              <Flame className="size-5 text-flame" aria-hidden="true" />
              {t("streakValue", { count: report.streakDays })}
            </dd>
          </div>
        </dl>
      </Section>

      <Section icon={<Star className="size-5" aria-hidden="true" />} title={t("unitsTitle")}>
        <p className="text-2xl font-bold">{t("unitsValue", { mastered: report.unitsMastered, total: report.unitsTotal })}</p>
      </Section>

      <Section icon={<Target className="size-5" aria-hidden="true" />} title={t("checksTitle")}>
        <p className="mb-3 text-sm text-muted-foreground">{t("checksIntro")}</p>
        {report.checks.length === 0 ? (
          <p className="text-muted-foreground">{t("nothingYet")}</p>
        ) : (
          <ul className="space-y-2">
            {report.checks.map((c, i) => (
              <li key={i} className="rounded-lg bg-sunken p-3">
                <p className="font-semibold">{localized(c.unitTitle, locale)}</p>
                <p className="text-sm text-muted-foreground">
                  {subject(c.subjectId)} · {t("checkLine", { known: c.known, total: c.total })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon={<Target className="size-5" aria-hidden="true" />} title={t("workOnTitle")}>
        {report.workOn.length === 0 ? (
          <p className="text-muted-foreground">{t("nothingYet")}</p>
        ) : (
          <ul className="space-y-2">
            {report.workOn.map((w, i) => (
              <li key={i} className="rounded-lg bg-sunken p-3">
                <p className="font-semibold">{localized(w.unitTitle, locale)}</p>
                <p className="text-sm text-muted-foreground">{subject(w.subjectId)}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon={<LockKeyhole className="size-5" aria-hidden="true" />} title={t("privateTitle")}>
        <p>{t("privateBody")}</p>
        <Link href="/privacy" className="mt-2 inline-block font-semibold text-primary underline underline-offset-4">
          {t("privacyLink")}
        </Link>
      </Section>
    </div>
  );
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
        <span className="text-primary">{icon}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}
