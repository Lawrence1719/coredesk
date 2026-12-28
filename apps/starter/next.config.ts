import { randomBytes } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import type { NextConfig } from "next"
import { PHASE_PRODUCTION_BUILD } from "next/constants"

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
    "@coredesk/core",
    "@coredesk/catalog",
    "@coredesk/db",
    "@coredesk/auth",
    "@coredesk/ui",
    "@coredesk/shell",
    "@coredesk/audit",
  ],
}

export default function config(phase: string): NextConfig {
  // Dependabot has no access to the demo database or its signing secret.
  // A partially configured preview should still fail normal validation.
  if (
    phase !== PHASE_PRODUCTION_BUILD ||
    process.env.VERCEL_ENV !== "preview" ||
    !process.env.VERCEL_GIT_COMMIT_REF?.startsWith("dependabot/") ||
    process.env.DATABASE_URL !== undefined ||
    process.env.BETTER_AUTH_SECRET !== undefined ||
    process.env.BETTER_AUTH_URL !== undefined
  ) {
    return nextConfig
  }

  // Next imports server modules to collect route data. These values live only
  // in the build process, never in nextConfig.env or the deployed functions.
  process.env.DATABASE_URL = "postgres://build.invalid/coredesk"
  process.env.BETTER_AUTH_URL = "https://build.invalid"
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("hex")
  console.info("Building a dependency preview without database or sign-in access.")

  return {
    ...nextConfig,
    async rewrites() {
      return {
        beforeFiles: [
          // Don't serve a successful HTML response for API calls or downloads.
          {
            source: "/((?!_next/|icon[.]svg$|not-found[.]svg$|favicon[.]ico$).+)",
            destination: "/404",
          },
          { source: "/", destination: "/dependency-preview" },
        ],
        afterFiles: [],
        fallback: [],
      }
    },
  }
}
