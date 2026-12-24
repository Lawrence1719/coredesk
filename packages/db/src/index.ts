import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"
import { z } from "zod"

import * as schema from "./schema"

// Validate the connection string once at startup instead of failing on first query.
const env = z.object({ DATABASE_URL: z.url() }).parse(process.env)

// Reuse the client across hot reloads in development.
const globalForDb = globalThis as unknown as { pg?: ReturnType<typeof postgres> }
const client = globalForDb.pg ?? postgres(env.DATABASE_URL, { prepare: false })
if (process.env.NODE_ENV !== "production") globalForDb.pg = client

export const db = drizzle(client, { schema, casing: "snake_case" })
export type Db = typeof db

export { TABLE_PAGE_SIZE, type TableParams, tableOrder, tableWindow } from "./table"
export { schema }

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0]
export type RecordExtension = (tx: Transaction, id: string) => Promise<void>

/** Optional child rows must commit or roll back with the parent, before notifications. */
export async function writeRecord<T extends { id: string }>(
  write: (connection: Db | Transaction) => Promise<T>,
  extend?: RecordExtension,
) {
  if (!extend) return write(db)
  return db.transaction(async (tx) => {
    const row = await write(tx)
    await extend(tx, row.id)
    return row
  })
}
