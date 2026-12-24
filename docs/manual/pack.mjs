// Make a self-contained, offline edition from the same source as the manual.
import { mkdir, readFile, writeFile } from "node:fs/promises"

const here = (name) => new URL(name, import.meta.url)
const read = (name) => readFile(here(name), "utf8")
let html = await read("index.html")
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
const targets = new Set(ids)
if (ids.length !== targets.size) throw new Error("Duplicate HTML id")
for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) {
  if (!targets.has(id)) throw new Error("Missing topic: " + id)
}

const images = new Set([...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]))
for (const src of images) {
  if (!/^\.\.\/design\/desk\/[\w-]+\.png$/.test(src)) throw new Error("Unexpected asset: " + src)
  const data = await readFile(here(src), "base64")
  // Keep one copy of each image. The dialog reads it from the img element.
  html = html
    .replaceAll('href="' + src + '"', 'href="#content"')
    .replaceAll('src="' + src + '"', 'src="data:image/png;base64,' + data + '"')
}
const style = await read("manual.css")
const script = await read("manual.js")
html = html
  .replace('<link rel="stylesheet" href="manual.css">', () => "<style>" + style + "</style>")
  .replace('<script src="manual.js" defer></script>', "")
  .replace("</body>", () => "<script>" + script + "</script>\n</body>")
if (/(?:src|href)="(?!#|data:)/.test(html)) throw new Error("Unbundled reference in manual")

const path = "dist/Desk-Manual.html"
await mkdir(here("dist/"), { recursive: true })
await writeFile(here(path), html)
console.log(path + ": " + html.match(/<article /g).length + " chapters, " + images.size + " images")
