import type { Element, ElementContent } from "hast";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { FigurePending, PlotFigure, SvgFigure } from "@/components/common/figure";
import { hideOpenFigure, PENDING_LANG } from "@/lib/figures/blocks";
import { cn } from "@/lib/utils";

function textContent(nodes: ElementContent[]): string {
  return nodes.map((n) => (n.type === "text" ? n.value : n.type === "element" ? textContent(n.children) : "")).join("");
}

/** The language and source of a fenced code block (`<pre><code class="language-x">`). */
function codeBlock(pre: Element | undefined) {
  const code = pre?.children.find((c): c is Element => c.type === "element" && c.tagName === "code");
  if (!code) return null;
  const classes = code.properties?.className;
  const lang = (Array.isArray(classes) ? classes : [])
    .map(String)
    .find((c) => c.startsWith("language-"))
    ?.slice(9)
    .toLowerCase();
  return { lang, source: textContent(code.children) };
}

/**
 * Renders AI-written Markdown with KaTeX maths. Raw HTML is not allowed
 * (react-markdown escapes it by default), so model output cannot inject markup.
 * ```svg and ```plot blocks become figures (sanitised; see `lib/figures`).
 */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("md-content", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore" }]]}
        components={{
          a: ({ children }) => <span className="font-semibold">{children}</span>,
          img: () => null,
          pre: ({ node, children }) => {
            const block = codeBlock(node);
            if (block?.lang === "svg") return <SvgFigure source={block.source} />;
            if (block?.lang === "plot") return <PlotFigure source={block.source} />;
            if (block?.lang === PENDING_LANG) return <FigurePending />;
            return <pre>{children}</pre>;
          },
          table: ({ children }) => (
            <div className="my-4 overflow-x-auto rounded-lg border">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {hideOpenFigure(children)}
      </ReactMarkdown>
    </div>
  );
}
