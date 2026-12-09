"use client";

import { CircleAlert, Check, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { EquationInput } from "@/components/chat/equation-input";
import { Markdown } from "@/components/common/markdown";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MOCK_MAX_ANSWER_CHARS, partKey, type ClientPaper, type ClientPart, type MockAnswer } from "@/lib/mock-exam";
import { cn } from "@/lib/utils";
import { saveAnswers, submitAttempt } from "@/server/actions/mock-exam";
import { TimerBar } from "./timer-bar";

const SAVE_DELAY_MS = 1500;
const EMPTY: MockAnswer = { answer: "", working: "", option: null };

type SaveState = "idle" | "saving" | "saved" | "failed";

function answered(a: MockAnswer | undefined) {
  return !!a && (a.option !== null || a.answer.trim() !== "" || a.working.trim() !== "");
}

/** The paper on screen: answers save as the student types, and the timer hands it in at the deadline. */
export function ExamSheet({
  attemptId,
  paper,
  initialAnswers,
  deadlineAt,
}: {
  attemptId: string;
  paper: ClientPaper;
  initialAnswers: Record<string, MockAnswer>;
  deadlineAt: string;
}) {
  const t = useTranslations("mock");
  const router = useRouter();
  const [answers, setAnswers] = useState(initialAnswers);
  const [save, setSave] = useState<SaveState>("idle");
  const [submitError, setSubmitError] = useState(false);
  const [submitting, startSubmit] = useTransition();
  const latest = useRef(answers);
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  // Retries go through a ref so the callback can schedule itself again.
  const retry = useRef<(() => Promise<boolean>) | null>(null);

  const keys = paper.questions.flatMap((q) => q.parts.map((p) => partKey(q, p)));
  const done = keys.filter((k) => answered(answers[k])).length;

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (!dirty.current) return true;
    dirty.current = false;
    setSave("saving");
    try {
      const res = await saveAnswers(attemptId, latest.current);
      setSave(res.ok ? "saved" : "failed");
      if (!res.ok && res.error === "closed") router.refresh();
      return res.ok;
    } catch {
      dirty.current = true;
      setSave("failed");
      timer.current = window.setTimeout(() => void retry.current?.(), SAVE_DELAY_MS * 4);
      return false;
    }
  }, [attemptId, router]);

  useEffect(() => {
    retry.current = flush;
  }, [flush]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function update(key: string, change: Partial<MockAnswer>) {
    setAnswers((prev) => {
      const next = { ...prev, [key]: { ...EMPTY, ...prev[key], ...change } };
      latest.current = next;
      return next;
    });
    dirty.current = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
  }

  function handIn() {
    setSubmitError(false);
    startSubmit(async () => {
      await flush();
      const res = await submitAttempt(attemptId).catch(() => ({ ok: false }));
      if (!res.ok) {
        setSubmitError(true);
        router.refresh();
        return;
      }
      // Marking runs in the background; the page shows its progress.
      void fetch(`/api/mock-exams/${attemptId}/mark`, { method: "POST" }).catch(() => {});
      router.refresh();
    });
  }

  return (
    <div>
      <div className="bg-background/95 sticky top-0 z-10 -mx-4 mb-6 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:px-5">
        <TimerBar deadlineAt={deadlineAt} onExpire={handIn} />
        <div className="flex items-center gap-3 text-sm">
          <span className="text-muted-foreground">{t("answered", { n: done, total: keys.length })}</span>
          <span role="status" aria-live="polite" className="inline-flex items-center gap-1 font-semibold">
            {save === "saving" && (
              <>
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                {t("saving")}
              </>
            )}
            {save === "saved" && (
              <>
                <Check className="text-success size-3.5" aria-hidden="true" />
                {t("saved")}
              </>
            )}
            {save === "failed" && (
              <>
                <CircleAlert className="text-destructive size-3.5" aria-hidden="true" />
                <span className="text-destructive">{t("saveFailed")}</span>
              </>
            )}
          </span>
        </div>
      </div>

      <ol className="space-y-5">
        {paper.questions.map((q) => (
          <li key={q.number}>
            <fieldset className="bg-card rounded-xl p-4 shadow-sm sm:p-5">
              <legend className="sr-only">{t("question", { n: q.number })}</legend>
              <p aria-hidden="true" className="font-heading mb-2 text-lg font-extrabold">
                {q.number}.
              </p>
              {q.stem && <Markdown className="mb-4">{q.stem}</Markdown>}
              <div className="space-y-5">
                {q.parts.map((p) => {
                  const key = partKey(q, p);
                  return (
                    <PartInput
                      key={key}
                      partKeyValue={key}
                      part={p}
                      value={answers[key] ?? EMPTY}
                      onChange={(change) => update(key, change)}
                    />
                  );
                })}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>

      <div className="mt-8 flex flex-col items-start gap-3">
        <Dialog>
          <DialogTrigger render={<Button size="lg" disabled={submitting} />}>{t("submit")}</DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("submitTitle")}</DialogTitle>
              <DialogDescription>
                {done === keys.length ? t("submitAll") : t("submitUnanswered", { count: keys.length - done })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>{t("keepGoing")}</DialogClose>
              <DialogClose render={<Button disabled={submitting} onClick={handIn} />}>{t("submitConfirm")}</DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {submitError && (
          <p role="alert" className="text-destructive text-sm font-semibold">
            {t("submitFailed")}
          </p>
        )}
      </div>
    </div>
  );
}

function PartInput({
  partKeyValue,
  part,
  value,
  onChange,
}: {
  partKeyValue: string;
  part: ClientPart;
  value: MockAnswer;
  onChange: (change: Partial<MockAnswer>) => void;
}) {
  const t = useTranslations("mock");
  const id = useId();
  const answerRef = useRef<HTMLInputElement>(null);

  const marks = (
    <span className="text-muted-foreground shrink-0 text-sm font-bold">{t("marks", { count: part.marks })}</span>
  );

  const heading = (
    <div className="flex items-start gap-3">
      {part.label && <span className="font-bold">({part.label})</span>}
      <div id={`${id}-text`} className="min-w-0 flex-1">
        <Markdown>{part.text}</Markdown>
      </div>
      {marks}
    </div>
  );

  if (part.options.length) {
    return (
      <div>
        {heading}
        <div role="radiogroup" aria-labelledby={`${id}-text`} className="mt-3 grid gap-2">
          {part.options.map((option, i) => (
            <label
              key={i}
              className={cn(
                "has-[:focus-visible]:ring-ring flex cursor-pointer items-start gap-3 rounded-lg border-2 p-3 transition-colors has-[:focus-visible]:ring-2",
                value.option === i ? "border-primary bg-secondary" : "border-border hover:border-input",
              )}
            >
              <input
                type="radio"
                name={id}
                value={i}
                checked={value.option === i}
                onChange={() => onChange({ option: i })}
                aria-labelledby={`${id}-letter-${i} ${id}-option-${i}`}
                className="sr-only"
              />
              <span
                id={`${id}-letter-${i}`}
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold",
                  value.option === i
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input text-muted-foreground",
                )}
              >
                {String.fromCharCode(65 + i)}
              </span>
              <span id={`${id}-option-${i}`} className="min-w-0 flex-1 pt-0.5">
                <Markdown>{option}</Markdown>
              </span>
            </label>
          ))}
        </div>
      </div>
    );
  }

  function insertEquation(latex: string) {
    const el = answerRef.current;
    const start = el?.selectionStart ?? value.answer.length;
    const end = el?.selectionEnd ?? value.answer.length;
    onChange({
      answer: (value.answer.slice(0, start) + `$${latex}$` + value.answer.slice(end)).slice(0, MOCK_MAX_ANSWER_CHARS),
    });
  }

  return (
    <div>
      {heading}
      <div className="mt-3 space-y-3">
        <div>
          <label htmlFor={`${id}-working`} className="text-sm font-semibold">
            {t("workingLabel", { key: partKeyValue })}
          </label>
          <p id={`${id}-hint`} className="text-muted-foreground text-xs">
            {t("workingHint")}
          </p>
          <Textarea
            id={`${id}-working`}
            aria-describedby={`${id}-hint`}
            value={value.working}
            maxLength={MOCK_MAX_ANSWER_CHARS}
            rows={3}
            onChange={(e) => onChange({ working: e.target.value })}
            className="mt-1 font-mono"
          />
        </div>
        <div>
          <label htmlFor={`${id}-answer`} className="text-sm font-semibold">
            {t("answerLabel", { key: partKeyValue })}
          </label>
          <div className="mt-1 flex items-center gap-2">
            <Input
              ref={answerRef}
              id={`${id}-answer`}
              value={value.answer}
              maxLength={MOCK_MAX_ANSWER_CHARS}
              onChange={(e) => onChange({ answer: e.target.value })}
              className="font-mono"
            />
            {part.answerUnit && <span className="text-sm font-semibold">{part.answerUnit}</span>}
            <EquationInput onInsert={insertEquation} />
          </div>
        </div>
      </div>
    </div>
  );
}
