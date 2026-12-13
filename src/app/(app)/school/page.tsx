import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/common/logo";
import { SchoolStep } from "@/components/onboarding/school-step";
import { createClient } from "@/lib/supabase/server";
import { schoolPickerEnabled } from "@/server/school-picker";
import { getStudent } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("school");
  return { title: t("metaTitle") };
}

/** The one-time school question, asked after onboarding (and of existing students) while the switch is on. */
export default async function SchoolPage() {
  if (!schoolPickerEnabled()) notFound();
  const student = await getStudent();
  if (!student) redirect("/sign-in");
  if (!student.profile.onboarded_at || student.profile.grade == null) redirect("/onboarding");
  if (student.profile.role !== "student") redirect("/learn");

  const supabase = await createClient();
  const { data: schools } = await supabase.from("schools").select("id, name, zone").order("name");

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col px-4 pt-5 sm:px-8">
      <Logo />
      <main id="main" className="flex flex-1 flex-col pt-8 pb-12 sm:pt-14">
        <SchoolStep
          schools={(schools ?? []).map((s) => ({ id: s.id, name: s.name, zone: s.zone }))}
          initial={
            student.profile.school_status === "listed"
              ? { status: "listed", schoolId: student.profile.school_id }
              : student.profile.school_status === "not_listed" || student.profile.school_status === "no_school"
                ? { status: student.profile.school_status, schoolId: null }
                : null
          }
        />
      </main>
    </div>
  );
}
