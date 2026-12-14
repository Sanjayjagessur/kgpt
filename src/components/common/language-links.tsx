"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { siteConfig } from "@/config/site";
import { setUiLocale } from "@/server/actions/profile";

/** Language buttons for public pages without the app menu. */
export function LanguageLinks() {
  const t = useTranslations("languages");
  const tc = useTranslations("family");
  const current = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <nav aria-label={tc("languageLabel")} className="flex flex-wrap gap-1">
      {siteConfig.uiLocales.map((locale) => (
        <button
          key={locale}
          type="button"
          lang={locale === "mfe" ? "mfe" : locale}
          aria-pressed={locale === current}
          disabled={pending}
          onClick={() =>
            start(async () => {
              await setUiLocale(locale);
              router.refresh();
            })
          }
          className="h-10 rounded-md px-3 text-sm text-muted-foreground hover:bg-sunken aria-pressed:font-semibold aria-pressed:text-foreground"
        >
          {t(locale)}
        </button>
      ))}
    </nav>
  );
}
