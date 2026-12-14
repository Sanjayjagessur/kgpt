"use client";

import { CircleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useMemo, useState, useTransition } from "react";
import { ReefLine } from "@/components/common/reef-line";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { saveSchool } from "@/server/actions/profile";

type School = { id: string; name: string; zone: string };
type Choice = { status: "listed"; schoolId: string | null } | { status: "not_listed" | "no_school"; schoolId: null };

const SHOWN = 40;

/** Searchable school list plus "isn't listed" / "not at a school". One answer, no skip. */
export function SchoolStep({ schools, initial }: { schools: School[]; initial: Choice | null }) {
  const t = useTranslations("school");
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<Choice | null>(initial);
  const [error, setError] = useState<"choose" | "save" | null>(null);
  const [pending, startTransition] = useTransition();
  const searchId = useId();
  const hintId = useId();
  const errorId = useId();

  const matches = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return q ? schools.filter((s) => `${s.name} ${s.zone}`.toLocaleLowerCase().includes(q)) : schools;
  }, [query, schools]);
  const shown = matches.slice(0, SHOWN);
  // Keep the chosen school visible even when the search hides it.
  const chosen = choice?.status === "listed" ? schools.find((s) => s.id === choice.schoolId) : undefined;
  const list = chosen && !shown.some((s) => s.id === chosen.id) ? [chosen, ...shown] : shown;

  function save() {
    if (!choice || (choice.status === "listed" && !choice.schoolId)) {
      setError("choose");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await saveSchool(
        choice.status === "listed"
          ? { status: "listed", schoolId: choice.schoolId as string }
          : { status: choice.status, schoolId: null },
      );
      if (!res.ok) {
        setError("save");
        return;
      }
      router.replace("/learn");
      router.refresh();
    });
  }

  const option = (key: string, label: string, sub: string | null, checked: boolean, onSelect: () => void) => (
    <label
      key={key}
      className={cn(
        "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
        checked ? "border-primary bg-primary/5" : "bg-card hover:bg-muted",
      )}
    >
      <input type="radio" name="school" className="size-4 accent-primary" checked={checked} onChange={onSelect} />
      <span className="min-w-0">
        <span className="block font-medium break-words">{label}</span>
        {sub && <span className="block text-sm text-muted-foreground">{sub}</span>}
      </span>
    </label>
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">{t("title")}</h1>
        <ReefLine className="mt-3 mb-3" />
        <p className="text-muted-foreground">
          {t("body")}{" "}
          <Link href="/privacy" className="font-semibold text-primary underline underline-offset-4">
            {t("privacyLink")}
          </Link>
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={searchId}>{t("search")}</Label>
        <Input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-describedby={hintId}
          autoComplete="off"
          className="h-11"
        />
        <p id={hintId} className="text-sm text-muted-foreground">
          {t("searchHint")}
        </p>
      </div>

      <fieldset className="flex flex-col gap-2" aria-describedby={error ? errorId : undefined}>
        <legend className="sr-only">{t("listLabel")}</legend>
        {list.length === 0 && <p className="text-sm">{t("noMatch")}</p>}
        {list.map((s) =>
          option(s.id, s.name, s.zone, choice?.status === "listed" && choice.schoolId === s.id, () =>
            setChoice({ status: "listed", schoolId: s.id }),
          ),
        )}
        {matches.length > SHOWN && (
          <p className="text-sm text-muted-foreground">{t("more", { shown: SHOWN, count: matches.length })}</p>
        )}
        <p className="pt-2 text-sm font-semibold text-muted-foreground">{t("otherLabel")}</p>
        {option("not_listed", t("notListed"), null, choice?.status === "not_listed", () =>
          setChoice({ status: "not_listed", schoolId: null }),
        )}
        {option("no_school", t("noSchool"), null, choice?.status === "no_school", () =>
          setChoice({ status: "no_school", schoolId: null }),
        )}
      </fieldset>

      {error && (
        <p id={errorId} role="alert" className="flex items-start gap-2 rounded-md bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t(`errors.${error}`)}
        </p>
      )}

      <Button type="button" className="h-11 self-start" onClick={save} disabled={pending}>
        {pending ? t("saving") : t("save")}
      </Button>
    </div>
  );
}
