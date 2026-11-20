import { useTranslations } from "next-intl";
import { createElement, useId, useMemo, type ReactNode } from "react";
import { layoutPlot } from "@/lib/figures/plot";
import { reactAttrName, sanitizeSvg, scopeIds, type SvgNode } from "@/lib/figures/svg";
import { cn } from "@/lib/utils";

/**
 * Figures in AI Markdown. Diagrams sit on a light "paper" card in both themes,
 * like a textbook figure, because the model picks their colours for a white page.
 * Works in server and client components (no hooks beyond useId/useMemo).
 */

const SERIES = ["#0a6875", "#de4a2c", "#7c3aed", "#b45309", "#15803d"];

function Paper({ label, caption, children }: { label: string; caption?: ReactNode; children: ReactNode }) {
  return (
    <figure className="figure-paper not-prose my-4 w-full max-w-[34rem]">
      {/* On phones the figure keeps a readable size and scrolls sideways instead of shrinking. */}
      <div
        role="img"
        aria-label={label}
        tabIndex={0}
        className="focus-visible:ring-ring/50 overflow-x-auto rounded-lg border bg-[#fdfdfb] p-2 text-[#16202c] shadow-xs outline-none focus-visible:ring-3 sm:p-3"
      >
        <div className="min-w-[26rem]">{children}</div>
      </div>
      {caption && <figcaption className="text-muted-foreground mt-2 text-sm">{caption}</figcaption>}
    </figure>
  );
}

function renderNode(node: SvgNode | string, key: number, prefix: string): ReactNode {
  if (typeof node === "string") return node;
  const props: Record<string, unknown> = { key };
  for (const [name, value] of Object.entries(node.attrs)) props[reactAttrName(name)] = scopeIds(name, value, prefix);
  return createElement(
    node.tag,
    props,
    ...node.children.map((c, i) => renderNode(c, i, prefix)),
  );
}

export function SvgFigure({ source }: { source: string }) {
  const t = useTranslations("figure");
  const prefix = "f" + useId().replace(/[^a-zA-Z0-9_-]/g, "") + "-";
  const svg = useMemo(() => sanitizeSvg(source), [source]);
  if (!svg) return <FigureFailed />;
  return (
    <Paper label={svg.title ?? t("diagram")}>
      <svg
        viewBox={svg.viewBox}
        aria-hidden="true"
        className="block h-auto w-full font-sans"
        fontFamily="var(--font-sans)"
        preserveAspectRatio="xMidYMid meet"
      >
        {svg.children.map((c, i) => renderNode(c, i, prefix))}
      </svg>
    </Paper>
  );
}

export function PlotFigure({ source }: { source: string }) {
  const t = useTranslations("figure");
  const clipId = "p" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const plot = useMemo(() => layoutPlot(source), [source]);
  if (!plot) return <FigureFailed />;
  const { area } = plot;
  const legend = plot.curves.filter((c) => c.label);
  const label = plot.title ?? (legend.map((c) => c.label).join(", ") || t("graph"));

  return (
    <Paper
      label={label}
      caption={
        (plot.title || legend.length > 0) && (
          <>
            {plot.title && <span className="text-foreground block font-semibold">{plot.title}</span>}
            {legend.length > 0 && (
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                {plot.curves.map(
                  (c, i) =>
                    c.label && (
                      <span key={i} className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="inline-block h-1 w-4 rounded-full"
                          style={{ background: SERIES[i % SERIES.length] }}
                        />
                        {c.label}
                      </span>
                    ),
                )}
              </span>
            )}
          </>
        )
      }
    >
      <svg viewBox={`0 0 ${plot.width} ${plot.height}`} aria-hidden="true" className="block h-auto w-full" fontFamily="var(--font-sans)">
        <defs>
          <clipPath id={clipId}>
            <rect x={area.left} y={area.top} width={area.right - area.left} height={area.bottom - area.top} />
          </clipPath>
        </defs>
        {/* grid */}
        <g stroke="#e3e8ee" strokeWidth={1}>
          {plot.xTicks.map((tk) => (
            <line key={`gx${tk.pos}`} x1={tk.pos} x2={tk.pos} y1={area.top} y2={area.bottom} />
          ))}
          {plot.yTicks.map((tk) => (
            <line key={`gy${tk.pos}`} x1={area.left} x2={area.right} y1={tk.pos} y2={tk.pos} />
          ))}
        </g>
        {/* axes */}
        <g stroke="#16202c" strokeWidth={1.5}>
          <line x1={area.left} x2={area.right} y1={plot.xAxisY} y2={plot.xAxisY} />
          <line x1={plot.yAxisX} x2={plot.yAxisX} y1={area.top} y2={area.bottom} />
        </g>
        <g fontSize={12} fill="#556275">
          {plot.xTicks.map((tk) => (
            <text key={`tx${tk.pos}`} x={tk.pos} y={area.bottom + 16} textAnchor="middle">
              {tk.label}
            </text>
          ))}
          {plot.yTicks.map((tk) => (
            <text key={`ty${tk.pos}`} x={area.left - 6} y={tk.pos + 4} textAnchor="end">
              {tk.label}
            </text>
          ))}
        </g>
        <g fontSize={14} fontStyle="italic" fill="#16202c">
          <text x={area.right} y={plot.height - 4} textAnchor="end">
            {plot.xLabel}
          </text>
          <text x={area.left + 6} y={area.top + 12}>
            {plot.yLabel}
          </text>
        </g>
        <g clipPath={`url(#${clipId})`} fill="none" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round">
          {plot.curves.map((c, i) => (
            <path key={i} d={c.d} stroke={SERIES[i % SERIES.length]} />
          ))}
        </g>
        <g fontSize={13} fill="#16202c">
          {plot.points.map((p, i) => (
            <g key={i}>
              <circle cx={p.cx} cy={p.cy} r={4} fill="#16202c" />
              {p.label && (
                <text x={p.cx + (p.cx > area.right - 80 ? -7 : 7)} y={p.cy - 7} textAnchor={p.cx > area.right - 80 ? "end" : "start"}>
                  {p.label}
                </text>
              )}
            </g>
          ))}
        </g>
      </svg>
    </Paper>
  );
}

export function FigurePending() {
  const t = useTranslations("figure");
  return (
    <div
      role="status"
      className={cn(
        "bg-sunken text-muted-foreground my-4 flex aspect-[4/3] w-full max-w-[34rem] items-center justify-center rounded-lg border border-dashed text-sm font-semibold",
        "motion-safe:animate-pulse",
      )}
    >
      {t("drawing")}
    </div>
  );
}

function FigureFailed() {
  const t = useTranslations("figure");
  return <p className="bg-sunken text-muted-foreground my-4 rounded-lg px-4 py-3 text-sm">{t("failed")}</p>;
}
