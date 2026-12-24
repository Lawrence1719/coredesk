import { execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

process.chdir(fileURLToPath(new URL("../", import.meta.url)))
if (!existsSync(".env")) {
  const template = readFileSync(".env.example", "utf8")
  const local = template.replace(
    /^BETTER_AUTH_SECRET=$/m,
    () => "BETTER_AUTH_SECRET=" + randomBytes(32).toString("hex"),
  )
  writeFileSync(".env", local, { flag: "wx", mode: 0o600 })
}
process.loadEnvFile(".env")

// Do not let a shell override or a connection-string option redirect local migrations.
if (!URL.canParse(process.env.DATABASE_URL))
  throw new Error("Check DATABASE_URL in your shell and .env.")
const url = new URL(process.env.DATABASE_URL)
if (
  !["postgres:", "postgresql:"].includes(url.protocol) ||
  !["localhost", "127.0.0.1"].includes(url.hostname) ||
  (url.port && url.port !== "5432") ||
  url.pathname !== "/templates" ||
  url.username !== "templates" ||
  url.search ||
  url.hash
) {
  throw new Error(
    "dev:orb requires the local templates database on localhost:5432. Check DATABASE_URL in your shell and .env.",
  )
}
if (
  !process.env.BETTER_AUTH_SECRET ||
  process.env.BETTER_AUTH_SECRET.length < 32 ||
  !/^http:\/\/localhost:3000\/?$/.test(process.env.BETTER_AUTH_URL ?? "")
) {
  throw new Error(
    "Set BETTER_AUTH_URL=http://localhost:3000 and a 32+ character BETTER_AUTH_SECRET in .env.",
  )
}
url.hostname = "127.0.0.1"
process.env.DATABASE_URL = url.href

function run(command, ...args) {
  try {
    execFileSync(command, args, { stdio: "inherit" })
  } catch (error) {
    if (error.code === "ENOENT") console.error("Command not found:", command)
    process.exit(error.status ?? 1)
  }
}

run(
  "docker",
  "--context",
  "orbstack",
  "compose",
  "-f",
  "docker-compose.yml",
  "up",
  "-d",
  "--wait",
  "postgres",
)
run("pnpm", "--filter", "@templates/db", "db:migrate")
run("pnpm", "--filter", "@templates/starter", "dev", "--hostname", "127.0.0.1", "--port", "3000")
