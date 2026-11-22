"use client";

import { CircleAlert, ListChecks } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { Markdown } from "@/components/common/markdown";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { checkMinutes, DONT_KNOW, type CheckAnswer } from "@/lib/starting-check";
import { cn } from "@/lib/utils";
import { saveCheckAnswer, startCheck, submitCheck } from "@/server/actions/check";

type Question = { question: string; options: string[] };
type Check = { attemptId: number; questions: Question[] };
type Failure = "start" | "retake_limit" | "save" | "submit";

/**
 * Runs a starting check one question at a time. Questions arrive without
 * answers; each choice is saved as it is made and marking happens on the server.
 */
export function CheckRunner({ unitId, retake, lang }: { unitId: string; retake: boolean; lang: string }) {
  const t = useTranslations("check");
  const router = useRouter();
  const pathname = usePathname();
  const [check, setCheck] = useState<Check | null>(null);
  const [answers, setAnswers] = useState<(CheckAnswer | null)[]>([]);
  const [index, setIndex] = useState(0);
  const [intro, setIntro] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const started = useRef(false);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const submitted = useRef(false);
  const headingRef = useRef<HTMLParagraphElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    startCheck({ unitId, retake }).then(
      (res) => {
        if (!res.ok) return setFailure(res.error === "retake_limit" ? "retake_limit" : "start");
        setCheck({ attemptId: res.attemptId, questions: res.questions });
        setAnswers(res.answers);
        const answered = res.answers.filter((a) => a !== null).length;
        setIntro(answered === 0);
        const firstOpen = res.answers.findIndex((a) => a === null);
        setIndex(firstOpen === -1 ? res.questions.length - 1 : firstOpen);
      },
      () => setFailure("start"),
    );
  }, [unitId, retake]);

  useEffect(() => {
    if (moved.current) headingRef.current?.focus({ preventScroll: true });
    moved.current = true;
  }, [index]);

  if (failure === "start" || failure === "retake_limit") {
    return (
      <div role="alert" className="flex items-start gap-2 rounded-xl bg-card p-5 shadow-sm">
        <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
        <div>
          <p className="font-medium text-destructive">{failure === "start" ? t("startFailed") : t("retakeLimit")}</p>
          {failure === "retake_limit" && (
            <ButtonLink href={pathname} variant="outline" className="mt-3">
              {t("backToResult")}
            </ButtonLink>
          )}
        </div>
      </div>
    );
  }

  if (!check) {
    return (
      <p role="status" className="text-muted-foreground">
        {t("loading")}
      </p>
    );
  }

  const total = check.questions.length;
  const unanswered = answers.filter((a) => a === null).length;

  if (intro) {
    return (
      <div className="rounded-xl bg-card p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-4">
          <span className="bg-subject-soft text-subject-ink flex size-12 shrink-0 items-center justify-center rounded-full">
            <ListChecks className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-2xl font-bold">{t("introTitle")}</h2>
            <p className="mt-1 text-muted-foreground">{t("introBody", { count: total, minutes: checkMinutes(total) })}</p>
            <p className="mt-2 text-sm font-semibold">{t("introTip")}</p>
          </div>
        </div>
        <Button size="lg" className="mt-5" onClick={() => setIntro(false)}>
          {t("start")}
        </Button>
      </div>
    );
  }

  function choose(choice: CheckAnswer) {
    if (!check || submitting) return;
    setFailure(null);
    setAnswers((prev) => prev.map((a, i) => (i === index ? choice : a)));
    // Saved one after another so answers never overwrite each other.
    saving.current = saving.current.then(() =>
      saveCheckAnswer({ attemptId: check.attemptId, index, answer: choice }).then(
        (res) => {
          if (!res.ok) setFailure("save");
        },
        () => setFailure("save"),
      ),
    );
  }

  async function submit() {
    if (!check || submitted.current || unanswered > 0) return;
    submitted.current = true;
    setSubmitting(true);
    setFailure(null);
    try {
      await saving.current;
      const res = await submitCheck({ attemptId: check.attemptId });
      if (!res.ok) throw new Error(res.error);
      // Drop ?retake=1 so the finished check shows its result instead of starting another.
      router.replace(pathname);
      router.refresh();
    } catch {
      submitted.current = false;
      setSubmitting(false);
      setFailure("submit");
    }
  }

  const last = index === total - 1;

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-card p-4 shadow-sm sm:p-6">
        <p ref={headingRef} tabIndex={-1} className="mb-3 text-sm font-bold text-muted-foreground outline-none">
          {t("progress", { n: index + 1, total })}
        </p>
        <QuestionView
          key={index}
          question={check.questions[index]}
          choice={answers[index]}
          onChoose={choose}
          disabled={submitting}
          lang={lang}
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="outline" size="lg" onClick={() => setIndex(index - 1)} disabled={index === 0 || submitting}>
          {t("back")}
        </Button>
        {last ? (
          <div className="sm:text-right">
            <Button size="lg" onClick={submit} disabled={unanswered > 0 || submitting} className="w-full sm:w-auto">
              {submitting ? t("submitting") : t("submit")}
            </Button>
            {unanswered > 0 && (
              <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
                {t("unanswered", { count: unanswered })}
              </p>
            )}
          </div>
        ) : (
          <Button size="lg" onClick={() => setIndex(index + 1)}>
            {t("next")}
          </Button>
        )}
      </div>

      {failure && (
        <p role="alert" className="flex items-center gap-2 text-sm font-medium text-destructive">
          <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
          {failure === "submit" ? t("submitFailed") : t("saveFailed")}
        </p>
      )}
    </div>
  );
}

function QuestionView({
  question,
  choice,
  onChoose,
  disabled,
  lang,
}: {
  question: Question;
  choice: CheckAnswer | null;
  onChoose: (choice: CheckAnswer) => void;
  disabled: boolean;
  lang: string;
}) {
  const t = useTranslations("check");
  const name = useId();
  const options: { value: CheckAnswer; label: React.ReactNode; letter: string }[] = [
    ...question.options.map((option, i) => ({
      value: i,
      letter: String.fromCharCode(65 + i),
      label: <Markdown>{option}</Markdown>,
    })),
    { value: DONT_KNOW, letter: "?", label: <span>{t("dontKnow")}</span> },
  ];

  return (
    <div lang={lang}>
      <div id={`${name}-q`} className="mb-4">
        <Markdown className="font-semibold">{question.question}</Markdown>
      </div>
      <div role="radiogroup" aria-labelledby={`${name}-q`} className="grid gap-2">
        {options.map((o) => {
          const selected = choice === o.value;
          return (
            <label
              key={o.value}
              className={cn(
                "flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border-2 p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                selected ? "border-primary bg-secondary" : "border-border hover:border-input",
              )}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={selected}
                disabled={disabled}
                onChange={() => onChoose(o.value)}
                aria-labelledby={o.value === DONT_KNOW ? `${name}-opt-${o.value}` : `${name}-letter-${o.value} ${name}-opt-${o.value}`}
                className="sr-only"
              />
              <span
                id={`${name}-letter-${o.value}`}
                aria-hidden={o.value === DONT_KNOW}
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold transition-colors",
                  selected ? "border-primary bg-primary text-primary-foreground" : "border-input text-muted-foreground",
                )}
              >
                {o.letter}
              </span>
              <span id={`${name}-opt-${o.value}`} className="min-w-0 flex-1 pt-0.5">
                {o.label}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
