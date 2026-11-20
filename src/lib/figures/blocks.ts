/**
 * Figures arrive as fenced code blocks in AI Markdown:
 *
 *   ```svg   a labelled diagram (sanitised, see svg.ts)
 *   ```plot  a function graph spec (see plot.ts)
 *
 * While a reply is streaming, a figure block may be half written. Showing raw
 * SVG source would be noise, so an unclosed figure block is swapped for a
 * placeholder block until its closing fence arrives.
 */

export const FIGURE_LANGS = new Set(["svg", "plot"]);
export const PENDING_LANG = "figure-pending";

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w-]*)/;

export function hideOpenFigure(markdown: string): string {
  const lines = markdown.split("\n");
  let open: { marker: string; lang: string; line: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE.exec(lines[i]);
    if (!m) continue;
    if (!open) open = { marker: m[1], lang: m[2].toLowerCase(), line: i };
    else if (m[1][0] === open.marker[0] && m[1].length >= open.marker.length && !m[2]) open = null;
  }
  if (!open || !FIGURE_LANGS.has(open.lang)) return markdown;
  return [...lines.slice(0, open.line), "```" + PENDING_LANG, "```"].join("\n");
}

/** Removes figure blocks (for one-line previews and search snippets). */
export function stripFigures(markdown: string): string {
  return markdown.replace(/^\s{0,3}(`{3,}|~{3,})\s*(?:svg|plot)\b[\s\S]*?(?:^\s{0,3}\1\s*$|(?![\s\S]))/gim, " ");
}
