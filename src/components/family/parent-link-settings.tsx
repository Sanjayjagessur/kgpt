"use client";

import { Check, Copy, MessageCircle } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { whatsappUrl } from "@/lib/whatsapp";
import { replaceParentLink } from "@/server/actions/family";

type Props = { url: string; consents: { parentName: string; consentedAt: string }[] };

/** Settings: the private parent link, who has confirmed, and replacing it. */
export function ParentLinkSettings({ url, consents }: Props) {
  const t = useTranslations("parentLink");
  const format = useFormatter();
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  function replace() {
    start(async () => {
      const res = await replaceParentLink();
      setFailed(!res.ok);
      router.refresh();
    });
  }

  return (
    <div className="mt-3 space-y-4">
      <p className="rounded-lg bg-sunken p-3 font-mono text-xs break-all">{url}</p>
      <div className="flex flex-wrap gap-2">
        <a
          href={whatsappUrl(t("message", { link: url }))}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          <MessageCircle className="size-4" aria-hidden="true" />
          {t("send")}
        </a>
        <Button type="button" variant="outline" onClick={copy}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? t("copied") : t("copy")}
        </Button>
      </div>

      <div>
        <h3 className="text-sm font-bold">{t("connectedTitle")}</h3>
        {consents.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">{t("noneConnected")}</p>
        ) : (
          <ul className="mt-1 space-y-1 text-sm">
            {consents.map((c, i) => (
              <li key={i}>
                {t("connectedLine", {
                  name: c.parentName,
                  date: format.dateTime(new Date(c.consentedAt), { dateStyle: "medium" }),
                })}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <Dialog>
          <DialogTrigger render={<Button type="button" variant="outline" disabled={pending} />}>{t("replace")}</DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("replaceTitle")}</DialogTitle>
              <DialogDescription>{t("replaceBody")}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>{t("keep")}</DialogClose>
              <DialogClose render={<Button onClick={replace} />}>{t("replace")}</DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <p className="mt-2 text-xs text-muted-foreground">{t("replaceHint")}</p>
        {failed ? (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {t("replaceFailed")}
          </p>
        ) : null}
      </div>
    </div>
  );
}
