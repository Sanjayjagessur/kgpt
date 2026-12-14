"use client";

import { useActionState, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmParent, type ConfirmState } from "@/server/actions/family";

const initial: ConfirmState = { error: null };

/** The one-time step before a parent sees the report: their name and a confirmation. */
export function ConfirmForm({ token, firstName }: { token: string; firstName: string | null }) {
  const t = useTranslations("family");
  const [state, action, pending] = useActionState(confirmParent, initial);
  const [name, setName] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const nameId = useId();
  const checkId = useId();

  return (
    <form action={action} className="mt-8 space-y-5 rounded-xl border bg-card p-5">
      <input type="hidden" name="token" value={token} />
      <div className="space-y-2">
        <Label htmlFor={nameId}>{t("nameLabel")}</Label>
        <Input
          id={nameId}
          name="parentName"
          autoComplete="name"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={state.error === "name" || undefined}
        />
      </div>
      <div className="flex items-start gap-3">
        <input
          id={checkId}
          type="checkbox"
          name="confirm"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-primary"
        />
        <Label htmlFor={checkId} className="leading-snug font-normal">
          {firstName ? t("confirmLabel", { name: firstName }) : t("confirmLabelNoName")}
        </Label>
      </div>
      {state.error ? (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          {t(`error.${state.error}`)}
        </p>
      ) : null}
      <Button type="submit" className="h-11 w-full sm:w-auto" disabled={pending}>
        {t("submit")}
      </Button>
    </form>
  );
}
