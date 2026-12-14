"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { joinClass, type JoinState } from "@/server/actions/classes";

const initial: JoinState = { status: "idle" };

export function JoinClassForm() {
  const t = useTranslations("classes");
  const [state, action, pending] = useActionState(joinClass, initial);
  const inputId = useId();
  const errorId = useId();
  const error = state.status === "error" ? state : null;

  return (
    <form action={action} className="space-y-3" noValidate>
      <div className="space-y-2">
        <Label htmlFor={inputId}>{t("codeLabel")}</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            // Remount after a join so the field clears.
            key={state.status === "joined" ? state.className : "input"}
            id={inputId}
            name="code"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={20}
            defaultValue={error?.code ?? ""}
            placeholder="ABCD-EFGH"
            className="font-mono tracking-widest uppercase sm:max-w-56"
            aria-invalid={error ? true : undefined}
            aria-describedby={`${inputId}-hint${error ? ` ${errorId}` : ""}`}
          />
          <Button type="submit" size="lg" disabled={pending}>
            {pending ? t("joining") : t("join")}
          </Button>
        </div>
        <p id={`${inputId}-hint`} className="text-xs text-muted-foreground">
          {t("codeHint")}
        </p>
      </div>
      {error && (
        <p id={errorId} role="alert" className="flex gap-2 rounded-md bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t(`errors.${error.error}`)}
        </p>
      )}
      {state.status === "joined" && (
        <p role="status" className="flex gap-2 rounded-md bg-secondary px-3 py-2.5 text-sm text-secondary-foreground">
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t("joined", { name: state.className })}
        </p>
      )}
    </form>
  );
}
