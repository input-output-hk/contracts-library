// @ts-check
import path from "node:path";
import { fileURLToPath } from "node:url";

import { unified } from "@astrojs/markdown-remark";
import starlight from "@astrojs/starlight";
import svelte from "@astrojs/svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

import aikenGrammar from "./src/assets/grammars/aiken.tmLanguage.json";
import { docRouteMap, REPO_BRANCH, REPO_URL } from "./src/lib/manifest.ts";
import { remarkCanonicalUsage } from "./src/lib/remark-canonical-usage.ts";
import { remarkMermaid } from "./src/lib/remark-mermaid.ts";
import { remarkRewriteLinks } from "./src/lib/remark-rewrite-links.ts";
import { remarkTabs } from "./src/lib/remark-tabs.ts";
import { BASE, SITE } from "./src/lib/site.ts";

const repoRoot = path.resolve(
  fileURLToPath(new URL(".", import.meta.url)),
  "..",
);

// https://astro.build/config
export default defineConfig({
  site: SITE,
  base: BASE,
  // Pages serves `<route>/index.html` and redirects `<route>` to `<route>/`,
  // so every page URL is generated with the slash. See src/lib/site.ts.
  trailingSlash: "always",
  integrations: [
    starlight({
      title: "ContractsLibrary",
      routeMiddleware: "./src/route-data.ts",
      // The alwaystrue mark, as served at https://alwaystrue.io/favicon.ico.
      favicon: "/favicon.ico",
      description:
        "Standardized, reusable smart contracts for Cardano: on-chain, off-chain, and formally specified.",
      customCss: [
        "@fontsource-variable/inter",
        "@fontsource-variable/roboto-mono",
        "./src/styles/global.css",
      ],
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: REPO_URL,
        },
      ],
      components: {
        Head: "./src/components/overrides/Head.astro",
        Header: "./src/components/overrides/Header.astro",
        Footer: "./src/components/overrides/Footer.astro",
      },
      sidebar: [
        {
          label: "Get started",
          items: [
            { label: "Cardano in 15 minutes", link: "/get-started/cardano" },
            { label: "Install & setup", link: "/get-started/install" },
          ],
        },
        {
          label: "Contracts",
          items: [
            { label: "Catalog", link: "/contracts" },
            {
              label: "Settings",
              items: [
                { label: "Overview", link: "/contracts/settings" },
                {
                  label: "Transactions",
                  link: "/contracts/settings/transactions",
                },
                {
                  label: "Specification & usage",
                  link: "/contracts/settings/guide",
                },
              ],
            },
            {
              label: "Upgradeability",
              items: [
                { label: "Overview", link: "/contracts/upgradeability" },
                {
                  label: "Transactions",
                  link: "/contracts/upgradeability/transactions",
                },
                {
                  label: "Specification & usage",
                  link: "/contracts/upgradeability/guide",
                },
              ],
            },
            {
              label: "Linear Vesting",
              items: [
                { label: "Overview", link: "/contracts/vesting" },
                {
                  label: "Transactions",
                  link: "/contracts/vesting/transactions",
                },
                {
                  label: "Specification & usage",
                  link: "/contracts/vesting/guide",
                },
              ],
            },
            {
              label: "DAO",
              items: [
                { label: "Overview", link: "/contracts/dao" },
                { label: "Transactions", link: "/contracts/dao/transactions" },
                {
                  label: "Specification & usage",
                  link: "/contracts/dao/guide",
                },
              ],
            },
            {
              label: "Smart Wallet",
              items: [
                { label: "Overview", link: "/contracts/smart-wallet" },
                {
                  label: "Transactions",
                  link: "/contracts/smart-wallet/transactions",
                },
                {
                  label: "Specification & usage",
                  link: "/contracts/smart-wallet/guide",
                },
              ],
            },
            {
              label: "Event-Triggered Assets",
              items: [
                {
                  label: "Overview",
                  link: "/contracts/event-triggered-assets",
                },
                {
                  label: "Transactions",
                  link: "/contracts/event-triggered-assets/transactions",
                },
                {
                  label: "Specification & usage",
                  link: "/contracts/event-triggered-assets/guide",
                },
              ],
            },
          ],
        },
        {
          label: "Project",
          items: [
            { label: "Architecture", link: "/project/architecture" },
            { label: "GitHub", link: REPO_URL, attrs: { target: "_blank" } },
          ],
        },
      ],
      expressiveCode: {
        themes: ["starlight-dark"],
        useStarlightDarkModeSwitch: false,
        // One source line per rendered line; long lines scroll horizontally.
        defaultProps: { wrap: false },
        styleOverrides: {
          borderColor: "var(--color-line)",
          codeBackground: "var(--diagram-canvas)",
          frames: {
            editorActiveTabBackground: "var(--diagram-canvas)",
            terminalBackground: "var(--diagram-canvas)",
            terminalTitlebarBackground: "var(--color-ink-raised)",
            editorTabBarBackground: "var(--color-ink-raised)",
            frameBoxShadowCssValue: "none",
          },
        },
        shiki: {
          // Vendored so Aiken samples in the specs are highlighted. Shiki looks
          // languages up by `name`, and the upstream grammar capitalises it.
          langs: [{ ...aikenGrammar, name: "aiken" }],
          // `docs/dao/spec.md` fences its formal notation as ```math; render it
          // as plain text rather than warn on an unknown language.
          langAlias: { math: "text" },
        },
      },
    }),
    // Only used by the transaction diagrams; the rest of the site is Astro/MDX.
    svelte(),
  ],
  markdown: {
    processor: unified({
      remarkPlugins: [
        // Runs first so the embedded document's headings exist before
        // Starlight builds the table of contents, and so its relative links
        // are resolved against `docs/` rather than the page.
        remarkCanonicalUsage({
          repoRoot,
          routes: docRouteMap(),
          repoUrl: REPO_URL,
          branch: REPO_BRANCH,
        }),
        remarkMermaid,
        remarkTabs,
        remarkRewriteLinks({
          repoRoot,
          routes: docRouteMap(),
          repoUrl: REPO_URL,
          branch: REPO_BRANCH,
        }),
      ],
    }),
  },
  vite: {
    plugins: [tailwindcss()],
    // The vendored tx-diagram-ui ships raw .svelte/.ts source (no dist build),
    // so it must be compiled by our pipeline instead of pre-bundled by esbuild.
    optimizeDeps: { exclude: ["tx-diagram-ui"] },
    ssr: { noExternal: ["tx-diagram-ui"] },
  },
});
