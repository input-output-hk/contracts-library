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
 * Prefix a root-absolute path (`/contracts`) with the base path. Anything
 * else (relative, protocol-relative, external, a fragment) is returned as is,
 * and so is a path that already carries the prefix.
 */
export function withBase(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  if (
    path === BASE ||
    path.startsWith(`${BASE}/`) ||
    path.startsWith(`${BASE}#`)
  )
    return path;
  return path === "/" ? BASE : `${BASE}${path}`;
}

/** Inverse of `withBase()`: the route as the manifest names it. */
export function stripBase(path: string): string {
  if (path === BASE) return "/";
  return path.startsWith(`${BASE}/`) ? path.slice(BASE.length) : path;
}
