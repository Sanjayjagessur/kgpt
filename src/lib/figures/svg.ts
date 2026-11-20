/**
 * Safe SVG for AI-drawn diagrams.
 *
 * Model output is never injected as HTML. Instead the SVG source is parsed into
 * a small tree, and only an allowlist of drawing elements and presentation
 * attributes survives: no scripts, styles, links, images, event handlers,
 * foreignObject or external URLs. The tree is then rendered as React elements.
 * Pure logic (no DOM), so it runs in server and client components alike.
 */

export type SvgNode = { tag: string; attrs: Record<string, string>; children: (SvgNode | string)[] };
export type SafeSvg = { viewBox: string; title: string | null; children: (SvgNode | string)[] };

const MAX_SOURCE = 60_000;
const MAX_NODES = 2_500;

const ELEMENTS = new Set([
  "svg",
  "g",
  "line",
  "rect",
  "circle",
  "ellipse",
  "path",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "title",
  "desc",
  "defs",
  "marker",
]);

/** Elements whose text content is kept. */
const TEXT_ELEMENTS = new Set(["text", "tspan", "title", "desc"]);

const ATTRIBUTES = new Set([
  "id",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "dx",
  "dy",
  "width",
  "height",
  "d",
  "points",
  "transform",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "font-size",
  "font-weight",
  "font-style",
  "text-anchor",
  "dominant-baseline",
  "marker-start",
  "marker-mid",
  "marker-end",
  "markerWidth",
  "markerHeight",
  "markerUnits",
  "refX",
  "refY",
  "orient",
  "viewBox",
]);

/** Anything that could load or run something. `url(#id)` (a marker reference) is the only url allowed. */
const UNSAFE_VALUE = /javascript:|data:|expression\s*\(|@import|url\(\s*(?!#)|[<>]/i;

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const TAG = /<(\/?)([a-zA-Z][\w:.-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/y;
const ATTR = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/**
 * Parses SVG source into a sanitised tree, or returns null when there is no
 * usable `<svg>` root (no viewBox or size, too large, or not SVG at all).
 */
export function sanitizeSvg(source: string): SafeSvg | null {
  if (source.length > MAX_SOURCE) return null;

  const root: SvgNode = { tag: "#root", attrs: {}, children: [] };
  const stack: SvgNode[] = [root];
  /** Depth inside a dropped element; everything in it is dropped too. */
  let dropped = 0;
  const droppedTags: string[] = [];
  let nodes = 0;
  let i = 0;

  while (i < source.length) {
    const lt = source.indexOf("<", i);
    const textEnd = lt === -1 ? source.length : lt;
    if (textEnd > i && !dropped) {
      const parent = stack[stack.length - 1];
      if (TEXT_ELEMENTS.has(parent.tag)) parent.children.push(decodeEntities(source.slice(i, textEnd)));
    }
    if (lt === -1) break;
    i = lt;

    // Comments, doctype, processing instructions and CDATA are skipped.
    if (source.startsWith("<!--", i)) {
      const end = source.indexOf("-->", i + 4);
      i = end === -1 ? source.length : end + 3;
      continue;
    }
    if (source.startsWith("<!", i) || source.startsWith("<?", i)) {
      const end = source.indexOf(">", i);
      i = end === -1 ? source.length : end + 1;
      continue;
    }

    TAG.lastIndex = i;
    const m = TAG.exec(source);
    if (!m) {
      // A stray "<" in text.
      if (!dropped && TEXT_ELEMENTS.has(stack[stack.length - 1].tag)) stack[stack.length - 1].children.push("<");
      i += 1;
      continue;
    }
    i = TAG.lastIndex;
    const [, closing, rawName, rawAttrs, selfClosing] = m;
    const tag = rawName.includes(":") ? rawName.split(":").pop()! : rawName;

    if (closing) {
      if (dropped) {
        if (droppedTags[droppedTags.length - 1] === tag) {
          droppedTags.pop();
          dropped--;
        }
        continue;
      }
      // Pop to the matching open element; ignore a close tag with no match.
      const at = stack.map((n) => n.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }

    if (dropped || !ELEMENTS.has(tag)) {
      if (!selfClosing) {
        dropped++;
        droppedTags.push(tag);
      }
      continue;
    }

    if (++nodes > MAX_NODES) return null;
    const attrs: Record<string, string> = {};
    for (const a of rawAttrs.matchAll(ATTR)) {
      const name = a[1].includes(":") ? "" : a[1];
      const value = decodeEntities(a[2] ?? a[3] ?? a[4] ?? "").trim();
      if (!ATTRIBUTES.has(name) || UNSAFE_VALUE.test(value) || value.length > 4_000) continue;
      attrs[name] = value;
    }
    const node: SvgNode = { tag, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
  }

  const svg = root.children.find((c): c is SvgNode => typeof c !== "string" && c.tag === "svg");
  if (!svg) return null;

  let viewBox = svg.attrs.viewBox;
  if (!viewBox || !/^\s*-?[\d.]+([\s,]+-?[\d.]+){3}\s*$/.test(viewBox)) {
    const w = parseFloat(svg.attrs.width ?? "");
    const h = parseFloat(svg.attrs.height ?? "");
    if (!(w > 0 && h > 0)) return null;
    viewBox = `0 0 ${w} ${h}`;
  }

  const titleNode = svg.children.find((c): c is SvgNode => typeof c !== "string" && c.tag === "title");
  const title = titleNode ? textOf(titleNode).trim() || null : null;
  const children = svg.children.filter((c) => typeof c === "string" || (c.tag !== "title" && c.tag !== "desc"));
  if (!children.some((c) => typeof c !== "string")) return null;

  return { viewBox: fitText(viewBox.trim(), children), title, children };
}

/**
 * Models can't measure text, so long labels often run past the edge. This
 * estimates each label's extent (average glyph ≈ 0.56 em) and grows the viewBox
 * to fit, with a small margin. Text under a transform is skipped (can't place it).
 */
export function fitText(viewBox: string, children: (SvgNode | string)[]): string {
  const [x0, y0, w, h] = viewBox.split(/[\s,]+/).map(Number);
  let minX = x0;
  let minY = y0;
  let maxX = minX + w;
  let maxY = minY + h;
  const pad = 8;

  const walk = (nodes: (SvgNode | string)[], fontSize: number, anchor: string) => {
    for (const n of nodes) {
      if (typeof n === "string" || n.attrs.transform) continue;
      const fs = parseFloat(n.attrs["font-size"] ?? "") || fontSize;
      const an = n.attrs["text-anchor"] ?? anchor;
      if (n.tag === "text") {
        const x = parseFloat(n.attrs.x ?? "");
        const y = parseFloat(n.attrs.y ?? "");
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const width = textOf(n).trim().length * fs * 0.56;
        const left = an === "end" ? x - width : an === "middle" ? x - width / 2 : x;
        minX = Math.min(minX, left - pad);
        maxX = Math.max(maxX, left + width + pad);
        minY = Math.min(minY, y - fs - pad / 2);
        maxY = Math.max(maxY, y + fs * 0.3 + pad / 2);
      } else if (n.tag === "g" || n.tag === "svg") walk(n.children, fs, an);
    }
  };
  walk(children, 16, "start");

  const r = (v: number) => Math.round(v * 10) / 10;
  return [minX, minY, maxX - minX, maxY - minY].map(r).join(" ");
}

export function textOf(node: SvgNode): string {
  return node.children.map((c) => (typeof c === "string" ? c : textOf(c))).join("");
}

/** `stroke-width` → `strokeWidth`; camelCase SVG names (viewBox, refX) stay as they are. */
export function reactAttrName(name: string) {
  return name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** Prefixes ids and `url(#id)` references so several diagrams on one page don't collide. */
export function scopeIds(name: string, value: string, prefix: string) {
  if (name === "id") return prefix + value;
  return value.replace(/url\(\s*#([^)\s]+)\s*\)/g, (_, id: string) => `url(#${prefix}${id})`);
}
