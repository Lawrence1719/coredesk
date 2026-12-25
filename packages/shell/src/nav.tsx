"use client"

import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { ChevronsLeft, ChevronsRight } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { type ReactNode, useState } from "react"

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

/** Keep one label outside the scrolling lists so neither sidebar clips it. */
export function SidebarFrame({ mobile, children }: { mobile: boolean; children: ReactNode }) {
  const [hint, setHint] = useState<{ text: string; left: number; top: number }>()
  function show(target: EventTarget) {
    const item = target instanceof Element && target.closest<HTMLElement>("[data-nav-hint]")
    if (!item || !item.dataset.navHint) return hide()
    const rect = item.getBoundingClientRect()
    setHint({ text: item.dataset.navHint, left: rect.right + 10, top: rect.top + rect.height / 2 })
  }
  function hide() {
    setHint(undefined)
  }
  if (mobile) return <aside className="flex min-h-0 flex-1">{children}</aside>
  return (
    <aside
      className="sticky top-0 z-40 hidden h-dvh shrink-0 border-r lg:flex"
      onPointerOver={(e) => {
        if (e.pointerType !== "touch") show(e.target)
      }}
      onPointerLeave={hide}
      onFocus={(e) => {
        if (e.target.matches(":focus-visible")) show(e.target)
      }}
      onBlur={hide}
      onClickCapture={hide}
      onScrollCapture={hide}
      onKeyDown={(e) => {
        if (e.key === "Escape") hide()
      }}
    >
      {children}
      {hint && (
        <span
          aria-hidden
          className="pointer-events-none fixed z-40 max-w-60 -translate-y-1/2 rounded-md bg-foreground px-2.5 py-1.5 text-xs font-medium text-background shadow-sm [overflow-wrap:anywhere]"
          style={{ top: hint.top, left: hint.left }}
        >
          {hint.text}
        </span>
      )}
    </aside>
  )
}

export function WorkspaceToggle({ compact, onClick }: { compact: boolean; onClick: () => void }) {
  const label = compact ? "Expand workspaces" : "Minimize workspaces"
  return (
    <Button
      type="button"
      variant="quiet"
      size="icon"
      aria-label={label}
      data-nav-hint={compact ? label : undefined}
      aria-expanded={!compact}
      aria-controls="workspace-rail"
      className={
        compact
          ? "hover:bg-white/10 focus-visible:outline-white"
          : "w-full justify-start gap-3 rounded-lg px-2.5 font-normal text-muted-foreground hover:text-foreground [&_svg]:size-[19px]"
      }
      onClick={onClick}
    >
      {compact ? (
        <ChevronsRight aria-hidden />
      ) : (
        <>
          <ChevronsLeft aria-hidden />
          <span className="truncate">Minimize</span>
        </>
      )}
    </Button>
  )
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
