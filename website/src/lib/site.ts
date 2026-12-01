/**
 * Where the site is published.
 *
 * GitHub Pages serves a project site under the repository name, so every
 * internal URL carries the `/contracts-library` prefix. Starlight prefixes its
 * own navigation; everything we emit ourselves (components, rewritten Markdown
 * links, the Markdown twins, llms.txt) goes through `withBase()`.
 *
 * `scripts/check-llms.mjs` repeats these two values; keep them in sync.
 */

export const SITE = "https://input-output-hk.github.io";
export const BASE = "/contracts-library";

/** Absolute URL of the site root, without a trailing slash. */
export const SITE_URL = `${SITE}${BASE}`;

/**
 * Turn a root-absolute site path (`/contracts`) into the URL to link to
 * (`/contracts-library/contracts/`). Anything else (relative,
 * protocol-relative, external, a bare fragment) is returned as is.
 *
 * Page routes get a trailing slash: Pages serves each page from
 * `<route>/index.html` and answers the slashless URL with a 301, so linking to
 * the slashed form saves a round trip on every click. Files (`/llms.txt`,
 * `/project/architecture.md`) keep their name. Idempotent.
 */
export function withBase(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) return path;

  const split = path.search(/[?#]/);
  let pathname = split === -1 ? path : path.slice(0, split);
  const suffix = split === -1 ? "" : path.slice(split);

  if (pathname !== BASE && !pathname.startsWith(`${BASE}/`)) {
    pathname = `${BASE}${pathname}`;
  }
  const lastSegment = pathname.slice(pathname.lastIndexOf("/") + 1);
  if (!pathname.endsWith("/") && !lastSegment.includes(".")) pathname += "/";

  return `${pathname}${suffix}`;
}

/** Inverse of `withBase()`: the route as the manifest names it. */
export function stripBase(path: string): string {
  const route = path.startsWith(`${BASE}/`) ? path.slice(BASE.length) : path;
  return route === BASE || route === "/" ? "/" : route.replace(/\/$/, "");
}
