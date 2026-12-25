"use client"

import { cn } from "@templates/ui/cn"
import Link from "next/link"
import { usePathname } from "next/navigation"

import type { NavGroup } from "./types"

export function isActive(pathname: string, href: string) {
  return href === "/dashboard"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`)
}

export function currentPage(groups: NavGroup[], path: string) {
  return groups
    .flatMap((g) => g.items)
    .filter((i) => isActive(path, i.href))
    .sort((a, b) => b.href.length - a.href.length)[0]
}

export function NavLinks({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const current = currentPage(groups, usePathname())
  return (
    <nav className="grid gap-4 p-3" aria-label="Main">
      {groups.map((g, i) => (
        <div
          key={g.label ?? i}
          role={g.label ? "group" : undefined}
          aria-label={g.label}
          className="grid gap-0.5"
        >
          {g.label && (
            <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">
              {g.label}
            </p>
          )}
          {g.items.map(({ href, title, icon: Icon }) => {
            const active = current?.href === href
            return (
              <Link
                key={href}
                href={href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-2.5 rounded-md px-2 py-1.5 text-sm leading-5 text-foreground/75 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring lg:min-h-9",
                  active &&
                    "bg-[#e4edff] font-medium text-[#204fae] dark:bg-accent dark:text-foreground",
                )}
              >
                <Icon aria-hidden className="size-4 shrink-0" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )
}
