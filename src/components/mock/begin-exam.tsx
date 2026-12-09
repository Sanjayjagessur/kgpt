"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { beginAttempt } from "@/server/actions/mock-exam";

/** Starts the server's 2-hour clock, then shows the paper. */
export function BeginExam({ attemptId }: { attemptId: string }) {
  const t = useTranslations("mock");
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <div className="mt-5">
      <Button
        size="lg"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setFailed(false);
            const res = await beginAttempt(attemptId).catch(() => ({ ok: false as const }));
            if (!res.ok) return setFailed(true);
            router.refresh();
          })
        }
      >
        {t("begin")}
      </Button>
      {failed && (
        <p role="alert" className="text-destructive mt-3 text-sm font-semibold">
          {t("beginFailed")}
        </p>
      )}
    </div>
  );
}
