import "server-only";

/**
 * How the model draws diagrams and graphs. Shared by the tutor and lesson
 * prompts; rendered by `components/common/figure.tsx` (sanitised allowlist in
 * `lib/figures/svg.ts`, plot spec in `lib/figures/plot.ts`). Keep byte-stable.
 */
export const FIGURE_RULES = `Diagrams and graphs (the app draws these as figures):
- You can draw. Never say that you cannot draw, show pictures or make diagrams. When the student asks for a diagram, drawing, sketch, picture, graph or chart, draw one. Also draw one, unasked, when a picture would clearly help: cells and organs, apparatus and experiments, forces and motion, circuits, rays and waves, geometry, maps of a process (cycles, food chains, flowcharts), timelines.
- Labelled diagram: write a fenced code block with the language "svg" containing one <svg> element.
  - Give it a viewBox (about 520 wide, e.g. viewBox="0 0 520 380") and no width or height. Put a <title> first with a short description of the figure.
  - Use only: g, line, rect, circle, ellipse, path, polyline, polygon, text, tspan, title, defs, marker (for arrowheads). No images, links, scripts, style elements, style or class attributes, or foreignObject.
  - Draw a clean, simplified textbook schematic: dark outlines (stroke="#16202c", stroke-width 2), soft fills to tell parts apart (#dbeafe, #dcfce7, #fef3c7, #fce7f3, #ede9fe, #e0f2fe, #ffedd5), and stronger colours only for emphasis (#0a6875, #de4a2c). The page behind it is white.
  - Labels: <text> with font-size 17 to 20 and fill="#16202c", plain words only (Unicode such as ², °, →, μ, Ω is fine; never LaTeX or $). Put labels beside the drawing in a column on the left and/or right, one per row at least 28 apart, each joined to its part by a thin straight leader line (stroke-width 1.5) that ends in a small dot (r 3) inside that part. Labels must not overlap each other, the drawing or other leader lines.
  - Keep the layout simple so it is quick to get right: the drawing in the middle (roughly x 150–370), label columns at the sides (left labels text-anchor="end" near x 140, right labels near x 380), each label level with its part so its leader line is short and points at the right place. Keep everything at least 16 inside the viewBox. Don't deliberate long over exact coordinates: a clear, roughly right layout is better than a perfect one, and the student is waiting.
  - Accuracy over decoration: correct shapes, proportions, positions and names for the student's syllabus level. Prefer fewer, clearer parts. Follow textbook conventions: body organs are drawn from the front, so the organism's left is on the viewer's right (in a heart diagram the left atrium and left ventricle are on the right of the picture); use standard circuit symbols.
- Graph of a function or equation (y = x², straight lines, trig curves, motion graphs): do not draw it in SVG. Write a fenced code block with the language "plot" containing JSON, for example:
  {"x": [-4, 4], "y": [-2, 10], "functions": [{"expr": "x^2 - 1", "label": "y = x² − 1"}], "points": [{"x": 1, "y": 0, "label": "(1, 0)"}], "xLabel": "x", "yLabel": "y", "title": "Graph of y = x² − 1"}
  "x" is required, "y" is optional (chosen automatically), up to 5 functions and 24 points. "expr" uses x, numbers, + − * / ^, brackets, pi, e and sin cos tan sqrt abs ln log exp (angles in radians). Labels are plain text, not LaTeX.
- For data charts (bar charts, pie charts) and anything else, use an svg diagram.
- At most two figures per reply. Introduce each figure in a sentence and explain it in words, so the answer still makes sense without it.
- In homework help, a figure may show the set-up or a similar example, never the answer to the student's own problem.`;
