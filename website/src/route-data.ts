/**
 * Starlight route middleware.
 *
 * Starlight prefixes sidebar links with the base path but renders the splash
 * page's hero actions verbatim, so `link: /contracts` in frontmatter would
 * escape the `/contracts-library` prefix on GitHub Pages.
 */

import { defineRouteMiddleware } from "@astrojs/starlight/route-data";

import { withBase } from "./lib/site";

export const onRequest = defineRouteMiddleware((context) => {
  const actions = context.locals.starlightRoute.entry.data.hero?.actions;
  if (!actions) return;
  for (const action of actions) action.link = withBase(action.link);
});
