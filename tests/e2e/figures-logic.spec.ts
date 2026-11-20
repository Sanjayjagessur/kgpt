import { expect, test } from "@playwright/test";
import { hideOpenFigure, PENDING_LANG, stripFigures } from "../../src/lib/figures/blocks";
import { compileExpression } from "../../src/lib/figures/math-expr";
import { layoutPlot } from "../../src/lib/figures/plot";
import { sanitizeSvg, scopeIds, type SvgNode } from "../../src/lib/figures/svg";
import { plainPreview } from "../../src/lib/plain-text";

// Pure logic: no browser or server needed, so run it once.
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "pure logic runs in one project");
});

function allNodes(children: (SvgNode | string)[]): SvgNode[] {
  return children.flatMap((c) => (typeof c === "string" ? [] : [c, ...allNodes(c.children)]));
}

const CELL = `<svg viewBox="0 0 520 380" xmlns="http://www.w3.org/2000/svg">
  <title>Animal cell</title>
  <defs><marker id="dot" markerWidth="6" markerHeight="6" refX="3" refY="3"><circle cx="3" cy="3" r="3"/></marker></defs>
  <ellipse cx="260" cy="190" rx="150" ry="120" fill="#fce7f3" stroke="#16202c" stroke-width="2"/>
  <circle cx="260" cy="190" r="40" fill="#ede9fe" stroke="#16202c" stroke-width="2"/>
  <line x1="300" y1="190" x2="440" y2="190" stroke="#16202c" stroke-width="1.5" marker-end="url(#dot)"/>
  <text x="445" y="196" font-size="18" fill="#16202c">Nucleus &amp; DNA</text>
</svg>`;

test.describe("sanitizeSvg", () => {
  test("keeps a normal labelled diagram", () => {
    const svg = sanitizeSvg(CELL)!;
    // "Nucleus & DNA" at x=445 runs past 520, so the viewBox grows to fit it.
    const [minX, minY, w, h] = svg.viewBox.split(" ").map(Number);
    expect([minX, minY, h]).toEqual([0, 0, 380]);
    expect(w).toBeGreaterThan(570);
    expect(svg.title).toBe("Animal cell");
    const tags = allNodes(svg.children).map((n) => n.tag);
    expect(tags).toEqual(expect.arrayContaining(["ellipse", "circle", "line", "text", "marker"]));
    const text = allNodes(svg.children).find((n) => n.tag === "text")!;
    expect(text.children.join("")).toBe("Nucleus & DNA");
    expect(text.attrs["font-size"]).toBe("18");
  });

  test("drops scripts, handlers, links, images, styles and external urls", () => {
    const evil = `<svg viewBox="0 0 10 10" onload="alert(1)">
      <script>alert(1)</script>
      <style>*{display:none}</style>
      <a href="javascript:alert(1)"><text>click</text></a>
      <image href="https://evil.example/x.png"/>
      <foreignObject><div>hi</div></foreignObject>
      <rect width="5" height="5" onclick="alert(1)" style="fill:red" class="x" fill="url(https://evil.example/#a)" stroke="url(#ok)"/>
      <use href="#x"/>
      <circle r="2" fill="javascript:alert(1)"/>
    </svg>`;
    const svg = sanitizeSvg(evil)!;
    const nodes = allNodes(svg.children);
    expect(nodes.map((n) => n.tag)).toEqual(["rect", "circle"]);
    expect(nodes[0].attrs).toEqual({ width: "5", height: "5", stroke: "url(#ok)" });
    expect(nodes[1].attrs).toEqual({ r: "2" });
    expect(JSON.stringify(svg)).not.toMatch(/alert|evil|script|onload|onclick/);
  });

  test("ignores text outside text elements and handles unclosed tags", () => {
    const svg = sanitizeSvg(`<svg width="100" height="50">stray <g><rect width="1" height="1"><text x="1">A < B`)!;
    expect(svg.viewBox).toBe("0 0 100 50");
    const text = allNodes(svg.children).find((n) => n.tag === "text")!;
    expect(text.children.join("")).toBe("A < B");
    expect(JSON.stringify(svg)).not.toContain("stray");
  });

  test("rejects non-svg, size-less and empty input", () => {
    expect(sanitizeSvg("<div>hi</div>")).toBeNull();
    expect(sanitizeSvg("<svg><rect width='1' height='1'/></svg>")).toBeNull();
    expect(sanitizeSvg("<svg viewBox='0 0 1 1'><title>x</title></svg>")).toBeNull();
    expect(sanitizeSvg("<svg viewBox='0 0 1 1'>" + "<g>".repeat(70_000))).toBeNull();
  });

  test("leaves the viewBox alone when labels fit, and grows it for end-anchored labels", () => {
    expect(sanitizeSvg(`<svg viewBox="0 0 400 300"><text x="200" y="150" text-anchor="middle">Heart</text></svg>`)!.viewBox).toBe("0 0 400 300");
    const left = sanitizeSvg(`<svg viewBox="0 0 400 300"><g font-size="20" text-anchor="end"><text x="60" y="150">Endoplasmic reticulum</text></g></svg>`)!;
    expect(Number(left.viewBox.split(" ")[0])).toBeLessThan(-150);
  });

  test("scopes ids and url references", () => {
    expect(scopeIds("id", "arrow", "p1-")).toBe("p1-arrow");
    expect(scopeIds("marker-end", "url(#arrow)", "p1-")).toBe("url(#p1-arrow)");
    expect(scopeIds("fill", "#fff", "p1-")).toBe("#fff");
  });
});

test.describe("compileExpression", () => {
  const cases: [string, number, number][] = [
    ["x^2 - 3x + 1", 2, -1],
    ["2x", 3, 6],
    ["-x^2", 3, -9],
    ["2^-1", 0, 0.5],
    ["3(x+1)", 1, 6],
    ["2sin(x)", Math.PI / 2, 2],
    ["sin^2(x) + cos^2(x)", 1.234, 1],
    ["sqrt(x+4)", 5, 3],
    ["y = x² − 1", 3, 8],
    ["f(x) = 1/x", 4, 0.25],
    ["e^x", 1, Math.E],
    ["exp(x)", 0, 1],
    ["2pi x", 1, 2 * Math.PI],
    ["abs(x) * ln(e)", -3, 3],
    ["log(100x)", 10, 3],
  ];
  for (const [src, x, want] of cases) {
    test(`${src} at x=${x}`, () => {
      expect(compileExpression(src)(x)).toBeCloseTo(want, 9);
    });
  }

  test("rejects code and nonsense", () => {
    for (const bad of ["alert(1)", "x;", "constructor", "x +", "(x", "x)", "process.exit()", "[].map"]) {
      expect(() => compileExpression(bad), bad).toThrow();
    }
  });
});

test.describe("layoutPlot", () => {
  test("lays out a parabola with points, ticks and axes", () => {
    const plot = layoutPlot(
      JSON.stringify({ x: [-4, 4], functions: [{ expr: "x^2-1", label: "y = x² − 1" }], points: [{ x: 1, y: 0, label: "(1, 0)" }] }),
    )!;
    expect(plot.curves).toHaveLength(1);
    expect(plot.curves[0].d.startsWith("M")).toBe(true);
    expect(plot.curves[0].d.match(/M/g)).toHaveLength(1);
    expect(plot.points).toHaveLength(1);
    expect(plot.xTicks.map((t) => t.label)).toContain("0");
    expect(plot.xTicks.map((t) => t.label)).toContain("−4");
    expect(plot.xAxisY).toBeLessThan(plot.area.bottom);
  });

  test("lifts the pen at asymptotes", () => {
    const plot = layoutPlot(JSON.stringify({ x: [-3, 3], y: [-5, 5], functions: [{ expr: "1/x" }] }))!;
    expect(plot.curves[0].d.match(/M/g)!.length).toBeGreaterThanOrEqual(2);
    const tan = layoutPlot(JSON.stringify({ x: [-6, 6], functions: [{ expr: "tan(x)" }] }))!;
    expect(tan.curves[0].d.match(/M/g)!.length).toBeGreaterThanOrEqual(4);
  });

  test("rejects invalid specs", () => {
    expect(layoutPlot("not json")).toBeNull();
    expect(layoutPlot(JSON.stringify({ x: [3, 1], functions: [{ expr: "x" }] }))).toBeNull();
    expect(layoutPlot(JSON.stringify({ x: [0, 1] }))).toBeNull();
    expect(layoutPlot(JSON.stringify({ x: [0, 1], functions: [{ expr: "alert(1)" }] }))).toBeNull();
  });
});

test.describe("streaming figures", () => {
  test("hides a half-written figure behind a placeholder", () => {
    const md = "Here is the cell:\n\n```svg\n<svg viewBox='0 0 10 10'><rect";
    expect(hideOpenFigure(md)).toBe("Here is the cell:\n\n```" + PENDING_LANG + "\n```");
  });

  test("leaves finished figures and other code alone", () => {
    const done = "Look:\n```svg\n<svg/>\n```\nMore text";
    expect(hideOpenFigure(done)).toBe(done);
    const code = "```python\nprint(1)";
    expect(hideOpenFigure(code)).toBe(code);
  });

  test("previews leave out figure source", () => {
    const md = "The nucleus holds DNA.\n\n```svg\n<svg viewBox='0 0 1 1'><text>Nucleus</text></svg>\n```\n\nIt controls the cell.";
    expect(stripFigures(md)).not.toContain("<svg");
    expect(plainPreview(md)).toBe("The nucleus holds DNA. It controls the cell.");
  });
});
