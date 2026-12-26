"use client"

import { EmptyState, LoadingState } from "@coredesk/ui/states"
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Ellipsis,
  PanelRightOpen,
  Search,
  SearchX,
  X,
} from "lucide-react"
import { type ReactNode, useEffect, useState, useSyncExternalStore, useTransition } from "react"
import { Button } from "./button"
import { cn } from "./cn"
import { confirm } from "./confirm"
import {
  Dropdown,
  DropdownCheckboxItem,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownSeparator,
  DropdownTrigger,
} from "./dropdown"
import { ExportMenu } from "./export-menu"
import { Select } from "./form"
import { notifyAction } from "./toast"

type Column = {
  key: string
  label: string
  sortable?: boolean
  numeric?: boolean
  secondary?: boolean
}
type Link = { label: string; href: string }
type Row = { id: string; label: string; cells: Record<string, ReactNode>; links?: Link[] }
type Action = {
  label: string
  description: string
  danger?: boolean
  run: (ids: string[]) => Promise<{ ok: true; message: string } | { ok: false; error: string }>
}
export type TableQuery = Record<string, string | number | undefined>
export type DataTableProps = {
  label: string
  columns: Column[]
  rows: Row[]
  page: number
  pageSize: number
  total: number
  empty?: ReactNode
  emptyDescription?: ReactNode
  /** Query keys managed outside the toolbar, e.g. date ranges and status tabs. */
  extraFilters?: string[]
  search?: string
  searchAction?: ReactNode
  filters?: { key: string; label: string; options: { value: string; label: string }[] }[]
  actions?: Action[]
  exportUrl?: string
  query: Record<string, string>
  onQuery: (patch: TableQuery) => void
  onRefresh: () => void
  onPreview?: (id: string, trigger: HTMLButtonElement) => void
  pending?: boolean
  preferenceKey: string
}

const narrow = "(max-width: 767px)"
function monitorWidth(update: () => void) {
  const mq = window.matchMedia(narrow)
  mq.addEventListener("change", update)
  return () => mq.removeEventListener("change", update)
}
function useColumns(key: string) {
  const compact = useSyncExternalStore(
    monitorWidth,
    () => window.matchMedia(narrow).matches,
    () => false,
  )
  const storage = `table:${key}:${compact ? "small" : "wide"}`
  const [prefs, setPrefs] = useState<Record<string, boolean>>({})
  useEffect(() => {
    try {
      setPrefs(JSON.parse(localStorage.getItem(storage) ?? "{}") ?? {})
    } catch {
      setPrefs({})
    }
  }, [storage])
  function save(next: Record<string, boolean>) {
    setPrefs(next)
    try {
      localStorage.setItem(storage, JSON.stringify(next))
    } catch {
      /* Private browsing */
    }
  }
  return {
    visible: (column: Column) => prefs[column.key] ?? !(column.secondary && compact),
    save,
    prefs,
  }
}

function RowMenu({
  row,
  actions,
  run,
  disabled,
}: {
  row: Row
  actions: Action[]
  run: (action: Action, rows: Row[]) => void
  disabled: boolean
}) {
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button
          type="button"
          variant="quiet"
          size="icon"
          disabled={disabled}
          aria-label={`Actions for ${row.label}`}
        >
          <Ellipsis />
        </Button>
      </DropdownTrigger>
      <DropdownContent align="end">
        {row.links?.map((link) => (
          <DropdownItem key={link.href} asChild>
            <a href={link.href}>{link.label}</a>
          </DropdownItem>
        ))}
        {actions.length > 0 && !!row.links?.length && <DropdownSeparator />}
        {actions.map((action) => (
          <DropdownItem
            key={action.label}
            className={cn(action.danger && "text-danger")}
            onSelect={() => run(action, [row])}
          >
            {action.label}
          </DropdownItem>
        ))}
      </DropdownContent>
    </Dropdown>
  )
}

/** Controlled, server-paged table. Pass only permitted cells and actions. */
export function DataTable({
  label,
  columns,
  rows,
  page,
  pageSize,
  total,
  empty,
  emptyDescription,
  extraFilters = [],
  search,
  searchAction,
  filters,
  actions = [],
  exportUrl,
  query,
  onQuery,
  onRefresh,
  onPreview,
  pending,
  preferenceKey,
}: DataTableProps) {
  const { visible, save, prefs } = useColumns(preferenceKey)
  const [selection, setSelection] = useState<string[]>([])
  const selected = rows.filter((row) => selection.includes(row.id))
  const all = rows.length > 0 && selected.length === rows.length
  const selectable = actions.length > 0 || !!exportUrl
  const menu = !!onPreview || actions.length > 0 || rows.some((row) => row.links?.length)
  const [working, start] = useTransition()
  const busy = pending || working
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const shown = columns.filter((col, i) => i === 0 || visible(col))
  const first = (page - 1) * pageSize + 1
  const filterKeys = [
    ...(search ? ["q"] : []),
    ...(filters ?? []).map((f) => f.key),
    ...extraFilters,
  ]
  const filtered = filterKeys.some((key) => query[key])
  function run(action: Action, targets: Row[]) {
    const target =
      targets.length === 1 ? `“${targets[0]?.label}”` : `${targets.length} selected records`
    start(async () => {
      if (
        !(await confirm({
          title: `${action.label} ${target}?`,
          description: action.description,
          confirmLabel: action.label,
          tone: action.danger ? "danger" : "default",
        }))
      )
        return
      const result = await notifyAction(() => action.run(targets.map((row) => row.id)))
      if (!result) return
      setSelection([])
      if (page > 1 && targets.length === rows.length) onQuery({ page: page - 1 })
      else onRefresh()
    })
  }
  function resetFilters() {
    onQuery(Object.fromEntries(filterKeys.map((key) => [key, undefined])))
  }
  return (
    <section
      aria-label={label}
      aria-busy={busy}
      className="min-w-0 self-start overflow-hidden rounded-xl border bg-background text-sm"
    >
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
        {search || filters?.length ? (
          <form
            key={JSON.stringify(query)}
            role="search"
            aria-label={`Filter ${label}`}
            className="contents min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex"
            onSubmit={(event) => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              const patch: TableQuery = {}
              for (const [key, value] of form) patch[key] = String(value).trim() || undefined
              onQuery(patch)
            }}
          >
            {search && (
              <label className="relative min-w-0 grow basis-full sm:basis-44 sm:max-w-sm">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground"
                />
                <input
                  type="search"
                  name="q"
                  defaultValue={query.q ?? ""}
                  maxLength={100}
                  aria-label={`Search ${label}`}
                  placeholder={search}
                  className="h-8 w-full rounded-md border bg-transparent pr-2 pl-8 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
            )}
            {searchAction}
            {filters?.map((f) => (
              <Select
                key={f.key}
                name={f.key}
                aria-label={f.label}
                defaultValue={f.options.some((o) => o.value === query[f.key]) ? query[f.key] : ""}
                className="h-8 min-w-0 max-w-full"
              >
                <option value="">{f.label}</option>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            ))}
            <Button size="sm" variant="ghost" disabled={busy}>
              {filters?.length ? "Filter" : "Search"}
            </Button>
            {filtered && (rows.length > 0 || page > 1) && (
              <Button
                type="button"
                variant="quiet"
                size="sm"
                onClick={resetFilters}
                disabled={busy}
              >
                Clear
              </Button>
            )}
          </form>
        ) : (
          <span className="pl-1 font-medium">{label}</span>
        )}
        <Dropdown>
          <DropdownTrigger asChild>
            <Button variant="ghost" size="sm" className="ml-auto" type="button">
              <Columns3 /> <span className="max-sm:sr-only">Columns</span>
            </Button>
          </DropdownTrigger>
          <DropdownContent align="end">
            <DropdownLabel>Show columns</DropdownLabel>
            {columns.map((col, i) => (
              <DropdownCheckboxItem
                key={col.key}
                disabled={i === 0}
                checked={i === 0 || visible(col)}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={(checked) => save({ ...prefs, [col.key]: checked === true })}
              >
                {col.label}
              </DropdownCheckboxItem>
            ))}
            <DropdownSeparator />
            <DropdownItem onSelect={() => save({})}>Reset columns</DropdownItem>
          </DropdownContent>
        </Dropdown>
      </div>
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted px-3 py-2">
          <span role="status" className="mr-auto font-medium tabular-nums">
            {selected.length} selected
          </span>
          {actions.map((action) => (
            <Button
              key={action.label}
              variant={action.danger ? "danger" : "ghost"}
              size="sm"
              disabled={busy}
              onClick={() => run(action, selected)}
            >
              {action.label}
            </Button>
          ))}
          {exportUrl && (
            <ExportMenu
              compact
              label="Export selected"
              href={`${exportUrl}${exportUrl.includes("?") ? "&" : "?"}ids=${encodeURIComponent(selected.map((r) => r.id).join(","))}`}
            />
          )}
          <Button
            variant="quiet"
            size="icon"
            disabled={busy}
            aria-label="Clear selection"
            onClick={() => setSelection([])}
          >
            <X />
          </Button>
        </div>
      )}
      {pending ? (
        <LoadingState layout="rows" label={`Loading ${label}…`} />
      ) : rows.length === 0 ? (
        <div role="status">
          {page > 1 ? (
            <EmptyState
              title="No records on this page"
              description="Return to the first page to see the current results."
            />
          ) : filtered ? (
            <EmptyState
              icon={<SearchX />}
              title="No matching records"
              description="Try a different search or clear your filters."
              actions={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetFilters}
                  disabled={busy}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState title={empty ?? "No records yet."} description={emptyDescription} />
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table aria-label={label} className="w-full text-left text-sm">
            <thead className="border-b bg-muted/70 text-xs text-muted-foreground">
              <tr>
                {selectable && (
                  <th scope="col" className="w-9 pl-3">
                    <input
                      type="checkbox"
                      aria-label="Select all rows on this page"
                      disabled={busy}
                      checked={all}
                      ref={(node) => {
                        if (node) node.indeterminate = !all && selected.length > 0
                      }}
                      className="block size-4 accent-current"
                      onChange={() => setSelection(all ? [] : rows.map((r) => r.id))}
                    />
                  </th>
                )}
                {shown.map((col) => {
                  const dir =
                    query.sort === col.key
                      ? "ascending"
                      : query.sort === `-${col.key}`
                        ? "descending"
                        : undefined
                  const Icon =
                    dir === "ascending" ? ArrowUp : dir === "descending" ? ArrowDown : ArrowUpDown
                  return (
                    <th
                      key={col.key}
                      scope="col"
                      aria-sort={dir}
                      className={cn(
                        "h-10 whitespace-nowrap px-3 font-medium",
                        col.numeric && "text-right",
                      )}
                    >
                      {col.sortable ? (
                        <button
                          type="button"
                          disabled={busy}
                          className={cn(
                            "inline-flex h-9 items-center gap-1 rounded hover:text-foreground focus-visible:outline-2",
                            dir && "text-foreground",
                          )}
                          onClick={() =>
                            onQuery({
                              sort:
                                dir === "ascending"
                                  ? `-${col.key}`
                                  : dir === "descending"
                                    ? undefined
                                    : col.key,
                            })
                          }
                        >
                          {col.label}
                          <Icon aria-hidden className="size-3.5" />
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  )
                })}
                {menu && (
                  <th scope="col" className="w-10">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row) => {
                const checked = selection.includes(row.id)
                return (
                  <tr key={row.id} className={cn("hover:bg-muted/50", checked && "bg-accent")}>
                    {selectable && (
                      <td className="pl-3">
                        <input
                          type="checkbox"
                          className="block size-4 accent-current"
                          disabled={busy}
                          aria-label={`Select ${row.label}`}
                          checked={checked}
                          onChange={() =>
                            setSelection(
                              checked
                                ? selection.filter((id) => id !== row.id)
                                : [...selection, row.id],
                            )
                          }
                        />
                      </td>
                    )}
                    {shown.map((col) => (
                      <td
                        key={col.key}
                        className={cn(
                          "px-3 py-2.5 [overflow-wrap:anywhere] [&_a]:font-medium",
                          col.numeric && "whitespace-nowrap text-right tabular-nums",
                        )}
                      >
                        {row.cells[col.key]}
                      </td>
                    ))}
                    {menu && (
                      <td className="pr-2 text-right">
                        <div className="flex items-center justify-end">
                          {onPreview && (
                            <Button
                              type="button"
                              variant="quiet"
                              size="icon"
                              aria-haspopup="dialog"
                              aria-label={`Quick view ${row.label}`}
                              title="Quick view"
                              disabled={busy}
                              onClick={(event) => onPreview(row.id, event.currentTarget)}
                            >
                              <PanelRightOpen />
                            </Button>
                          )}
                          {(!!row.links?.length || actions.length > 0) && (
                            <RowMenu row={row} actions={actions} run={run} disabled={busy} />
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {!pending && (total > 0 || page > 1) && (
        <nav
          aria-label={`${label} pagination`}
          className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs tabular-nums text-muted-foreground"
        >
          <span aria-live="polite">
            {rows.length ? `${first}–${first + rows.length - 1} of ${total}` : "No results"}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous page"
              disabled={busy || page === 1}
              onClick={() => onQuery({ page: page - 1 })}
            >
              <ChevronLeft />
            </Button>
            {page > pages ? (
              <Button
                variant="quiet"
                size="sm"
                disabled={busy}
                onClick={() => onQuery({ page: 1 })}
              >
                First page
              </Button>
            ) : (
              <span>
                Page {page} of {pages}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next page"
              disabled={busy || page >= pages}
              onClick={() => onQuery({ page: page + 1 })}
            >
              <ChevronRight />
            </Button>
          </div>
        </nav>
      )}
    </section>
  )
}
