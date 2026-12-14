/** WhatsApp share link with the message already written; the sender picks the contact. */
export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** The parent page address for a link token. */
export function familyUrl(siteUrl: string, token: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/family/${token}`;
}
