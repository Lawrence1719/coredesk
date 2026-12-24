import { TABLE_PAGE_SIZE, type TableParams } from "@templates/db"

export function tableParams(input: Record<string, string | string[] | undefined>): TableParams {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
  return {
    page: Math.min(10000, Math.max(1, Math.trunc(Number(first(input.page))) || 1)),
    q: first(input.q)?.trim().slice(0, 100),
    sort: first(input.sort),
  }
}

export function pageInfo(table: TableParams, rows: { matching?: number }[]) {
  return { page: table.page, pageSize: TABLE_PAGE_SIZE, total: rows[0]?.matching ?? 0 }
}

/** Only for complete, already-authorized lists with calculated values (never a capped result). */
export function calculatedPage<T>(
  source: T[],
  table: TableParams,
  search: (row: T) => string,
  columns: Record<string, (row: T) => string | number>,
) {
  const term = table.q?.toLowerCase()
  const rows = term ? source.filter((row) => search(row).toLowerCase().includes(term)) : [...source]
  const descending = table.sort?.startsWith("-")
  const key = table.sort?.replace(/^-/, "")
  const value = key && Object.hasOwn(columns, key) ? columns[key] : undefined
  if (value)
    rows.sort((a, b) => {
      const left = value(a),
        right = value(b)
      const order =
        typeof left === "number" && typeof right === "number"
          ? left - right
          : String(left).localeCompare(String(right))
      return descending ? -order : order
    })
  const start = (table.page - 1) * TABLE_PAGE_SIZE
  return {
    rows: rows.slice(start, start + TABLE_PAGE_SIZE),
    pagination: { page: table.page, pageSize: TABLE_PAGE_SIZE, total: rows.length },
  }
}
