import path from "node:path"

import { defineConfig } from "prisma/config"

/**
 * Replaces the `prisma` key in package.json, which reached general availability as a
 * config file in Prisma 6.13 and is deprecated in package.json from 7 onward.
 *
 * The schema path is stated rather than left to the CLI's cwd-relative default, because
 * this package is no longer the process's working directory in every caller. `apps/bot`
 * keeps its own `db:migrate` script — the compose `migration` service invokes it by name
 * against the deployed image — and reaches this schema through an explicit `--schema`.
 */
export default defineConfig({
  schema: path.join("prisma", "schema.prisma"),
})
