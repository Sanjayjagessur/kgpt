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
import { saveCheckAnswer, skipUnavailableCheck, startCheck, submitCheck } from "@/server/actions/check";

type Question = { question: string; options: string[] };
type Check = { attemptId: number; questions: Question[] };
type Failure = "start" | "retake_limit" | "submit" | "answer_lost";
type Started = Awaited<ReturnType<typeof startCheck>>;

/**
 * Runs a starting check one question at a time. Questions arrive without
 * answers; each choice is saved as it is made and marking happens on the server.
 *
 * `deferredCount` (a retake): show the intro for that many questions and only
 * create the attempt when the student presses Start, so opening a retake and
 * leaving creates nothing.
 */
export function CheckRunner({
  unitId,
  retake,
  lang,
  deferredCount,
}: {
  unitId: string;
  retake: boolean;
  lang: string;
  deferredCount?: number;
}) {
  const t = useTranslations("check");
  const router = useRouter();
  const pathname = usePathname();
  const deferred = deferredCount !== undefined;
  const [check, setCheck] = useState<Check | null>(null);
  const [answers, setAnswers] = useState<(CheckAnswer | null)[]>([]);
  const [index, setIndex] = useState(0);
  const [intro, setIntro] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);
  // Questions whose latest save failed; the error stays until that question saves.
  const [unsaved, setUnsaved] = useState<number[]>([]);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const started = useRef(false);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const submitted = useRef(false);
  const headingRef = useRef<HTMLParagraphElement>(null);
  const focusNext = useRef(false);

  /** Shows a started (or resumed) attempt at its first unanswered question. False if it failed. */
  function show(res: Started): res is Extract<Started, { ok: true }> {
    if (!res.ok) {
      setFailure(res.error === "retake_limit" ? "retake_limit" : "start");
      return false;
    }
    setCheck({ attemptId: res.attemptId, questions: res.questions });
    setAnswers(res.answers);
    const firstOpen = res.answers.findIndex((a) => a === null);
    setIndex(firstOpen === -1 ? res.questions.length - 1 : firstOpen);
    return true;
  }

  useEffect(() => {
    if (deferred || started.current) return;
    started.current = true;
    startCheck({ unitId, retake }).then(
      (res) => {
        // A resumed attempt skips the intro.
        if (show(res)) setIntro(res.answers.every((a) => a === null));
      },
      () => setFailure("start"),
    );
  }, [unitId, retake, deferred]);

  // Focus the question counter when the student leaves the intro or moves between questions.
  useEffect(() => {
    if (!focusNext.current || intro || !check) return;
    focusNext.current = false;
    headingRef.current?.focus({ preventScroll: true });
  }, [index, intro, check]);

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

  if (!check && !deferred) {
    return (
      <p role="status" className="text-muted-foreground">
        {t("loading")}
      </p>
    );
  }

  async function begin() {
    focusNext.current = true;
    if (check) return setIntro(false);
    setStarting(true);
    try {
      if (show(await startCheck({ unitId, retake }))) setIntro(false);
    } catch {
      setFailure("start");
    }
    setStarting(false);
  }

  if (intro || !check) {
    const count = check?.questions.length ?? deferredCount ?? 0;
    return (
      <div className="rounded-xl bg-card p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-4">
          <span className="bg-subject-soft text-subject-ink flex size-12 shrink-0 items-center justify-center rounded-full">
            <ListChecks className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-2xl font-bold">{t("introTitle")}</h2>
            <p className="mt-1 text-muted-foreground">{t("introBody", { count, minutes: checkMinutes(count) })}</p>
            <p className="mt-2 text-sm font-semibold">{t("introTip")}</p>
          </div>
        </div>
        <Button size="lg" className="mt-5" onClick={begin} disabled={starting}>
          {starting ? t("loading") : t("start")}
        </Button>
      </div>
    );
  }

  const current = check;
  const total = current.questions.length;
  const unanswered = answers.filter((a) => a === null).length;

  function go(to: number) {
    focusNext.current = true;
    setIndex(to);
  }

  function choose(choice: CheckAnswer) {
    if (submitting) return;
    const at = index;
    setFailure(null);
    setAnswers((prev) => prev.map((a, i) => (i === at ? choice : a)));
    const failed = () => setUnsaved((prev) => (prev.includes(at) ? prev : [...prev, at]));
    // Saved one after another so answers never overwrite each other.
    saving.current = saving.current.then(() =>
      saveCheckAnswer({ attemptId: current.attemptId, index: at, answer: choice }).then(
        (res) => (res.ok ? setUnsaved((prev) => prev.filter((i) => i !== at)) : failed()),
        failed,
      ),
    );
  }

  /** The server is missing an answer: reload the attempt and ask that question again. */
  async function askAgain(): Promise<boolean> {
    const res = await startCheck({ unitId });
    if (!res.ok) return false;
    const firstOpen = res.answers.findIndex((a) => a === null);
    if (firstOpen === -1) return false;
    setCheck({ attemptId: res.attemptId, questions: res.questions });
    setAnswers(res.answers);
    setUnsaved([]);
    go(firstOpen);
    setFailure("answer_lost");
    return true;
  }

  async function submit() {
    if (submitted.current || unanswered > 0) return;
    submitted.current = true;
    setSubmitting(true);
    setFailure(null);
    try {
      await saving.current;
      const res = await submitCheck({ attemptId: current.attemptId });
      if (res.ok) {
        // Drop ?retake=1 so the finished check shows its result instead of starting another.
        router.replace(pathname);
        router.refresh();
        return;
      }
      const recovered = res.error === "incomplete" && (await askAgain());
      if (!recovered) setFailure("submit");
    } catch {
      setFailure("submit");
    }
    submitted.current = false;
    setSubmitting(false);
  }

  const last = index === total - 1;
  const message =
    failure === "submit"
      ? t("submitFailed")
      : failure === "answer_lost"
        ? t("answerLost")
        : unsaved.length > 0
          ? t("saveFailed")
          : null;

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-card p-4 shadow-sm sm:p-6">
        <p ref={headingRef} tabIndex={-1} className="mb-3 text-sm font-bold text-muted-foreground outline-none">
          {t("progress", { n: index + 1, total })}
        </p>
        <QuestionView
          key={index}
          question={current.questions[index]}
          choice={answers[index]}
          onChoose={choose}
          disabled={submitting}
          lang={lang}
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="outline" size="lg" onClick={() => go(index - 1)} disabled={index === 0 || submitting}>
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
          <Button size="lg" onClick={() => go(index + 1)}>
            {t("next")}
          </Button>
        )}
      </div>

      {message && (
        <p role="alert" className="flex items-center gap-2 text-sm font-medium text-destructive">
          <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
          {message}
        </p>
      )}
    </div>
  );
}

/**
 * Shown when a unit's check can't be prepared: the server records that the
 * check was unavailable (refused if a real check exists), then the lessons open.
 */
export function SkipUnavailableCheck({ unitId, unitHref }: { unitId: string; unitHref: string }) {
  const t = useTranslations("check");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function skip() {
    setPending(true);
    setFailed(false);
    try {
      if ((await skipUnavailableCheck({ unitId })).ok) {
        router.push(unitHref);
        return;
      }
    } catch {
      // Shown below.
    }
    setFailed(true);
    setPending(false);
  }

  return (
    <>
      <Button variant="outline" onClick={skip} disabled={pending}>
        {t("skip")}
      </Button>
      {failed && (
        <p role="alert" className="basis-full text-sm font-medium text-destructive">
          {t("skipFailed")}
        </p>
      )}
    </>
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
