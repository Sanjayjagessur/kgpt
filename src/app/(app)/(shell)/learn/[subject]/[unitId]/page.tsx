import { Check, Circle, CircleDot, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import { ReefLine } from "@/components/common/reef-line";
import { Breadcrumbs } from "@/components/learning/breadcrumbs";
import { ProgressBar } from "@/components/learning/progress-bar";
import { BookmarkButton } from "@/components/notes/bookmark-button";
import { CheckResult } from "@/components/learning/check-result";
import { ButtonLink } from "@/components/ui/button-link";
import { subjectStyle } from "@/config/subjects";
import { CHECK_RETAKES_PER_DAY } from "@/lib/starting-check";
import { localized } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import { getUnitWithLessons } from "@/server/learning";
import { isBookmarked } from "@/server/notes";
import { requireStudent } from "@/server/session";
import { getCheckState } from "@/server/starting-check";

async function load(props: PageProps<"/learn/[subject]/[unitId]">) {
  const { subject, unitId } = await props.params;
  if (!z.uuid().safeParse(unitId).success) notFound();
  const student = await requireStudent();
  const unit = await getUnitWithLessons(student.id, unitId);
  if (!unit || unit.subject_id !== subject || unit.grade !== student.profile.grade) notFound();
  return { student, unit };
}

export async function generateMetadata(props: PageProps<"/learn/[subject]/[unitId]">): Promise<Metadata> {
  const { unit } = await load(props);
  return { title: localized(unit.title, await getLocale()) };
}

export default async function UnitPage(props: PageProps<"/learn/[subject]/[unitId]">) {
  const { student, unit } = await load(props);
  const [t, ts, tn, tc, locale, bookmarked, check] = await Promise.all([
    getTranslations("learn"),
    getTranslations("subjects"),
    getTranslations("nav"),
    getTranslations("check"),
    getLocale(),
    isBookmarked("unit", unit.id),
    getCheckState(student.id, unit.id),
  ]);
  const locked = check.gate === "required";
  const checkHref = `/learn/${unit.subject_id}/${unit.id}/check`;

  const done = unit.lessons.filter((l) => l.status === "completed").length;
  const next = unit.lessons.find((l) => l.status !== "completed") ?? unit.lessons[0];
  const lessonHref = (id: string) => `/learn/${unit.subject_id}/${unit.id}/${id}`;

  return (
    <div style={subjectStyle(unit.subject_id)} className="max-w-3xl">
      <Breadcrumbs
        items={[
          { href: "/learn", label: tn("learning") },
          { href: `/learn/${unit.subject_id}`, label: ts(unit.subject_id) },
          { label: t("unitLabel", { number: unit.position }) },
        ]}
      />
      <p className="text-subject-ink text-sm font-bold">{t("unitLabel", { number: unit.position })}</p>
      <h1 className="mt-1 text-3xl font-extrabold tracking-[-0.025em] sm:text-4xl">{localized(unit.title, locale)}</h1>
      <div className="mt-3 mb-4 flex flex-wrap items-center justify-between gap-3">
        <ReefLine className="text-subject" />
        <BookmarkButton kind="unit" refId={unit.id} initial={bookmarked} />
      </div>
      <p className="text-muted-foreground">{localized(unit.summary, locale)}</p>

      {locked && (
        <section aria-labelledby="check-gate-title" className="bg-card mt-6 rounded-xl p-4 shadow-sm sm:p-5">
          <h2 id="check-gate-title" className="text-lg font-bold">
            {tc("introTitle")}
          </h2>
          <p className="text-muted-foreground mt-1">{tc("gateBody")}</p>
          <ButtonLink href={checkHref} size="lg" className="mt-4">
            {tc("start")}
          </ButtonLink>
        </section>
      )}
      {check.gate === "optional" && (
        <section aria-labelledby="check-gate-title" className="bg-card mt-6 rounded-xl p-4 shadow-sm sm:p-5">
          <h2 id="check-gate-title" className="text-lg font-bold">
            {tc("optionalTitle")}
          </h2>
          <p className="text-muted-foreground mt-1">{tc("optionalBody")}</p>
          <ButtonLink href={checkHref} variant="outline" size="lg" className="mt-4">
            {tc("start")}
          </ButtonLink>
        </section>
      )}
      {check.gate === "open" && check.latest && (
        <div className="mt-6">
          <CheckResult
            variant="compact"
            result={check.latest.result}
            lessons={unit.lessons.map((l) => ({
              position: l.position,
              id: l.id,
              title: localized(l.title, locale),
              href: lessonHref(l.id),
            }))}
            canRetake={check.completedToday < CHECK_RETAKES_PER_DAY}
            checkHref={checkHref}
          />
        </div>
      )}

      <div className="bg-card mt-6 flex flex-col gap-4 rounded-xl p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 items-center gap-3">
          <ProgressBar
            value={unit.lessons.length ? (done / unit.lessons.length) * 100 : 0}
            tone="subject"
            label={t("lessonsDone", { done, total: unit.lessons.length })}
            className="max-w-48 min-w-0 flex-1"
          />
          <span className="shrink-0 text-sm font-semibold whitespace-nowrap">
            {t("lessonsDone", { done, total: unit.lessons.length })}
          </span>
        </div>
        {next && !locked && (
          <ButtonLink href={lessonHref(next.id)} size="lg">
            {done === 0 ? t("startCta") : done === unit.lessons.length ? t("reviewCta") : t("continueCta")}
          </ButtonLink>
        )}
      </div>

      <ol className="mt-8 space-y-2">
        {unit.lessons.map((lesson) => {
          const objectives = Array.isArray(lesson.objectives) ? lesson.objectives.map(String) : [];
          const body = (
            <>
              <span
                className={cn(
                  "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full",
                  locked
                    ? "bg-sunken text-muted-foreground"
                    : lesson.status === "completed"
                      ? "bg-subject text-card"
                      : "bg-subject-soft text-subject-ink",
                )}
              >
                {locked ? (
                  <Lock className="size-4" aria-hidden="true" />
                ) : lesson.status === "completed" ? (
                  <Check className="size-4" strokeWidth={3} aria-hidden="true" />
                ) : lesson.status === "in_progress" ? (
                  <CircleDot className="size-4" aria-hidden="true" />
                ) : (
                  <Circle className="size-4" aria-hidden="true" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="text-muted-foreground block text-xs font-bold">
                  {t("lessonLabel", { number: lesson.position })}
                </span>
                <span className={cn("block font-bold", locked ? "text-muted-foreground" : null, !locked && "group-hover:underline group-hover:underline-offset-4")}>
                  {localized(lesson.title, locale)}
                  <span className="sr-only">. {locked ? tc("locked") : t(`status.${lesson.status}`)}</span>
                </span>
                {objectives[0] && (
                  <span className="text-muted-foreground mt-0.5 line-clamp-1 block text-sm">{objectives[0]}</span>
                )}
              </span>
            </>
          );
          return (
            <li key={lesson.id}>
              {locked ? (
                <div className="flex items-start gap-4 rounded-xl p-4">{body}</div>
              ) : (
                <Link
                  href={lessonHref(lesson.id)}
                  className="group hover:bg-card flex items-start gap-4 rounded-xl p-4 transition-colors"
                >
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
