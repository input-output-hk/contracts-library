/**
 * Inlines a canonical document from the repository's `docs/` folder into an MDX
 * page, at build time.
 *
 * A guide page writes `<CanonicalUsage file="settings/usage.md" />`; this plugin
 * replaces that element with the parsed document before Starlight collects
 * headings. The embedded sections therefore become part of the page: the
 * table of contents lists them, anchors resolve, and search finds them. Splicing
 * the tree at the remark stage is what makes that work; rendering the document
 * later from a component would leave its headings invisible to Starlight.
 *
 * The included tree gets the same transforms as a page of its own: Mermaid
 * fences become diagrams, `<!-- tab: ... -->` groups become tabs, and relative
 * links are resolved against the document's real location in `docs/`.
 *
 * Sections the guide page already covers elsewhere — the hand-written Contents
 * list, the lifecycle diagram and the roles table — are dropped here rather than
 * from the document, so `docs/` stays complete for GitHub readers.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { VFile } from "vfile";

import { remarkMermaid } from "./remark-mermaid";
import {
  type RepoLinkOptions,
  remarkRewriteLinks,
} from "./remark-rewrite-links";
import { remarkTabs } from "./remark-tabs";

type MdNode = {
  type: string;
  name?: string;
  value?: string;
  depth?: number;
  attributes?: { type: string; name?: string; value?: unknown }[];
  children?: MdNode[];
  data?: Record<string, unknown>;
};

export interface CanonicalUsageOptions extends RepoLinkOptions {
  /** Repository root, so `docs/` can be resolved. */
  repoRoot: string;
}

const COMPONENT = "CanonicalUsage";

/**
 * Second-level sections that the guide page already covers, kept in the
 * canonical document because they are useful on GitHub: the overview has the
 * lifecycle diagram, the summary has the roles table, and the page's own table
 * of contents replaces the hand-written Contents list.
 *
 * Compared against the exact heading text, so the tabbed sections named
 * "Proposal lifecycle (MeshJS)" and "Proposal lifecycle (Tx3)" are untouched.
 */
const SKIPPED_SECTIONS = new Set([
  "contents",
  "lifecycle",
  "proposal lifecycle",
  "roles",
]);

/** Plain text of a heading, from its own and its inline children's values. */
function headingText(node: MdNode): string | undefined {
  if (node.type !== "heading") return undefined;
  const collect = (child: MdNode): string =>
    (child.value ?? "") + (child.children ?? []).map(collect).join("");
  return (node.children ?? []).map(collect).join("").trim().toLowerCase();
}

/** Drop the sections the guide page already covers elsewhere. */
function withoutDuplicatedSections(nodes: MdNode[]): MdNode[] {
  const out: MdNode[] = [];
  let skipping = false;
  for (const node of nodes) {
    const marker = node.type === "html" ? (node.value?.trim() ?? "") : "";
    const opensGroup = /^<!--\s*(?:tab:|[/]tabs)/.test(marker);

    if (node.type === "heading" && node.depth === 2) {
      skipping = SKIPPED_SECTIONS.has(headingText(node) ?? "");
      if (skipping) continue;
    }

    // A tab group never sits inside a skipped section, but stop anyway rather
    // than swallow the markers if a document stops following that shape.
    if (skipping && opensGroup) skipping = false;

    if (!skipping) out.push(node);
  }
  return out;
}

/** Read the `file` prop of a `<CanonicalUsage file="..." />` element. */
function includePath(node: MdNode): string | undefined {
  if (!node.type.startsWith("mdxJsx") || node.name !== COMPONENT) {
    return undefined;
  }
  const attribute = node.attributes?.find(
    (candidate) => candidate.name === "file",
  );
  return typeof attribute?.value === "string" ? attribute.value : undefined;
}

export function remarkCanonicalUsage(options: CanonicalUsageOptions) {
  const { repoRoot } = options;

  // Included documents share the page's transforms, but resolve their links
  // against their own path, not the page's. `remark-gfm` is required here for
  // the same reason the page pipeline has it: CommonMark has no table syntax,
  // so without it a pipe table is parsed as a paragraph of literal text.
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMermaid)
    .use(remarkTabs)
    .use(remarkRewriteLinks(options));

  const sources = new Map<string, Promise<string>>();

  const read = (file: string) => {
    let source = sources.get(file);
    if (!source) {
      source = readFile(file, "utf8");
      sources.set(file, source);
    }
    return source;
  };

  const include = async (relative: string): Promise<MdNode[]> => {
    const file = path.join(repoRoot, "docs", relative);
    const source = await read(file).catch((cause: unknown) => {
      throw new Error(
        `CanonicalUsage cannot read docs/${relative}: ${String(cause)}`,
      );
    });

    const parsed = processor.parse(source) as MdNode;
    await processor.run(parsed, new VFile({ path: file, value: source }));
    return withoutDuplicatedSections(parsed.children ?? []);
  };

  const walk = async (node: MdNode) => {
    if (!node.children) return;
    const out: MdNode[] = [];
    for (const child of node.children) {
      const relative = includePath(child);
      if (relative) {
        out.push(...(await include(relative)));
        continue;
      }
      await walk(child);
      out.push(child);
    }
    node.children = out;
  };

  return () => async (tree: Root) => {
    await walk(tree as unknown as MdNode);
  };
}
