import { getTranslations } from "next-intl/server";
import { Markdown } from "@/components/common/markdown";
import type { ClientPaper } from "@/lib/mock-exam";

const letter = (i: number) => String.fromCharCode(65 + i);

/** The paper laid out like an NCE script: cover, then questions with answer lines and working space. */
export async function PrintPaper({ paper }: { paper: ClientPaper }) {
  const t = await getTranslations("mock.print");
  return (
    <div data-testid="print-paper" className="mock-print bg-card text-foreground rounded-2xl p-6 shadow-sm sm:p-10">
      <div className="mock-cover border-foreground border-b-2 pb-6 text-center">
        <p className="text-sm font-bold tracking-wide uppercase">{t("coverBoard")}</p>
        <p className="font-heading mt-2 text-3xl font-extrabold">{t("coverSubject")}</p>
        <p className="mt-1 text-sm">{t("coverMock")}</p>
        <p className="mt-4 font-bold">{t("coverTime")}</p>
        <div className="mx-auto mt-5 grid max-w-md gap-3 text-left text-sm">
          <p>
            {t("coverName")}: <span className="border-foreground inline-block w-64 border-b border-dotted" />
          </p>
          <p>
            {t("coverDate")}: <span className="border-foreground inline-block w-40 border-b border-dotted" />
          </p>
        </div>
        <div className="mx-auto mt-6 max-w-xl text-left">
          <p className="font-bold">{t("coverInstructions")}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
            {(["i1", "i2", "i3", "i4", "i5", "i6", "i7"] as const).map((k) => (
              <li key={k}>{t(k)}</li>
            ))}
          </ol>
        </div>
      </div>

      <ol className="mt-6 space-y-8">
        {paper.questions.map((q) => (
          <li key={q.number} data-testid={`question-${q.number}`} className="mock-question">
            <div className="flex gap-3">
              <span className="font-heading text-lg font-extrabold">{q.number}.</span>
              <div className="min-w-0 flex-1 space-y-4">
                {q.stem && <Markdown>{q.stem}</Markdown>}
                {q.parts.map((p, i) => (
                  <div key={`${p.label}-${i}`} className="mock-part">
                    <div className="flex items-start gap-3">
                      {p.label && <span className="font-bold">({p.label})</span>}
                      <div className="min-w-0 flex-1">
                        <Markdown>{p.text}</Markdown>
                        {p.options.length > 0 && (
                          <ol className="mt-2 grid gap-1 sm:grid-cols-2">
                            {p.options.map((o, n) => (
                              <li key={n} className="flex gap-1.5">
                                <span>{letter(n)}</span>
                                <Markdown>{o}</Markdown>
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    </div>
                    {/* Working space grows with the marks available. */}
                    {!p.options.length && (
                      <div aria-hidden="true" style={{ height: `${Math.min(12, 2 + p.marks * 1.6)}rem` }} />
                    )}
                    <p className="mt-2 flex items-end justify-end gap-2 text-sm">
                      <span>{t("answerLine")}:</span>
                      <span aria-hidden="true" className="border-foreground inline-block w-48 border-b border-dotted" />
                      {p.answerUnit && <span>{p.answerUnit}</span>}
                      <span className="font-bold">[{p.marks}]</span>
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-10 text-center font-bold">{t("endOfPaper")}</p>
      <p className="mock-print-footer text-muted-foreground mt-4 text-center text-xs">{t("footer")}</p>
    </div>
  );
}
