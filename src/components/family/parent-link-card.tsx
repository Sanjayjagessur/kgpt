import { HeartHandshake, MessageCircle } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { whatsappUrl } from "@/lib/whatsapp";
import { getMyParentLink } from "@/server/family";

/** Progress page: what parents see, and a one-tap WhatsApp share of the private link. */
export async function ParentLinkCard() {
  const [t, link] = await Promise.all([getTranslations("parentLink"), getMyParentLink()]);
  if (!link) return null;
  return (
    <section aria-labelledby="parent-view-title" className="rounded-xl bg-card p-5 shadow-sm">
      <h2 id="parent-view-title" className="flex items-center gap-2 text-xl font-bold">
        <HeartHandshake className="size-5 text-primary" aria-hidden="true" />
        {t("cardTitle")}
      </h2>
      <p className="mt-2 text-muted-foreground">{t("cardBody")}</p>
      <a
        href={whatsappUrl(t("message", { link: link.url }))}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary/90"
      >
        <MessageCircle className="size-5" aria-hidden="true" />
        {t("send")}
      </a>
    </section>
  );
}
