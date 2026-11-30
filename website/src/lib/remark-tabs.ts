/**
 * Groups top-level sections of a Markdown document into tabs, driven by HTML
 * comments that GitHub does not render:
 *
 *     <!-- tab: MeshJS -->
 *     ## Off-chain usage: MeshJS builders
 *     ...
 *     <!-- tab: Tx3 -->
 *     ## Off-chain usage: Tx3 client
 *     ...
 *     <!-- /tabs -->
 *
 * Each `tab:` marker opens a panel that runs until the next marker; `/tabs`
 * closes the group. The canonical documents therefore read as plain sections
 * on GitHub and as tabs on the website. `DocEnhancements.astro` wires up the
 * switching.
 */

import type { Root } from "mdast";

type MdNode = {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: Record<string, unknown>;
};

const TAB = /^<!--\s*tab:\s*(.+?)\s*-->$/;
const END = /^<!--\s*\/tabs\s*-->$/;

const slug = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const element = (
  tagName: string,
  properties: Record<string, unknown>,
  children: MdNode[],
): MdNode => ({
  type: "tabsElement",
  children,
  data: { hName: tagName, hProperties: properties },
});

export function remarkTabs() {
  return (root: Root, file: { path?: string }) => {
    const tree = root as MdNode;
    const children = tree.children ?? [];
    const out: MdNode[] = [];
    let group: { label: string; nodes: MdNode[] }[] | undefined;
    let groupIndex = 0;

    const close = () => {
      if (!group) return;
      const id = `tabs-${groupIndex++}`;
      const tabs = group.map(({ label }, i) =>
        element(
          "button",
          {
            type: "button",
            role: "tab",
            id: `${id}-tab-${slug(label)}`,
            ariaControls: `${id}-panel-${slug(label)}`,
            ariaSelected: i === 0 ? "true" : "false",
            tabIndex: i === 0 ? 0 : -1,
            dataTab: label,
          },
          [{ type: "text", value: label }],
        ),
      );
      const panels = group.map(({ label, nodes }, i) =>
        element(
          "div",
          {
            role: "tabpanel",
            id: `${id}-panel-${slug(label)}`,
            ariaLabelledby: `${id}-tab-${slug(label)}`,
            dataTab: label,
            hidden: i !== 0,
          },
          nodes,
        ),
      );
      out.push(
        element("div", { className: ["doc-tabs"] }, [
          element(
            "div",
            {
              className: ["doc-tabs-list", "not-content"],
              role: "tablist",
              ariaLabel: group.map((g) => g.label).join(" or "),
            },
            tabs,
          ),
          ...panels,
        ]),
      );
      group = undefined;
    };

    for (const node of children) {
      const marker = node.type === "html" ? node.value?.trim() : undefined;
      const tab = marker?.match(TAB);
      if (tab) {
        group ??= [];
        group.push({ label: tab[1], nodes: [] });
        continue;
      }
      if (marker && END.test(marker)) {
        close();
        continue;
      }
      if (group) group[group.length - 1].nodes.push(node);
      else out.push(node);
    }

    if (group) {
      throw new Error(
        `${file.path ?? "Markdown"}: a <!-- tab: ... --> group is missing its closing <!-- /tabs -->.`,
      );
    }
    tree.children = out;
  };
}
