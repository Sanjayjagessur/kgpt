/** Class join codes: 8 characters without look-alikes (no I, L, O, 0, 1). Must match the SQL in the classes migration. */
export const JOIN_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const JOIN_CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;

/** Uppercase, letters and digits only, so "abcd-efgh" and "a b c d e f g h" both work. */
export function normalizeJoinCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isValidJoinCode(code: string): boolean {
  return JOIN_CODE_RE.test(code);
}

/** "ABCDEFGH" → "ABCD-EFGH", easier to read aloud in class. */
export function formatJoinCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
