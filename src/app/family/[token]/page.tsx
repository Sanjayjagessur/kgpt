import { LinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LanguageLinks } from "@/components/common/language-links";
import { Logo } from "@/components/common/logo";
import { ReefLine } from "@/components/common/reef-line";
import { ConfirmForm } from "@/components/family/confirm-form";
import { ParentReportView } from "@/components/family/parent-report-view";
import { siteConfig } from "@/config/site";
import { getFamilyState } from "@/server/family";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("family");
  // The child's name stays out of the tab title and link previews.
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

/** Public page a parent opens from the student's private link: confirm once, then the report. */
export default async function FamilyPage({ params }: PageProps<"/family/[token]">) {
  const { token } = await params;
  const [t, family] = await Promise.all([getTranslations("family"), getFamilyState(token)]);

  let body: React.ReactNode;
  if (family.state === "invalid") {
    body = (
      <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-12 text-center">
        <span className="mb-4 flex size-14 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
          <LinkIcon className="size-6" aria-hidden="true" />
        </span>
        <h1 className="text-2xl font-extrabold">{t("invalidTitle")}</h1>
        <p className="mt-2 max-w-[44ch] text-muted-foreground">{t("invalidBody")}</p>
      </div>
    );
  } else if (family.state === "confirm") {
    body = (
      <>
        <h1 className="text-3xl font-extrabold tracking-[-0.025em]">
          {family.firstName ? t("confirmTitle", { name: family.firstName }) : t("confirmTitleNoName")}
        </h1>
        <ReefLine className="mt-3 mb-5" />
        <p className="text-lg text-muted-foreground">{t("confirmIntro", { app: siteConfig.name })}</p>
        <ConfirmForm token={token} firstName={family.firstName} />
      </>
    );
  } else {
    const name = family.report.firstName;
    body = (
      <>
        <h1 className="text-3xl font-extrabold tracking-[-0.025em]">
          {name ? t("reportTitle", { name }) : t("reportTitleNoName")}
        </h1>
        <ReefLine className="mt-3 mb-5" />
        <ParentReportView report={family.report} />
      </>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/" className="inline-block rounded-md">
          <Logo />
        </Link>
        <LanguageLinks />
      </div>
      <main id="main" className="py-10">
        {body}
      </main>
    </div>
  );
}
