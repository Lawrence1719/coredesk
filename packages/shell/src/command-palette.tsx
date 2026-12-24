"use client"

import { Select } from "@templates/ui/form"
import { Dialog, DialogContent } from "@templates/ui/sheet"
import { EmptyState, ErrorState, LoadingState } from "@templates/ui/states"
import { Command, defaultFilter } from "cmdk"
import {
  ArrowUpRight,
  Box,
  CheckSquare,
  Download,
  FileText,
  LogOut,
  Moon,
  ReceiptText,
  Search,
  Sun,
  Users,
  X,
} from "lucide-react"
import { useRouter } from "next/navigation"
import { useTheme } from "next-themes"
import { createContext, useContext, useEffect, useRef, useState } from "react"
import { useSignOut } from "./sign-out"

import type { NavGroup, RecordSearch } from "./types"

const PaletteContext = createContext<() => void>(() => {})
export const useOpenPalette = () => useContext(PaletteContext)

const itemClass =
  "flex cursor-default items-center gap-2.5 rounded-md px-2.5 py-2 text-sm data-[selected=true]:bg-blue-50 dark:data-[selected=true]:bg-blue-950/60 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
const groupClass =
  "[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
const icons: Record<string, typeof Search> = {
  People: Users,
  Products: Box,
  Transactions: ReceiptText,
  Documents: FileText,
  Work: CheckSquare,
}
function highlight(text: string, q: string) {
  const start = text.toLowerCase().indexOf(q.toLowerCase())
  if (!q || start < 0) return text
  const end = start + q.length
  return (
    <>
      {text.slice(0, start)}
      <mark className="bg-transparent font-semibold text-blue-700 dark:text-blue-300">
        {text.slice(start, end)}
      </mark>
      {text.slice(end)}
    </>
  )
}

type Options = { groups: NavGroup[]; recordSearch?: RecordSearch }

export function CommandPalette({
  groups,
  recordSearch,
  children,
}: Options & { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  return (
    <PaletteContext.Provider value={() => setOpen(true)}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        {open && (
          <DialogContent title="Search" className="top-[8dvh] max-w-xl sm:top-[15dvh]">
            <SearchMenu
              key={recordSearch?.scope}
              groups={groups}
              recordSearch={recordSearch}
              close={() => setOpen(false)}
            />
          </DialogContent>
        )}
      </Dialog>
    </PaletteContext.Provider>
  )
}

type Matches = Awaited<ReturnType<RecordSearch["find"]>>
function SearchMenu({ groups, recordSearch, close }: Options & { close: () => void }) {
  const router = useRouter()
  const signOut = useSignOut()
  const { setTheme } = useTheme()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState("All")
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const [selected, setSelected] = useState("")
  const [response, setResponse] = useState<{ key: string; result: Matches | null }>()
  const q = query.trim()
  const provider = recordSearch?.categories.length ? recordSearch : undefined
  const pages = category === "All" || category === "Pages"
  const searching = !!provider && category !== "Pages" && q.length >= 2
  const key = JSON.stringify([query, category, page, retry])
  const current = searching && response?.key === key ? response : undefined
  const pending = searching && !current
  const matches = current?.result
  const items = matches?.items ?? []

  useEffect(() => {
    list.current?.scrollTo(0, 0)
    if (!provider || !searching) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const result = await provider.find(q, category, page, controller.signal)
        if (!controller.signal.aborted) setResponse({ key, result })
      } catch {
        if (!controller.signal.aborted) setResponse({ key, result: null })
      }
    }, 180)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [provider, searching, key, q, category, page])

  function reset(nextQuery: string, nextCategory: string, nextPage = 1) {
    setSelected("")
    setResponse(undefined)
    setQuery(nextQuery)
    setCategory(nextCategory)
    setPage(nextPage)
    input.current?.focus()
  }
  function run(fn: () => void) {
    close()
    fn()
  }
  const actions = [
    { title: "Light theme", icon: Sun, run: () => setTheme("light") },
    { title: "Dark theme", icon: Moon, run: () => setTheme("dark") },
    {
      title: "Sign out",
      icon: LogOut,
      run: signOut,
    },
  ]
  // Only local navigation is fuzzy-matched. Filtering records again in cmdk would
  // incorrectly discard barcode, receipt and other server-side field matches.
  // Very weak fuzzy matches (e.g. “river” → “Inventory”) obscure real records.
  // Retain unrestricted shortcuts in the dedicated Pages view.
  const threshold = searching ? 0.1 : 0
  const local = pages
    ? groups
        .map((group) => ({
          ...group,
          items: group.items
            .map((item) => ({
              ...item,
              score: q ? defaultFilter(item.title + " " + item.href, q, item.keywords) : 1,
            }))
            .filter((i) => i.score > threshold)
            .sort((a, b) => b.score - a.score),
        }))
        .filter((g) => g.items.length)
        .sort((a, b) => (b.items[0]?.score ?? 0) - (a.items[0]?.score ?? 0))
    : []
  const commands = pages
    ? actions.filter((a) => !q || a.title.toLowerCase().includes(q.toLowerCase()))
    : []
  const first = items.length ? "record:0" : (local[0]?.items[0]?.href ?? commands[0]?.title ?? "")
  return (
    <Command
      loop
      label="Search Desk"
      shouldFilter={false}
      value={selected || first}
      onValueChange={setSelected}
    >
      <div className="flex items-center gap-2 border-b px-3">
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <Command.Input
          ref={input}
          autoFocus
          value={query}
          onValueChange={(v) => reset(v, category)}
          maxLength={100}
          placeholder={provider ? "Search records and pages…" : "Search pages and actions…"}
          className="h-13 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        {provider && (
          <Select
            aria-label="Search category"
            value={category}
            onChange={(e) => reset(query, e.target.value)}
            className="h-8 max-w-24 bg-background px-1.5 text-xs sm:max-w-none"
          >
            {["All", ...provider.categories, "Pages"].map((c) => (
              <option value={c} key={c}>
                {c}
              </option>
            ))}
          </Select>
        )}
        <button
          type="button"
          aria-label="Close search"
          onKeyDown={(e) => {
            if (e.key === "Enter") e.stopPropagation()
          }}
          onClick={close}
          className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <Command.List
        ref={list}
        aria-busy={pending}
        className="max-h-[min(55dvh,27rem)] overflow-y-auto overscroll-contain p-2"
      >
        {pending ? (
          <LoadingState label="Searching records…" layout="updates" />
        ) : current?.result === null ? (
          <ErrorState
            compact
            title="Records unavailable."
            actions={
              <button
                type="button"
                className="underline"
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.stopPropagation()
                }}
                onClick={() => {
                  setRetry((v) => v + 1)
                  input.current?.focus()
                }}
              >
                Retry
              </button>
            }
          />
        ) : !pages && q.length < 2 ? (
          <div role="status" className="px-3 py-5 text-center text-sm text-muted-foreground">
            Type at least 2 characters.
          </div>
        ) : !first ? (
          <div role="status">
            <EmptyState
              compact
              icon={<Search />}
              title="No results"
              description="Try a different name or number."
            />
          </div>
        ) : null}
        {items.length > 0 && (
          <Command.Group heading="Records" className={groupClass}>
            {items.map((item, index) => {
              const Icon = icons[item.category] ?? FileText
              return (
                <Command.Item
                  key={item.href + index}
                  value={"record:" + index}
                  className={itemClass}
                  onSelect={() =>
                    run(() => {
                      if (item.download) window.location.assign(item.href)
                      else router.push(item.href)
                    })
                  }
                >
                  <Icon aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{highlight(item.title, q)}</span>
                    {item.detail && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {highlight(item.detail, q)}
                      </span>
                    )}
                  </span>
                  <span className="max-w-[34%] text-right text-xs text-muted-foreground">
                    {item.label}
                  </span>
                  {item.download ? (
                    <Download aria-label="Download" />
                  ) : (
                    <ArrowUpRight aria-hidden />
                  )}
                </Command.Item>
              )
            })}
          </Command.Group>
        )}
        {local.map((g, i) => (
          <Command.Group key={g.label ?? i} heading={g.label ?? "Pages"} className={groupClass}>
            {g.items.map(({ href, title, icon: Icon }) => (
              <Command.Item
                key={href}
                value={href}
                onSelect={() => run(() => router.push(href))}
                className={itemClass}
              >
                <Icon aria-hidden />
                {title}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
        {commands.length > 0 && (
          <Command.Group heading="Actions" className={groupClass}>
            {commands.map((a) => (
              <Command.Item
                key={a.title}
                value={a.title}
                onSelect={() => run(a.run)}
                className={itemClass}
              >
                <a.icon aria-hidden />
                {a.title}
              </Command.Item>
            ))}
          </Command.Group>
        )}
      </Command.List>
      <div className="flex items-center justify-between gap-2 border-t px-4 py-2 text-xs text-muted-foreground">
        <span className="hidden sm:inline">↑ ↓ Navigate · Enter to open · Esc to close</span>
        {page > 1 || matches?.more ? (
          <div className="ml-auto flex items-center gap-3">
            {page > 1 && (
              <button
                type="button"
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.stopPropagation()
                }}
                className="py-1 text-foreground hover:underline"
                onClick={() => reset(query, category, page - 1)}
              >
                Previous
              </button>
            )}
            <span>Page {page}</span>
            {matches?.more && (
              <button
                type="button"
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.stopPropagation()
                }}
                className="py-1 text-foreground hover:underline"
                onClick={() => reset(query, category, page + 1)}
              >
                Next
              </button>
            )}
          </div>
        ) : (
          <span aria-live="polite">
            {searching && matches
              ? items.length + " record" + (items.length === 1 ? "" : "s")
              : provider && category !== "Pages"
                ? "2+ characters for records"
                : "Pages and actions"}
          </span>
        )}
      </div>
    </Command>
  )
}
