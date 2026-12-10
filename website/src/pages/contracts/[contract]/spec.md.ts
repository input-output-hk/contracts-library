import type { APIRoute, GetStaticPaths } from "astro";

import { type Contract, contracts } from "../../../lib/manifest";
import { renderMarkdownTwin } from "../../../lib/markdown-twin";

export const prerender = true;

/**
 * `/contracts/<contract>/spec.md`: the canonical specification as plain
 * Markdown, for agents and for anyone who would rather read text than HTML.
 *
 * The specification is not rendered as a page of its own (it is summarized in
 * the guide), so this twin has no HTML counterpart; see `check-llms.mjs`.
 */
export const getStaticPaths: GetStaticPaths = () =>
  contracts.map((contract) => ({
    params: { contract: contract.slug },
    props: { contract },
  }));

export const GET: APIRoute = async ({ props }) => {
  const { contract } = props as { contract: Contract };
  const spec = contract.docs.find((doc) => doc.slug === "spec");

  if (!spec) {
    return new Response(
      `docs/${contract.slug}/spec.md is not in the catalog.`,
      {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      },
    );
  }

  return new Response(await renderMarkdownTwin(spec), {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });
};
