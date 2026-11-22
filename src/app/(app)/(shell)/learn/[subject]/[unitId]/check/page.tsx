import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import { ContentPreparing } from "@/components/common/content-preparing";
import { ReefLine } from "@/components/common/reef-line";
import { CheckResult } from "@/components/learning/check-result";
import { CheckRunner, SkipUnavailableCheck } from "@/components/learning/check-runner";
import { Breadcrumbs } from "@/components/learning/breadcrumbs";
import { subjectStyle } from "@/config/subjects";
import { CHECK_RETAKES_PER_DAY } from "@/lib/starting-check";
import { localized } from "@/lib/supabase/database.types";
import { getUnitCheck } from "@/server/ai/starting-check";
import { getUnitWithLessons } from "@/server/learning";
import { revisionLocale } from "@/server/revision";
import { requireStudent } from "@/server/session";
import { getCheckState } from "@/server/starting-check";

type Props = PageProps<"/learn/[subject]/[unitId]/check">;

async function load(props: Props) {
  const { subject, unitId } = await props.params;
  if (!z.uuid().safeParse(unitId).success) notFound();
  const student = await requireStudent();
  const unit = await getUnitWithLessons(student.id, unitId);
  if (!unit || unit.subject_id !== subject || unit.grade !== student.profile.grade) notFound();
  return { student, unit };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { unit } = await load(props);
  const t = await getTranslations("check");
  return { title: `${localized(unit.title, await getLocale())} · ${t("breadcrumb")}` };
}

export default async function CheckPage(props: Props) {
  const { student, unit } = await load(props);
  const { retake } = await props.searchParams;
  const wantsRetake = retake === "1";
  const [t, ts, tn, tl, locale, state] = await Promise.all([
    getTranslations("check"),
    getTranslations("subjects"),
    getTranslations("nav"),
    getTranslations("learn"),
    getLocale(),
    getCheckState(student.id, unit.id),
  ]);
  const lang = revisionLocale(student, unit.subject_id);
  const canRetake = state.completedToday < CHECK_RETAKES_PER_DAY;
  const unitHref = `/learn/${unit.subject_id}/${unit.id}`;
  const checkHref = `${unitHref}/check`;

  // A finished check shows its result, unless the student is on a retake or still part-way through one.
  const showResult = state.latest !== null && state.unfinishedAttemptId === null && !(wantsRetake && canRetake);

  // Starting needs the unit's questions; the first student to open the check writes them.
  const needsBank = !showResult && state.unfinishedAttemptId === null;
  const bank = needsBank ? await getUnitCheck(unit.id, lang) : null;

  return (
    <div style={subjectStyle(unit.subject_id)} className="max-w-3xl">
      <Breadcrumbs
        items={[
          { href: "/learn", label: tn("learning") },
          { href: `/learn/${unit.subject_id}`, label: ts(unit.subject_id) },
          { href: unitHref, label: tl("unitLabel", { number: unit.position }) },
          { label: t("breadcrumb") },
        ]}
      />
      <h1 className="text-3xl font-extrabold tracking-[-0.025em] sm:text-4xl">{localized(unit.title, locale)}</h1>
      <div className="mt-3 mb-6">
        <ReefLine className="text-subject" />
      </div>

      {showResult && state.latest ? (
        <CheckResult
          variant="full"
          result={state.latest.result}
          lessons={unit.lessons.map((l) => ({
            position: l.position,
            id: l.id,
            title: localized(l.title, locale),
            href: `/learn/${unit.subject_id}/${unit.id}/${l.id}`,
          }))}
          canRetake={canRetake}
          checkHref={checkHref}
        />
      ) : needsBank && !bank ? (
        <ContentPreparing
          endpoint={`/api/units/${unit.id}/check`}
          title={t("preparing")}
          body={t("preparingBody")}
          errorTitle={t("preparingError")}
          errorBody={t("preparingErrorBody")}
          errorAction={<SkipUnavailableCheck unitId={unit.id} unitHref={unitHref} />}
        />
      ) : (
        <CheckRunner
          unitId={unit.id}
          retake={wantsRetake}
          lang={lang}
          // A retake only creates its attempt when the student presses Start.
          deferredCount={wantsRetake && bank ? bank.questions.length : undefined}
        />
      )}
    </div>
  );
}
