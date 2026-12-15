import { Loader2 } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import { Breadcrumbs } from "@/components/learning/breadcrumbs";
import { BeginExam } from "@/components/mock/begin-exam";
import { ExamSheet } from "@/components/mock/exam-sheet";
import { MarkProgress } from "@/components/mock/mark-progress";
import { OptionalTimer } from "@/components/mock/optional-timer";
import { MockResults, type WeakUnitInfo } from "@/components/mock/results";
import { UploadPages } from "@/components/mock/upload-pages";
import { WritingWait } from "@/components/mock/writing-wait";
import { ButtonLink } from "@/components/ui/button-link";
import { Printer } from "lucide-react";
import { subjectStyle } from "@/config/subjects";
import { MOCK_SUBJECT, MockAnswersSchema, MockResultSchema, paperForClient } from "@/lib/mock-exam";
import { localized } from "@/lib/supabase/database.types";
import { canUseMocks } from "@/server/mock-exam/enabled";
import { getAttempt, getPaper, settleExpired, settleStaleWrites } from "@/server/mock-exam/attempts";
import { requireStudent } from "@/server/session";
import { createAdminClient } from "@/server/supabase-admin";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("mock");
  return { title: t("title") };
}

export default async function MockAttemptPage(props: PageProps<"/revision/[subject]/mock/[attemptId]">) {
  const { subject, attemptId } = await props.params;
  if (subject !== MOCK_SUBJECT || !z.uuid().safeParse(attemptId).success) notFound();
  const student = await requireStudent();
  if (!canUseMocks(student)) notFound();
  const found = await getAttempt(student.id, attemptId);
  if (!found) notFound();

  const now = new Date();
  const [settled] = await settleStaleWrites([found], now);
  const attempt = await settleExpired(settled, now);

  const [t, ts, tn, locale] = await Promise.all([
    getTranslations("mock"),
    getTranslations("subjects"),
    getTranslations("nav"),
    getLocale(),
  ]);
  const basePath = `/revision/${subject}/mock`;
  const back = (
    <ButtonLink href={basePath} variant="outline" className="mt-5">
      {t("backToMocks")}
    </ButtonLink>
  );

  let body: React.ReactNode;
  switch (attempt.status) {
    case "writing":
      body = (
        <Panel title={t("writingTitle")} text={t("writingBody")} busy>
          <WritingWait />
        </Panel>
      );
      break;
    case "failed":
      body = (
        <Panel title={t("failedTitle")} text={t("failedBody")}>
          {back}
        </Panel>
      );
      break;
    case "abandoned":
      body = <Panel title={t("abandonedTitle")}>{back}</Panel>;
      break;
    case "ready":
      body =
        attempt.mode === "paper" ? (
          <PaperPanel attemptId={attempt.id} userId={student.id} printHref={`${basePath}/${attempt.id}/print`} />
        ) : (
          <Panel title={t("readyTitle")} text={t("readyBody")}>
            <BeginExam attemptId={attempt.id} />
          </Panel>
        );
      break;
    case "in_progress": {
      if (attempt.mode === "paper") {
        body = <PaperPanel attemptId={attempt.id} userId={student.id} printHref={`${basePath}/${attempt.id}/print`} />;
        break;
      }
      const paper = attempt.paper_id ? await getPaper(attempt.paper_id) : null;
      if (!paper || !attempt.deadline_at) notFound();
      const answers = MockAnswersSchema.safeParse(attempt.answers);
      body = (
        <>
          <h1 className="mb-4 text-2xl font-extrabold tracking-[-0.025em] sm:text-3xl">{t("title")}</h1>
          <ExamSheet
            attemptId={attempt.id}
            paper={paperForClient(paper)}
            initialAnswers={answers.success ? answers.data : {}}
            deadlineAt={attempt.deadline_at}
          />
        </>
      );
      break;
    }
    case "submitted": {
      const timeUp =
        attempt.mode === "screen" &&
        !!attempt.deadline_at &&
        !!attempt.submitted_at &&
        new Date(attempt.submitted_at) >= new Date(attempt.deadline_at);
      body = (
        <Panel
          title={timeUp ? t("timeUpTitle") : t("submittedTitle")}
          text={timeUp ? t("timeUpBody") : t("markingBody")}
          busy
        >
          <MarkProgress attemptId={attempt.id} />
        </Panel>
      );
      break;
    }
    case "marking":
      body = (
        <Panel title={t("markingTitle")} text={t("markingBody")} busy>
          <WritingWait />
        </Panel>
      );
      break;
    case "marked": {
      const paper = attempt.paper_id ? await getPaper(attempt.paper_id) : null;
      const result = MockResultSchema.safeParse(attempt.result);
      if (!paper || !result.success) notFound();
      const answers = MockAnswersSchema.safeParse(attempt.answers);
      body = (
        <MockResults
          paper={paper}
          result={result.data}
          answers={answers.success ? answers.data : {}}
          mode={attempt.mode}
          units={await weakUnitInfo(
            result.data.weakUnits.map((w) => w.unitId),
            locale,
            student.profile.grade,
          )}
        />
      );
      if (attempt.mode === "paper" && !attempt.remark_used && result.data.parts.some((p) => !p.readable)) {
        body = (
          <>
            {body}
            <section aria-labelledby="remark-title" className="bg-card mt-8 rounded-2xl p-6 shadow-sm sm:p-8">
              <h2 id="remark-title" className="text-xl font-bold">
                {t("remarkTitle")}
              </h2>
              <p className="text-muted-foreground mt-1 max-w-prose">{t("remarkBody")}</p>
              <UploadPages attemptId={attempt.id} userId={student.id} remark />
            </section>
          </>
        );
      }
      break;
    }
  }

  return (
    <div style={subjectStyle(subject)}>
      <Breadcrumbs
        items={[
          { href: "/revision", label: tn("revision") },
          { href: `/revision/${subject}`, label: ts(subject) },
          { href: basePath, label: t("breadcrumb") },
        ]}
      />
      {body}
    </div>
  );
}

function Panel({
  title,
  text,
  busy,
  children,
}: {
  title: string;
  text?: string;
  busy?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <section className="bg-card rounded-2xl p-6 shadow-sm sm:p-8" aria-busy={busy || undefined}>
      {busy && (
        <Loader2 className="text-primary mb-4 size-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      )}
      <h1 className="text-2xl font-extrabold tracking-[-0.025em] sm:text-3xl">{title}</h1>
      {text && <p className="text-muted-foreground mt-2 max-w-prose">{text}</p>}
      {children}
    </section>
  );
}

/** Unit titles in the student's language, for the "what to revise" links. */
async function weakUnitInfo(ids: string[], locale: string, grade: number): Promise<Record<string, WeakUnitInfo>> {
  if (!ids.length) return {};
  const { data } = await createAdminClient().from("units").select("id, title, grade").in("id", ids);
  return Object.fromEntries(
    (data ?? []).map((u) => [u.id, { title: localized(u.title, locale), inGrade: u.grade === grade }]),
  );
}

/** Paper mode before hand-in: print the paper, an optional timer, then upload the pages. */
async function PaperPanel({ attemptId, userId, printHref }: { attemptId: string; userId: string; printHref: string }) {
  const t = await getTranslations("mock");
  return (
    <section className="bg-card rounded-2xl p-6 shadow-sm sm:p-8">
      <h1 className="text-2xl font-extrabold tracking-[-0.025em] sm:text-3xl">{t("paperReadyTitle")}</h1>
      <p className="text-muted-foreground mt-2 max-w-prose">{t("paperReadyBody")}</p>
      <ButtonLink href={printHref} className="mt-5">
        <Printer aria-hidden="true" />
        {t("printLink")}
      </ButtonLink>
      <OptionalTimer attemptId={attemptId} />
      <h2 className="mt-8 text-xl font-bold">{t("uploadTitle")}</h2>
      <p className="text-muted-foreground mt-1 text-sm">{t("uploadBody")}</p>
      <UploadPages attemptId={attemptId} userId={userId} />
    </section>
  );
}
