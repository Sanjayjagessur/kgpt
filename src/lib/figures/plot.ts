/**
 * Function graphs. The model never draws a curve by hand: it writes a small
 * JSON spec in a ```plot block and the app computes the curve exactly.
 * Pure logic (no DOM); `figure.tsx` turns the result into SVG.
 */
import { z } from "zod";
import { compileExpression } from "./math-expr";

const range = z
  .tuple([z.number(), z.number()])
  .refine(([a, b]) => a < b && b - a < 1e7, "range must be [min, max]");

const PlotSpec = z
  .object({
    title: z.string().max(100).optional(),
    x: range,
    y: range.optional(),
    xLabel: z.string().max(24).optional(),
    yLabel: z.string().max(24).optional(),
    functions: z
      .array(z.object({ expr: z.string().min(1).max(160), label: z.string().max(48).optional() }))
      .max(5)
      .default([]),
    points: z
      .array(z.object({ x: z.number(), y: z.number(), label: z.string().max(32).optional() }))
      .max(24)
      .default([]),
  })
  .refine((s) => s.functions.length + s.points.length > 0, "nothing to plot");

export type PlotLayout = {
  width: number;
  height: number;
  /** Plot area in SVG units. */
  area: { left: number; top: number; right: number; bottom: number };
  title: string | null;
  xLabel: string;
  yLabel: string;
  /** SVG path data per function (with gaps at asymptotes), plus its legend label. */
  curves: { d: string; label: string | null }[];
  points: { cx: number; cy: number; label: string | null }[];
  xTicks: { pos: number; label: string }[];
  yTicks: { pos: number; label: string }[];
  /** Where the axes cross, in SVG units (null when 0 is out of range: the axis sits at the edge). */
  xAxisY: number;
  yAxisX: number;
};

const WIDTH = 440;
const HEIGHT = 330;
const SAMPLES = 480;

/** "Nice" tick step (1, 2 or 5 × 10^k) giving about `target` ticks. */
export function niceStep(span: number, target = 8) {
  const raw = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}

function ticks(min: number, max: number) {
  const step = niceStep(max - min);
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

function formatTick(v: number) {
  const s = Number(v.toPrecision(6)).toString();
  return s.replace("-", "−");
}

/** Parses and lays out a plot spec, or returns null if it is not valid JSON or a usable spec. */
export function layoutPlot(source: string): PlotLayout | null {
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch {
    return null;
  }
  const parsed = PlotSpec.safeParse(json);
  if (!parsed.success) return null;
  const spec = parsed.data;
  const [xMin, xMax] = spec.x;

  let fns: ((x: number) => number)[];
  try {
    fns = spec.functions.map((f) => compileExpression(f.expr));
  } catch {
    return null;
  }

  const xs = Array.from({ length: SAMPLES + 1 }, (_, i) => xMin + ((xMax - xMin) * i) / SAMPLES);
  const values = fns.map((f) => xs.map((x) => f(x)));

  let yMin: number;
  let yMax: number;
  if (spec.y) [yMin, yMax] = spec.y;
  else {
    // Auto range: ignore the extreme 3% (asymptotes) and pad a little.
    const all = values
      .flat()
      .filter(Number.isFinite)
      .concat(spec.points.map((p) => p.y))
      .sort((a, b) => a - b);
    if (!all.length) return null;
    const lo = all[Math.floor(all.length * 0.03)];
    const hi = all[Math.ceil(all.length * 0.97) - 1];
    const pad = (hi - lo) * 0.1 || 1;
    yMin = Math.min(lo - pad, ...spec.points.map((p) => p.y));
    yMax = Math.max(hi + pad, ...spec.points.map((p) => p.y));
    // Keep the x-axis in view when it is close.
    if (yMin > 0 && yMin < (yMax - yMin) * 0.5) yMin = 0;
    if (yMax < 0 && -yMax < (yMax - yMin) * 0.5) yMax = 0;
  }

  const area = { left: 44, top: 14, right: WIDTH - 14, bottom: HEIGHT - 32 };
  const sx = (x: number) => area.left + ((x - xMin) / (xMax - xMin)) * (area.right - area.left);
  const sy = (y: number) => area.bottom - ((y - yMin) / (yMax - yMin)) * (area.bottom - area.top);
  const ySpan = yMax - yMin;
  const r = (n: number) => Math.round(n * 10) / 10;

  const curves = values.map((ys, f) => {
    let d = "";
    let pen = false;
    for (let i = 0; i < ys.length; i++) {
      const y = ys[i];
      // Lift the pen at gaps and across asymptotes (huge jumps or far out of view).
      const ok = Number.isFinite(y) && y > yMin - ySpan * 2 && y < yMax + ySpan * 2;
      const jump = i > 0 && Math.abs(y - ys[i - 1]) > ySpan * 1.5;
      if (!ok || jump) {
        pen = false;
        if (!ok) continue;
      }
      d += `${pen ? "L" : "M"}${r(sx(xs[i]))} ${r(sy(y))}`;
      pen = true;
    }
    return { d, label: spec.functions[f].label ?? null };
  });

  const inX = (v: number) => v >= xMin && v <= xMax;
  const inY = (v: number) => v >= yMin && v <= yMax;

  return {
    width: WIDTH,
    height: HEIGHT,
    area,
    title: spec.title ?? null,
    xLabel: spec.xLabel ?? "x",
    yLabel: spec.yLabel ?? "y",
    curves,
    points: spec.points
      .filter((p) => inX(p.x) && inY(p.y))
      .map((p) => ({ cx: r(sx(p.x)), cy: r(sy(p.y)), label: p.label ?? null })),
    xTicks: ticks(xMin, xMax).map((v) => ({ pos: r(sx(v)), label: formatTick(v) })),
    yTicks: ticks(yMin, yMax).map((v) => ({ pos: r(sy(v)), label: formatTick(v) })),
    xAxisY: r(inY(0) ? sy(0) : area.bottom),
    yAxisX: r(inX(0) ? sx(0) : area.left),
  };
}
