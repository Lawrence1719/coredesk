import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import type { NextConfig } from "next"

// One .env at the repo root is shared by the app and the db tooling.
if (existsSync("../../.env")) process.loadEnvFile("../../.env")

// Include only the manual and its published screenshots in the serverless route.
const manual = readFileSync(join(__dirname, "../../docs/manual/index.html"), "utf8")
const nextConfig: NextConfig = {
  outputFileTracingRoot: join(__dirname, "../.."),
  outputFileTracingIncludes: {
    "/manual": [
      "../../docs/manual/index.html",
      "../../docs/manual/manual.css",
      "../../docs/manual/manual.js",
      ...Array.from(
        manual.matchAll(/src="\.\.\/design\/desk\/([\w-]+\.png)"/g),
        ([, name]) => "../../docs/design/desk/" + name,
      ),
    ],
  },
  // Keep the workspace sidebar toggle reachable in development.
  devIndicators: { position: "bottom-right" },
  // Load ExcelJS in Node so unzipper's unused S3 adapter isn't bundled.
  serverExternalPackages: ["exceljs"],
  // Workspace packages ship TypeScript source, so Next compiles them.
  transpilePackages: [
    "@templates/core",
    "@templates/catalog",
    "@templates/db",
    "@templates/auth",
    "@templates/ui",
    "@templates/shell",
    "@templates/audit",
  ],
}

export default nextConfig
