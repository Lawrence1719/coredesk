import { existsSync } from "node:fs"

import type { NextConfig } from "next"

// One .env at the repo root is shared by the app and the db tooling.
if (existsSync("../../.env")) process.loadEnvFile("../../.env")

const nextConfig: NextConfig = {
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
