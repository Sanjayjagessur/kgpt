import { ChevronRight, Info } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ReefLine } from "@/components/common/reef-line";
import { Breadcrumbs } from "@/components/learning/breadcrumbs";
import { StartMock } from "@/components/mock/start-mock";
import { subjectStyle } from "@/config/subjects";
import { effectiveStatus, MOCK_SUBJECT } from "@/lib/mock-exam";
import { canUseMocks } from "@/server/mock-exam/enabled";
import { listAttempts, openAttempt } from "@/server/mock-exam/attempts";
import { requireStudent } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("mock");
  return { title: t("title") };
}

export default async function MockHomePage(props: PageProps<"/revision/[subject]/mock">) {
  const { subject } = await props.params;
  if (subject !== MOCK_SUBJECT) notFound();
  const student = await requireStudent();
  if (!canUseMocks(student)) notFound();

  const [t, ts, tn, format, open, past] = await Promise.all([
    getTranslations("mock"),
    getTranslations("subjects"),
    getTranslations("nav"),
    getFormatter(),
    openAttempt(student.id),
    listAttempts(student.id),
  ]);
  const basePath = `/revision/${subject}/mock`;
  const now = new Date();

  return (
    <div style={subjectStyle(subject)}>
      <Breadcrumbs
        items={[
          { href: "/revision", label: tn("revision") },
          { href: `/revision/${subject}`, label: ts(subject) },
          { label: t("breadcrumb") },
        ]}
      />
      <header className="mb-6">
        <h1 className="text-3xl font-extrabold tracking-[-0.025em] sm:text-4xl">{t("title")}</h1>
        <ReefLine className="text-subject mt-3 mb-3" />
        <p className="text-muted-foreground max-w-prose">{t("intro")}</p>
        <p className="text-muted-foreground mt-2 inline-flex items-center gap-1.5 text-xs font-semibold">
          <Info className="size-3.5" aria-hidden="true" />
          {t("unofficial")}
        </p>
      </header>

      <StartMock basePath={basePath} openAttemptId={open?.id ?? null} />

      <section aria-labelledby="past-mocks" className="mt-8">
        <h2 id="past-mocks" className="mb-3 text-xl font-bold">
          {t("pastTitle")}
        </h2>
        {past.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("pastEmpty")}</p>
        ) : (
          <ul className="space-y-2">
            {past.map((a) => (
              <li key={a.id}>
                <Link
                  href={`${basePath}/${a.id}`}
                  className="bg-card flex items-center gap-3 rounded-xl p-4 shadow-sm transition-shadow hover:shadow-md"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">
                      {format.dateTime(new Date(a.createdAt), { dateStyle: "medium", timeStyle: "short" })}
                    </span>
                    <span className="text-muted-foreground mt-0.5 block text-sm">
                      {a.mode === "screen" ? t("modeLabelScreen") : t("modeLabelPaper")} ·{" "}
                      {a.status === "marked" && a.total !== null && a.grade !== null
                        ? t("pastScore", { total: a.total, grade: a.grade })
                        : t(`status.${effectiveStatus(a.status, new Date(a.createdAt), now)}`)}
                    </span>
                  </span>
                  <ChevronRight className="text-muted-foreground size-4" aria-hidden="true" />
                  <span className="sr-only">{t("open")}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
