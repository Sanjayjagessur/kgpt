import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PrintButton } from "@/components/mock/print-button";
import { PrintPaper } from "@/components/mock/print-paper";
import { ButtonLink } from "@/components/ui/button-link";
import { MOCK_SUBJECT, paperForClient } from "@/lib/mock-exam";
import { canUseMocks } from "@/server/mock-exam/enabled";
import { getAttempt, getPaper } from "@/server/mock-exam/attempts";
import { requireStudent } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("mock");
  return { title: t("title") };
}

/** The printable paper. Print CSS (globals.css) hides the app around it. */
export default async function MockPrintPage(props: PageProps<"/revision/[subject]/mock/[attemptId]/print">) {
  const { subject, attemptId } = await props.params;
  if (subject !== MOCK_SUBJECT || !z.uuid().safeParse(attemptId).success) notFound();
  const student = await requireStudent();
  if (!canUseMocks(student)) notFound();
  const attempt = await getAttempt(student.id, attemptId);
  const paper = attempt?.paper_id ? await getPaper(attempt.paper_id) : null;
  if (!attempt || !paper) notFound();
  const t = await getTranslations("mock");

  return (
    <div>
      <div className="mock-no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-[-0.025em]">{t("title")}</h1>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`/revision/${subject}/mock/${attemptId}`} variant="outline">
            {t("backToMock")}
          </ButtonLink>
          <PrintButton />
        </div>
      </div>
      <PrintPaper paper={paperForClient(paper)} />
    </div>
  );
}
