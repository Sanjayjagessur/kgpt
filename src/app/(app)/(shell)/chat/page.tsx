import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import { ChatView } from "@/components/chat/chat-view";
import { isSubjectId } from "@/config/subjects";
import { localized } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { requireStudent } from "@/server/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: t("chat") };
}

export default async function NewChatPage(props: PageProps<"/chat">) {
  const student = await requireStudent();
  const { subject, unit } = await props.searchParams;
  const initialSubject =
    typeof subject === "string" && isSubjectId(subject) && student.subjects.includes(subject) ? subject : null;

  // A topic link ("Ask the tutor") fills in a first question; the student still sends it.
  const topic = typeof unit === "string" && z.uuid().safeParse(unit).success ? await unitTitle(unit, student.subjects) : "";
  const initialText = topic ? (await getTranslations("chat"))("helpWithTopic", { topic }) : "";

  return (
    <ChatView
      userId={student.id}
      chatId={null}
      title=""
      initialMessages={[]}
      initialMode="auto"
      subjects={student.subjects}
      initialSubject={initialSubject}
      initialText={initialText}
    />
  );
}

/** A unit's title from any grade, in one of the student's subjects; empty when there is none. */
async function unitTitle(unitId: string, subjects: string[]): Promise<string> {
  const supabase = await createClient();
  const { data } = await supabase.from("units").select("subject_id, title").eq("id", unitId).maybeSingle();
  return data && subjects.includes(data.subject_id) ? localized(data.title, await getLocale()) : "";
}
