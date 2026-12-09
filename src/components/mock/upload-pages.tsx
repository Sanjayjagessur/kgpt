"use client";

import { ArrowDown, ArrowUp, FileText, Loader2, Upload, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { ATTACHMENT_TYPES, isAttachmentType, MAX_ATTACHMENT_BYTES } from "@/lib/chat";
import { shrinkImage } from "@/lib/images";
import { MOCK_MAX_UPLOADS, type MockUpload } from "@/lib/mock-exam";
import { createClient } from "@/lib/supabase/client";
import { saveUploads, submitAttempt } from "@/server/actions/mock-exam";

type Page = { key: string; name: string; previewUrl: string | null; upload: MockUpload | null; failed: boolean };
type Problem = "type" | "size" | "max" | "upload" | "hand_in" | null;

/**
 * Uploads the photographed pages of a paper script in order, then hands them
 * in (or, for a re-mark, asks for the unreadable answers to be marked again).
 */
export function UploadPages({
  attemptId,
  userId,
  remark = false,
}: {
  attemptId: string;
  userId: string;
  remark?: boolean;
}) {
  const t = useTranslations("mock");
  const router = useRouter();
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const [handingIn, startHandIn] = useTransition();
  const previews = useRef<string[]>([]);

  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    setProblem(null);
    const room = MOCK_MAX_UPLOADS - pages.length;
    const chosen = Array.from(files);
    if (chosen.length > room) setProblem("max");
    setBusy(true);
    const supabase = createClient();
    for (const original of chosen.slice(0, Math.max(room, 0))) {
      if (!isAttachmentType(original.type)) {
        setProblem("type");
        continue;
      }
      const file =
        original.type.startsWith("image/") && original.type !== "image/gif" ? await shrinkImage(original) : original;
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setProblem("size");
        continue;
      }
      const type = file.type as keyof typeof ATTACHMENT_TYPES;
      const key = crypto.randomUUID();
      const path = `${userId}/mock/${attemptId}/${key}.${ATTACHMENT_TYPES[type]}`;
      const previewUrl = type.startsWith("image/") ? URL.createObjectURL(file) : null;
      if (previewUrl) previews.current.push(previewUrl);
      setPages((p) => [...p, { key, name: original.name, previewUrl, upload: null, failed: false }]);
      const { error } = await supabase.storage.from("attachments").upload(path, file, { contentType: type });
      setPages((p) =>
        p.map((page) =>
          page.key !== key
            ? page
            : error
              ? { ...page, failed: true }
              : { ...page, upload: { path, name: original.name.slice(0, 200) || "page", type } },
        ),
      );
      if (error) setProblem("upload");
    }
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  function move(index: number, by: -1 | 1) {
    setPages((p) => {
      const next = [...p];
      const [item] = next.splice(index, 1);
      next.splice(index + by, 0, item);
      return next;
    });
  }

  function remove(index: number) {
    const page = pages[index];
    if (page.upload) void createClient().storage.from("attachments").remove([page.upload.path]);
    setPages((p) => p.filter((_, i) => i !== index));
  }

  const ready = pages.filter((p) => p.upload);
  const canHandIn = ready.length > 0 && !busy && !handingIn;

  function handIn() {
    setProblem(null);
    startHandIn(async () => {
      try {
        const saved = await saveUploads(
          attemptId,
          ready.map((p) => p.upload),
        );
        if (!saved.ok) return setProblem("hand_in");
        if (remark) {
          const res = await fetch(`/api/mock-exams/${attemptId}/mark`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ remark: true }),
          });
          if (!res.ok && res.status !== 202) return setProblem("hand_in");
        } else {
          const submitted = await submitAttempt(attemptId);
          if (!submitted.ok) return setProblem("hand_in");
        }
        router.refresh();
      } catch {
        setProblem("hand_in");
      }
    });
  }

  const problemText = {
    type: t("uploadType"),
    size: t("uploadSize"),
    max: t("uploadMax"),
    upload: t("uploadFailed"),
    hand_in: t("handInPaperFailed"),
  };

  return (
    <div className="mt-6">
      <input
        ref={fileRef}
        id={inputId}
        type="file"
        multiple
        accept={Object.keys(ATTACHMENT_TYPES).join(",")}
        className="sr-only"
        onChange={(e) => void addFiles(e.target.files)}
      />
      <label
        htmlFor={inputId}
        className="bg-card hover:bg-secondary inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border px-4 text-sm font-semibold shadow-xs transition-colors has-[:focus-visible]:ring-2"
      >
        <Upload className="size-4" aria-hidden="true" />
        {t("chooseFiles")}
      </label>

      {pages.length > 0 && (
        <ol className="mt-4 space-y-2">
          {pages.map((page, i) => (
            <li key={page.key} className="bg-card flex items-center gap-3 rounded-lg border p-2">
              {page.previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
                <img src={page.previewUrl} alt="" className="size-14 shrink-0 rounded object-cover" />
              ) : (
                <span className="bg-sunken flex size-14 shrink-0 items-center justify-center rounded">
                  <FileText className="text-muted-foreground size-6" aria-hidden="true" />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold">{t("pageN", { n: i + 1 })}</span>
                <span className="text-muted-foreground block truncate text-xs">{page.name}</span>
                {!page.upload && !page.failed && (
                  <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    {t("uploading")}
                  </span>
                )}
                {page.failed && <span className="text-destructive text-xs font-semibold">{t("uploadFailed")}</span>}
              </span>
              <Button
                variant="ghost"
                size="icon"
                disabled={i === 0}
                aria-label={t("moveUp", { n: i + 1 })}
                onClick={() => move(i, -1)}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                disabled={i === pages.length - 1}
                aria-label={t("moveDown", { n: i + 1 })}
                onClick={() => move(i, 1)}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon" aria-label={t("removePage", { n: i + 1 })} onClick={() => remove(i)}>
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      )}

      {problem && (
        <p role="alert" className="text-destructive mt-3 text-sm font-semibold">
          {problemText[problem]}
        </p>
      )}

      <Button size="lg" className="mt-5" disabled={!canHandIn} onClick={handIn}>
        {remark ? t("remarkSubmit") : t("handInPaper")}
      </Button>
    </div>
  );
}
