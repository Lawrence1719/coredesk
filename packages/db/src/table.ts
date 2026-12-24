import { asc, desc, ilike, or, type SQL, type SQLWrapper, sql } from "drizzle-orm"

type SortColumns = Record<string, SQLWrapper>

/** URL values select a known SQL expression, never an identifier or raw SQL. */
export function tableOrder(sort: unknown, columns: SortColumns, ...fallback: SQL[]) {
  if (typeof sort !== "string") return fallback
  const reverse = sort.startsWith("-")
  const key = reverse ? sort.slice(1) : sort
  const field = Object.hasOwn(columns, key) ? columns[key] : undefined
  return field ? [(reverse ? desc : asc)(field), ...fallback] : fallback
}

export const TABLE_PAGE_SIZE = 25
export type TableParams = { page: number; q?: string; sort?: string }

/** Screen queries opt into a full filtered count. Existing picker/API calls retain their limits. */
export function tableWindow(
  params: TableParams | undefined,
  columns: SortColumns,
  search: SQLWrapper[],
  limit = 100,
) {
  const query = params?.q?.trim().slice(0, 100)
  const term = query ? `%${query.replace(/[\\%_]/g, (c) => "\\" + c)}%` : undefined
  const count: { matching?: SQL<number> } = params
    ? { matching: sql<number>`count(*) over()`.mapWith(Number) }
    : {}
  return {
    count,
    search: term ? or(...search.map((field) => ilike(sql`${field}`, term))) : undefined,
    order: (...fallback: SQL[]) => tableOrder(params?.sort, columns, ...fallback),
    limit: params ? TABLE_PAGE_SIZE : Math.min(Math.max(limit, 1), 500),
    offset: params
      ? (Math.min(10000, Math.max(1, Math.trunc(params.page) || 1)) - 1) * TABLE_PAGE_SIZE
      : 0,
  }
}
