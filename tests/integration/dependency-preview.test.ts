import { afterEach, expect, it, vi } from "vitest"
import config from "../../apps/starter/next.config"

const build = "phase-production-build"
const secrets = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL"] as const

function unconfiguredPreview() {
  vi.stubEnv("VERCEL_ENV", "preview")
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "dependabot/npm_and_yarn/next")
  for (const key of secrets) vi.stubEnv(key, undefined)
}

afterEach(() => {
  vi.unstubAllEnvs()
})

it("uses temporary server settings only when building a secretless Dependabot preview", async () => {
  unconfiguredPreview()
  const preview = config(build)
  expect(preview.env).toBeUndefined()
  expect(process.env.DATABASE_URL).toBe("postgres://build.invalid/coredesk")
  expect(process.env.BETTER_AUTH_SECRET).toHaveLength(64)
  expect(await preview.rewrites?.()).toMatchObject({
    beforeFiles: expect.arrayContaining([{ source: "/", destination: "/dependency-preview" }]),
  })
})

it.each([
  ["phase-production-server", "preview", "dependabot/test"],
  [build, "production", "dependabot/test"],
  [build, "preview", "feature/test"],
])("keeps normal validation for %s / %s / %s", (phase, environment, branch) => {
  unconfiguredPreview()
  vi.stubEnv("VERCEL_ENV", environment)
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", branch)
  expect(config(phase).rewrites).toBeUndefined()
  for (const key of secrets) expect(process.env[key]).toBeUndefined()
})

it.each(secrets)("does not fill in missing settings when %s is supplied", (key) => {
  unconfiguredPreview()
  vi.stubEnv(key, "configured")
  expect(config(build).rewrites).toBeUndefined()
  for (const name of secrets) {
    expect(process.env[name]).toBe(name === key ? "configured" : undefined)
  }
})
