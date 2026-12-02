#!/usr/bin/env node
/**
 * `prepack` hook: copy the repository LICENSE into the package folder so the
 * tarball ships it. The copy is gitignored; the root LICENSE stays the single
 * source of truth.
 */

import { copyFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const libDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
copyFileSync(
  join(libDir, "..", "..", "..", "LICENSE"),
  join(libDir, "LICENSE"),
);
