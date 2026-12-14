import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ClassList, type MyClass } from "@/components/classes/class-list";
import { JoinClassForm } from "@/components/classes/join-class-form";
import { PageHeader } from "@/components/common/page-header";
import { createClient } from "@/lib/supabase/server";
import { requireStudent } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: t("classes") };
}

export default async function ClassesPage() {
  await requireStudent();
  const [t, tn, supabase] = await Promise.all([getTranslations("classes"), getTranslations("nav"), createClient()]);
  const { data } = await supabase.rpc("my_classes");
  const classes: MyClass[] = data ?? [];

  return (
    <div className="max-w-3xl">
      <PageHeader title={tn("classes")} description={t("subtitle")} />

      <section aria-labelledby="join-title" className="rounded-xl border bg-card p-5">
        <h2 id="join-title" className="mb-3 text-xl font-bold">
          {t("joinTitle")}
        </h2>
        <JoinClassForm />
        <p className="mt-4 flex gap-2 text-sm text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          {t("privacy")}
        </p>
      </section>

      <section aria-labelledby="list-title" className="mt-8">
        <h2 id="list-title" className="mb-3 text-xl font-bold">
          {t("listTitle")}
        </h2>
        <ClassList classes={classes} />
      </section>
    </div>
  );
}
