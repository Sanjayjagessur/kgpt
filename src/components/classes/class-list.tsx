import { Users } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isSubjectId, subjectStyle } from "@/config/subjects";
import { leaveClass } from "@/server/actions/classes";

export type MyClass = {
  class_id: string;
  class_name: string;
  subject_id: string;
  grade: number;
  teacher_name: string | null;
  archived: boolean;
};

export async function ClassList({ classes }: { classes: MyClass[] }) {
  const [t, ts] = await Promise.all([getTranslations("classes"), getTranslations("subjects")]);

  if (classes.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-6 text-center">
        <Users className="mx-auto mb-2 size-7 text-muted-foreground" aria-hidden="true" />
        <p className="font-semibold">{t("emptyTitle")}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t("emptyBody")}</p>
      </div>
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {classes.map((c) => (
        <li
          key={c.class_id}
          style={isSubjectId(c.subject_id) ? subjectStyle(c.subject_id) : undefined}
          className="flex flex-col gap-3 rounded-xl border border-l-4 border-l-subject bg-card p-4 shadow-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-heading text-lg font-bold">{c.class_name}</p>
              <p className="text-sm text-muted-foreground">
                {isSubjectId(c.subject_id) ? ts(c.subject_id) : c.subject_id} · {t("grade", { grade: c.grade })}
              </p>
            </div>
            {c.archived && <Badge variant="secondary">{t("archived")}</Badge>}
          </div>
          {c.teacher_name && <p className="text-sm">{t("teacher", { name: c.teacher_name })}</p>}
          <form action={leaveClass}>
            <input type="hidden" name="classId" value={c.class_id} />
            <Button type="submit" variant="outline">
              {t("leave")}
            </Button>
          </form>
        </li>
      ))}
    </ul>
  );
}
