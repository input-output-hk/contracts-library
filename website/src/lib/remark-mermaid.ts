/**
 * Turns ```mermaid fences into `<pre class="mermaid">` so they reach the page
 * as diagram source instead of a highlighted code block. `DocEnhancements.astro`
 * renders them in the browser.
 *
 * The node is rewritten before Expressive Code runs: it only picks up
 * `<pre><code>`, so a bare `<pre>` with text passes through untouched.
 */

import type { Root } from "mdast";

type MdNode = {
  type: string;
  lang?: string | null;
  value?: string;
  children?: MdNode[];
  data?: Record<string, unknown>;
};

export function remarkMermaid() {
  const visit = (node: MdNode) => {
    if (node.type === "code" && node.lang === "mermaid") {
      const source = node.value ?? "";
      node.type = "mermaid";
      node.data = {
        hName: "pre",
        hProperties: { className: ["mermaid"] },
        hChildren: [{ type: "text", value: source }],
      };
      return;
    }
    node.children?.forEach(visit);
  };
  return (tree: Root) => visit(tree as MdNode);
}
