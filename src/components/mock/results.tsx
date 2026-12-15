"use client";

import { BookOpen, CircleAlert, Layers, MessageCircle } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Markdown } from "@/components/common/markdown";
import { Button } from "@/components/ui/button";
import {
  GRADE_FLOORS,
  partKey,
  type MockAnswer,
  type MockMode,
  type MockPaper,
  type MockResult,
} from "@/lib/mock-exam";
import { tutorHref } from "@/lib/insights";
import { revisionHref } from "@/lib/revision";
import { cn } from "@/lib/utils";

const letter = (i: number) => String.fromCharCode(65 + i);

export type WeakUnitInfo = { title: string; /** In the student's own grade, so its pages open. */ inGrade: boolean };

/** A marked mock: total and NCE grade, what to revise, then each part with its marks and comment. */
export function MockResults({
  paper,
  result,
  answers,
  mode,
  units,
}: {
  paper: MockPaper;
  result: MockResult;
  answers: Record<string, MockAnswer>;
  mode: MockMode;
  units: Record<string, WeakUnitInfo>;
}) {
  const t = useTranslations("mock");
  const [showModel, setShowModel] = useState(false);
  const byKey = new Map(result.parts.map((p) => [p.key, p]));
  const nextFloor = result.grade > 1 ? GRADE_FLOORS[result.grade - 2] : null;
  const weak = result.weakUnits.filter((w) => units[w.unitId]).slice(0, 5);

  return (
    <div className="space-y-8">
      <section className="bg-card rounded-2xl p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-extrabold tracking-[-0.025em] sm:text-3xl">{t("resultTitle")}</h1>
        <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-2">
          <p className="flex items-baseline gap-2">
            <span data-testid="mock-total" className="font-heading text-5xl font-extrabold tabular-nums">
              {result.total}
            </span>
            <span className="text-muted-foreground">{t("outOf")}</span>
          </p>
          <p className="bg-primary font-heading text-primary-foreground rounded-full px-4 py-1.5 text-lg font-extrabold">
            {t("gradeLabel", { grade: result.grade })}
          </p>
        </div>
        <p className="text-muted-foreground mt-3 text-sm">
          {nextFloor !== null
            ? t("nextGrade", { count: nextFloor - result.total, grade: result.grade - 1 })
            : t("topGrade")}
        </p>

        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-semibold">{t("bandsTitle")}</summary>
          <table className="mt-2 w-full max-w-xs text-left">
            <tbody>
              {[1, 2, 3, 4, 5, 6, 7].map((g) => {
                const min = g <= 6 ? GRADE_FLOORS[g - 1] : null;
                const max = g === 1 ? 100 : GRADE_FLOORS[g - 2] - 1;
                return (
                  <tr key={g} className={cn(g === result.grade && "font-bold")}>
                    <th scope="row" className="py-0.5 pr-4 font-semibold">
                      {t("band", { grade: g })}
                    </th>
                    <td className="tabular-nums">
                      {min === null ? t("bandBelow", { max: GRADE_FLOORS[5] }) : t("bandRange", { min, max })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      </section>

      {weak.length > 0 && (
        <section aria-labelledby="revise-title">
          <h2 id="revise-title" className="text-xl font-bold">
            {t("reviseTitle")}
          </h2>
          <p className="text-muted-foreground mb-3 text-sm">{t("reviseBody")}</p>
          <ul className="space-y-2">
            {weak.map((w) => (
              <li key={w.unitId} className="bg-card flex flex-wrap items-center gap-3 rounded-xl p-4 shadow-sm">
                <span className="min-w-0 flex-1">
                  <Link
                    href={units[w.unitId].inGrade ? `/learn/mathematics/${w.unitId}` : tutorHref("mathematics", w.unitId)}
                    className="font-semibold hover:underline"
                  >
                    {units[w.unitId].title}
                  </Link>
                  <span className="text-muted-foreground block text-xs">{t("lostMarks", { count: w.lost })}</span>
                </span>
                {units[w.unitId].inGrade ? (
                  <>
                    <Link
                      href={`/learn/mathematics/${w.unitId}`}
                      className="text-primary inline-flex items-center gap-1.5 text-sm font-semibold hover:underline"
                    >
                      <BookOpen className="size-4" aria-hidden="true" />
                      {t("learnLink")}
                    </Link>
                    <Link
                      href={revisionHref("mathematics", w.unitId)}
                      className="text-primary inline-flex items-center gap-1.5 text-sm font-semibold hover:underline"
                    >
                      <Layers className="size-4" aria-hidden="true" />
                      {t("reviseLink")}
                    </Link>
                  </>
                ) : (
                  // Units from earlier grades have no page for this student.
                  <Link
                    href={tutorHref("mathematics", w.unitId)}
                    className="text-primary inline-flex items-center gap-1.5 text-sm font-semibold hover:underline"
                  >
                    <MessageCircle className="size-4" aria-hidden="true" />
                    {t("tutorLink")}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="questions-title">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="questions-title" className="text-xl font-bold">
            {t("questionsTitle")}
          </h2>
          <Button variant="outline" aria-pressed={showModel} onClick={() => setShowModel((v) => !v)}>
            {showModel ? t("hideModel") : t("showModel")}
          </Button>
        </div>
        <ol className="space-y-4">
          {paper.questions.map((q) => (
            <li key={q.number} className="bg-card rounded-xl p-4 shadow-sm sm:p-5">
              <h3 className="font-heading mb-2 text-lg font-extrabold">{t("question", { n: q.number })}</h3>
              {q.stem && <Markdown className="mb-3">{q.stem}</Markdown>}
              <div className="space-y-4">
                {q.parts.map((p) => {
                  const key = partKey(q, p);
                  const mark = byKey.get(key);
                  const answer = answers[key];
                  const full = mark && mark.awarded === p.marks;
                  const given =
                    mode === "paper"
                      ? mark?.transcription
                      : p.options.length
                        ? answer?.option != null
                          ? `${letter(answer.option)}) ${p.options[answer.option] ?? ""}`
                          : ""
                        : answer?.answer;
                  return (
                    <div key={key} className="border-t pt-3 first:border-t-0 first:pt-0">
                      <div className="flex items-start gap-3">
                        {p.label && <span className="font-bold">({p.label})</span>}
                        <div className="min-w-0 flex-1">
                          <Markdown>{p.text}</Markdown>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums",
                            full ? "bg-success/15 text-foreground ring-success/50 ring-1" : "bg-sunken",
                          )}
                        >
                          {t("awarded", { awarded: mark?.awarded ?? 0, marks: p.marks })}
                        </span>
                      </div>
                      {p.options.length > 0 && (
                        <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                          {p.options.map((o, i) => (
                            <li key={i} className={cn("flex gap-1.5", i === p.correctOption && "font-bold")}>
                              <span>{letter(i)})</span>
                              <Markdown>{o}</Markdown>
                            </li>
                          ))}
                        </ul>
                      )}
                      {mark && !mark.readable ? (
                        <p className="text-destructive mt-2 inline-flex items-center gap-1.5 text-sm font-semibold">
                          <CircleAlert className="size-4" aria-hidden="true" />
                          {t("unreadable")}
                        </p>
                      ) : (
                        <div className="mt-2 flex flex-wrap items-baseline gap-x-1.5 text-sm">
                          <span className="font-semibold">{t("yourAnswer")}:</span>
                          {given ? <Markdown>{given}</Markdown> : <span>{t("noAnswer")}</span>}
                          {mode === "paper" && mark?.page != null && (
                            <span className="text-muted-foreground"> ({t("readFromPage", { page: mark.page })})</span>
                          )}
                        </div>
                      )}
                      {p.options.length > 0 && (
                        <p className="mt-1 text-sm font-semibold">
                          {t("rightOption", { letter: letter(p.correctOption) })}
                        </p>
                      )}
                      {mark?.comment && (
                        <Markdown className="text-muted-foreground mt-2 text-sm">{mark.comment}</Markdown>
                      )}
                      {showModel && !p.options.length && (
                        <div className="bg-sunken mt-3 rounded-lg p-3 text-sm">
                          <p className="mb-1 font-semibold">{t("modelAnswer")}</p>
                          <Markdown>{p.modelAnswer}</Markdown>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
