import { readFileSync } from "node:fs"

const { preset, modules } = JSON.parse(
  readFileSync(new URL("./installation.json", import.meta.url), "utf8"),
)
if (
  process.env.TEMPLATES_MODULES !== undefined ||
  (process.env.TEMPLATES_PRESET !== undefined && process.env.TEMPLATES_PRESET !== preset)
)
  throw new Error("Use the generated installation without overriding its module selection.")
process.env.TEMPLATES_PRESET = preset
const { installedModules } = await import("@templates/features")
if (
  modules.length !== installedModules.length ||
  !modules.every((k) => installedModules.includes(k))
)
  throw new Error("Load services.mjs before importing any module services.")
if (preset === "shop") await import("./stock-connector.ts")
export const inventory = modules.includes("inventory")
  ? await import("@templates/inventory")
  : undefined
export const pos = modules.includes("pos") ? await import("@templates/pos") : undefined
export const { db } = await import("@templates/db")
