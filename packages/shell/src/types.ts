import type { Permissions } from "@templates/auth/permissions"
import type { LucideIcon } from "lucide-react"

export type NavItem = {
  title: string
  section?: string
  href: string
  icon: LucideIcon
  /** Hidden unless the user's role grants this. The page must still check it. */
  permission?: Permissions
  /** Hidden when the business has switched this module off (e.g. "pos"). */
  feature?: string
  /** Overview links require at least one authorized underlying page. */
  requiresAny?: readonly string[]
  /** Extra words the command palette matches on. */
  keywords?: string[]
}

export type NavGroup = {
  label?: string
  rail?: string
  icon?: LucideIcon
  /** Fixed utility links flank the scrollable workspace clusters. */
  placement?: "start" | "end"
  cluster?: string
  items: NavItem[]
}

/** Serializable version sent to client components (icons resolved by name). */
export type ShellUser = { name: string; email: string; image?: string | null; demo?: boolean }
export type ShellOrg = { id: string; name: string; logo?: string | null; locked?: boolean }

/** Optional, host-provided live matches. The shell never imports a business module. */
export type RecordMatch = {
  label: string
  title: string
  detail: string | null
  category: string
  href: string
  download?: boolean
}
export type RecordSearch = {
  scope: string
  categories: string[]
  find: (
    q: string,
    category: string,
    page: number,
    signal: AbortSignal,
  ) => Promise<{ items: RecordMatch[]; more: boolean }>
}
