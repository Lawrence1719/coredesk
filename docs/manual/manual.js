// Articles are the source of the navigation, section links and offline search index.
const byId = (id) => document.getElementById(id)
const all = (selector, root = document) => Array.from(root.querySelectorAll(selector))
const articles = all("article")
const chapters = byId("chapters")
const outline = byId("outline")
const menu = byId("menu")
const content = byId("content")
const pager = byId("pager")
const search = byId("search")
const term = byId("term")
const results = byId("results")
const zoom = byId("zoom")
const normalize = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
function element(tag, text) {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}
function link(id, text) {
  const el = element("a", text)
  el.href = "#" + id
  return el
}

const index = []
let group
for (const article of articles) {
  const { nav, group: category, keys } = article.dataset
  if (group !== category) {
    group = category
    chapters.append(element("h2", group))
  }
  chapters.append(link(article.id, nav))
  let section
  for (const part of article.children) {
    if (part.matches("h1, h2")) {
      if (part.matches("h2"))
        part.id = article.id + "--" + normalize(part.textContent).replaceAll(" ", "-")
      section = { id: part.id || article.id, heading: part.textContent, lines: [] }
      index.push({
        article,
        section,
        title: normalize(nav + " " + part.textContent),
        keys: normalize(keys + " " + group),
      })
    } else {
      const lines = part.matches("ol,ul,table") ? all("li,tr", part) : [part]
      for (const line of lines) {
        section.lines.push(
          line.matches("tr")
            ? Array.from(line.cells, (c) => c.textContent).join(" — ")
            : line.textContent,
        )
      }
    }
  }
}

for (const item of index) item.body = normalize(item.section.lines.join(" "))
const navLinks = all("a", chapters)
const mobile = matchMedia("(max-width: 780px)")
function toggleMenu(open) {
  menu.setAttribute("aria-expanded", String(open))
  chapters.classList.toggle("open", open)
  content.inert = open
}
menu.onclick = () => {
  const open = !chapters.classList.contains("open")
  toggleMenu(open)
  if (open) chapters.querySelector("[aria-current]").focus()
}
mobile.onchange = () => toggleMenu(false)
let headings = []
function updateOutline() {
  const current = headings.filter((h) => h.getBoundingClientRect().top <= 120).pop()
  for (const a of all("a", outline)) {
    if (current && a.hash === "#" + current.id) a.setAttribute("aria-current", "location")
    else a.removeAttribute("aria-current")
  }
}
function showPage(focus = true) {
  const hash = location.hash.slice(1)
  const article = articles.find((a) => a.id === hash.split("--")[0]) || articles[0]
  const n = articles.indexOf(article)
  toggleMenu(false)
  for (const [i, item] of articles.entries()) {
    item.hidden = n !== i
    if (n === i) navLinks[i].setAttribute("aria-current", "page")
    else navLinks[i].removeAttribute("aria-current")
  }
  const active = navLinks[n]
  const y = active.offsetTop - chapters.scrollTop
  if (y < 0 || y + active.offsetHeight > chapters.clientHeight)
    chapters.scrollTop = active.offsetTop - chapters.clientHeight / 3
  byId("crumb").textContent = article.dataset.group
  document.title = article.querySelector("h1").textContent + (n ? " · CoreDesk Manual" : "")
  headings = all("h2", article)
  outline.replaceChildren(
    element("h2", "On this page"),
    ...headings.map((h) => link(h.id, h.textContent)),
  )
  pager.replaceChildren()
  for (const [other, label] of [
    [articles[n - 1], "← Previous"],
    [articles[n + 1], "Next →"],
  ]) {
    if (!other) continue
    const a = link(other.id, other.dataset.nav)
    if (other === articles[n + 1]) a.className = "next"
    a.prepend(element("small", label))
    pager.append(a)
  }
  const target = headings.find((h) => h.id === hash)
  if (focus) {
    const el = target || content
    el.tabIndex = -1
    el.focus({ preventScroll: true })
  }
  if (target) target.scrollIntoView()
  else window.scrollTo(0, 0)
  updateOutline()
}
window.addEventListener("hashchange", () => showPage())
window.addEventListener("scroll", updateOutline, { passive: true })
document.addEventListener("click", (event) => {
  const a = event.target.closest("a")
  if (!a?.hash) return
  if (a.classList.contains("skip")) {
    event.preventDefault()
    toggleMenu(false)
    content.focus()
    window.scrollTo(0, 0)
  } else if (a.hash === location.hash) {
    event.preventDefault()
    showPage()
  }
})

function findMatches() {
  const query = normalize(term.value)
  const terms = query.split(" ")
  const matches = new Map()
  for (const { article, section, title, keys, body } of index) {
    const score = terms.reduce(
      (sum, word) =>
        sum +
        (title.includes(word) ? 9 : keys.includes(word) ? 4 : body.includes(word) ? 1 : -Infinity),
      0,
    )
    if (!Number.isFinite(score)) continue
    const rank = score + (title.includes(query) ? 10 : 0) + (body.includes(query) ? 2 : 0)
    if ((matches.get(article)?.rank ?? -1) >= rank) continue
    const excerpt =
      section.lines.find((line) => terms.every((word) => normalize(line).includes(word))) ||
      section.lines[0]
    matches.set(article, { rank, article, section, excerpt })
  }
  const visible = query
    ? [...matches.values()].sort((a, b) => b.rank - a.rank)
    : [...matches.values()].filter((m) =>
        ["shop", "roles", "approvals", "refunds", "payroll", "launch"].includes(m.article.id),
      )
  byId("status").textContent = query
    ? visible.length
      ? visible.length + " matching topic" + (visible.length === 1 ? "" : "s")
      : "No matching topics. Try “shift”, “leave” or “invoice”."
    : "Common tasks"
  results.replaceChildren()
  for (const { article, section, excerpt } of visible) {
    const a = link(section.id, "")
    a.append(
      element("small", article.dataset.group + " / " + article.dataset.nav),
      element("strong", section.heading),
      element("span", excerpt),
    )
    a.onclick = () => search.close()
    results.append(a)
  }
  results.scrollTop = 0
}
function openSearch() {
  toggleMenu(false)
  term.value = ""
  findMatches()
  search.showModal()
  term.focus()
}
byId("find").onclick = openSearch
byId("print-page").onclick = () => window.print()
term.oninput = findMatches
search.querySelector("button").onclick = () => search.close()
search.onkeydown = (event) => {
  if (event.key === "Enter" && event.target === term) {
    event.preventDefault()
    results.firstElementChild?.click()
  }
  if (["ArrowDown", "ArrowUp"].includes(event.key)) {
    event.preventDefault()
    const nodes = [term, ...results.children]
    const next = nodes.indexOf(document.activeElement) + (event.key === "ArrowDown" ? 1 : -1)
    nodes[(next + nodes.length) % nodes.length].focus()
  }
}
document.addEventListener("keydown", (event) => {
  if (document.querySelector("dialog[open]")) return
  if ((event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) || event.key === "/") {
    event.preventDefault()
    openSearch()
  }
  if (event.key === "Escape" && chapters.classList.contains("open")) {
    toggleMenu(false)
    menu.focus()
  }
})
for (const a of all("figure a")) {
  a.setAttribute("aria-haspopup", "dialog")
  a.href = a.querySelector("img").src
  a.onclick = (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    const original = a.querySelector("img")
    const img = zoom.querySelector("img")
    img.src = original.src
    img.alt = original.alt
    zoom.querySelector("span").textContent = original.alt
    zoom.showModal()
  }
}
for (const dialog of [search, zoom]) {
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return
    const box = dialog.getBoundingClientRect()
    if (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
      dialog.close()
  })
}
document.body.classList.add("enhanced")
showPage(false)
