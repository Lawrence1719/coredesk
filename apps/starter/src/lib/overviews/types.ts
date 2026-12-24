import type { deskAccess } from "../desk-access"

export type Desk = Awaited<ReturnType<typeof deskAccess>>
export type Row = { id: string; title: string; detail: string; value: string; href?: string }
export type List = { href?: string; empty: string; rows: Row[] }
export type Balance = { currency: string; count: number; cents: number; overdueCents: number }
export type Stat = { label: string; value: string; href: string; balances?: Balance[] }
export type Reviews = { review: number; execution: number; ready: number; href?: string }
export type Panels = {
  summary: () => Promise<Stat[]>
  work: () => Promise<List>
  recent: () => Promise<List>
  approvals?: () => Promise<Reviews>
  action: () => Promise<string | null>
}
