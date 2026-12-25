"use client"

import { organization } from "@templates/auth/client"
import { Button } from "@templates/ui/button"
import { cn } from "@templates/ui/cn"
import { confirm } from "@templates/ui/confirm"
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownSeparator,
  DropdownTrigger,
} from "@templates/ui/dropdown"
import { Sheet, SheetContent, SheetTrigger } from "@templates/ui/sheet"
import {
  Check,
  ChevronsUpDown,
  LogOut,
  Menu,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Star,
  User,
  X,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { CommandPalette, useOpenPalette } from "./command-palette"
import { currentPage, NavLinks, SidebarFrame, SidebarToggle } from "./nav"
import {
  defaultSidebars,
  pageSections,
  railLayout,
  readFavorites,
  readSidebars,
  visibleNavigation,
} from "./navigation"
import { OrganizationPicture } from "./organization-picture"
import { useSignOut } from "./sign-out"
import { ThemeToggle } from "./theme"
import type { NavGroup, RecordSearch, ShellOrg, ShellUser } from "./types"

type Props = {
  nav: NavGroup[]
  preferenceScope?: string
  recordSearch?: RecordSearch
  /** From `allowedHrefs()` on the server. Items not listed are hidden. */
  allowed: string[]
  user: ShellUser
  orgs: ShellOrg[]
  activeOrgId: string
  /** Extra controls in the top bar, before the theme toggle (e.g. a notification bell). */
  topbarActions?: React.ReactNode
  children: React.ReactNode
}

/**
 * Signed-in layout: sidebar (drawer on mobile), top bar with search,
 * theme toggle and user menu, and a ⌘K command palette.
 */
export function AppShell({
  nav: allNav,
  preferenceScope,
  recordSearch,
  allowed,
  user,
  orgs,
  activeOrgId,
  topbarActions,
  children,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    if (!menuOpen) return
    const desktop = window.matchMedia("(min-width: 64rem)")
    const closeOnDesktop = () => {
      if (desktop.matches) setMenuOpen(false)
    }
    desktop.addEventListener("change", closeOnDesktop)
    return () => desktop.removeEventListener("change", closeOnDesktop)
  }, [menuOpen])
  const nav = visibleNavigation(allNav, allowed)
  const scope = JSON.stringify([activeOrgId, preferenceScope ?? user.email])
  const favorites = useFavorites("coredesk:workspaces:" + scope)
  const sidebars = useSidebars("coredesk:sidebars:" + scope)
  const shared = { nav, orgs, activeOrgId, user, favorites }
  return (
    <CommandPalette groups={nav} recordSearch={recordSearch}>
      <div className="flex min-h-dvh">
        <WorkspaceNav key={scope} {...shared} sidebars={sidebars} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar
            folded={sidebars.folded}
            toggle={() => sidebars.toggle("folded")}
            user={user}
            actions={topbarActions}
          >
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button variant="quiet" size="icon" className="lg:hidden" aria-label="Open menu">
                  <Menu />
                </Button>
              </SheetTrigger>
              <SheetContent title="Navigation" className="w-96 max-w-full">
                <WorkspaceNav key={scope} {...shared} onNavigate={() => setMenuOpen(false)} />
              </SheetContent>
            </Sheet>
          </Topbar>
          <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">{children}</main>
        </div>
      </div>
    </CommandPalette>
  )
}

// Read after hydration, and never reuse one membership's settings for another.
function usePreference<T>(key: string, read: (raw: string | null) => T, fallback: T) {
  const [saved, setSaved] = useState<{ key: string; value: T }>()
  useEffect(() => {
    try {
      setSaved({ key, value: read(localStorage.getItem(key)) })
    } catch {
      // Storage can be blocked; the default and in-memory changes still work.
    }
  }, [key, read])
  function save(value: T) {
    setSaved({ key, value })
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // Keep the in-memory selection for this session.
    }
  }
  return [saved?.key === key ? saved.value : fallback, save] as const
}

function useSidebars(key: string) {
  const [state, save] = usePreference(key, readSidebars, defaultSidebars)
  function toggle(field: keyof typeof state) {
    save({ ...state, [field]: !state[field] })
  }
  return { ...state, toggle }
}

function useFavorites(key: string) {
  const [names, save] = usePreference(key, readFavorites, [])
  function toggle(name: string) {
    save(names.includes(name) ? names.filter((n) => n !== name) : [...names, name])
  }
  return { names, toggle }
}

function OrgSwitcher({
  orgs,
  activeOrgId,
  inRail = false,
  compact = false,
}: Pick<Props, "orgs" | "activeOrgId"> & { inRail?: boolean; compact?: boolean }) {
  const router = useRouter()
  const active = orgs.find((o) => o.id === activeOrgId)
  const name = active?.name ?? "Organizations"
  const identity = (
    <>
      <OrganizationPicture
        name={name}
        logo={active?.logo}
        className={inRail ? "size-8 rounded-lg bg-white text-sm text-[#152441]" : undefined}
      />
      <span
        className={
          compact
            ? "sr-only"
            : inRail
              ? "flex max-w-full items-center gap-0.5"
              : "flex min-w-0 flex-1 items-center gap-2"
        }
      >
        <span className={inRail ? "truncate" : "flex-1 truncate"}>{name}</span>
        {!active?.locked && (
          <ChevronsUpDown
            aria-hidden
            className={inRail ? "size-3 shrink-0" : "size-4 text-muted-foreground"}
          />
        )}
      </span>
    </>
  )
  if (active?.locked)
    return (
      <div
        title={name}
        className={inRail ? "py-1 text-center text-[11px] leading-tight" : "px-1.5 py-1 text-xs"}
      >
        <div
          className={
            inRail
              ? "flex flex-col items-center gap-1 font-medium"
              : "flex items-center gap-2 text-sm font-medium"
          }
        >
          {identity}
        </div>
        <p className={inRail ? "mt-1 text-balance" : "text-muted-foreground"}>
          {inRail ? <span className="block font-semibold">Shared demo</span> : "Shared demo · "}
          Fictional data only
        </p>
      </div>
    )
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <button
          type="button"
          title={compact ? undefined : name}
          data-nav-hint={compact ? name : undefined}
          aria-label={`Switch organization: ${name}`}
          className={
            inRail
              ? "flex w-full flex-col items-center gap-1 rounded-lg px-0.5 py-1 text-[11px] font-medium leading-tight text-white hover:bg-white/10 focus-visible:outline-white data-[state=open]:bg-white/10"
              : "flex w-full items-center gap-2 rounded-md p-1.5 text-left text-sm font-medium hover:bg-accent"
          }
        >
          {identity}
        </button>
      </DropdownTrigger>
      <DropdownContent align="start" className="w-60">
        <DropdownLabel>Organizations</DropdownLabel>
        {orgs.map((o) => (
          <DropdownItem
            key={o.id}
            onSelect={async () => {
              if (o.id === activeOrgId) return
              if (
                !(await confirm({
                  title: `Switch to ${o.name}?`,
                  description: "Your active organization will change across open tabs.",
                  confirmLabel: "Switch organization",
                }))
              )
                return
              await organization.setActive({ organizationId: o.id })
              router.refresh()
            }}
          >
            <OrganizationPicture name={o.name} logo={o.logo} className="size-6" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o.name}</span>
            {o.id === activeOrgId && <Check />}
          </DropdownItem>
        ))}
        <DropdownSeparator />
        <DropdownItem onSelect={() => router.push("/onboarding")}>
          <Plus /> New organization
        </DropdownItem>
      </DropdownContent>
    </Dropdown>
  )
}

function Topbar({
  folded,
  toggle,
  user,
  actions,
  children,
}: Pick<Props, "user" | "children"> & {
  actions?: React.ReactNode
  folded: boolean
  toggle: () => void
}) {
  const openPalette = useOpenPalette()
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/80 px-2 backdrop-blur min-[375px]:px-4 sm:px-6">
      <Button
        variant="quiet"
        size="icon"
        className="hidden lg:inline-flex"
        aria-expanded={!folded}
        aria-controls="workspace-pages"
        title={folded ? "Show module sidebar" : "Hide module sidebar"}
        aria-label={folded ? "Show sidebar" : "Hide sidebar"}
        onClick={toggle}
      >
        <PanelLeft />
      </Button>
      {children}

      <button
        type="button"
        onClick={openPalette}
        aria-label="Search Desk"
        className="flex h-9 w-full min-w-0 max-w-xs items-center justify-center gap-2 rounded-md border px-3 text-sm text-muted-foreground hover:bg-accent"
      >
        <Search className="size-4 shrink-0" />
        <span className="hidden flex-1 text-left min-[375px]:block">Search…</span>
        <kbd className="hidden rounded border px-1.5 font-mono text-xs sm:inline">⌘K</kbd>
      </button>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        {actions}
        <ThemeToggle />
        <UserMenu user={user} />
      </div>
    </header>
  )
}

function UserMenu({ user }: { user: ShellUser }) {
  const signOut = useSignOut()
  const initials = user.name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase()
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="grid size-9 place-items-center rounded-full bg-accent text-xs font-semibold hover:opacity-80"
        >
          {initials}
        </button>
      </DropdownTrigger>
      <DropdownContent align="end">
        <DropdownLabel>
          <span className="block truncate font-medium text-foreground">{user.name}</span>
          <span className="block truncate">{user.email}</span>
        </DropdownLabel>
        <DropdownSeparator />
        {!user.demo && (
          <>
            <DropdownItem asChild>
              <Link href="/settings/profile">
                <User /> Profile
              </Link>
            </DropdownItem>
            <DropdownItem asChild>
              <Link href="/settings/organization">
                <Settings /> Organization settings
              </Link>
            </DropdownItem>
            <DropdownSeparator />
          </>
        )}
        <DropdownItem onSelect={signOut}>
          <LogOut /> Sign out
        </DropdownItem>
      </DropdownContent>
    </Dropdown>
  )
}

function WorkspaceNav({
  nav,
  orgs,
  activeOrgId,
  user,
  sidebars,
  favorites,
  onNavigate,
}: Pick<Props, "nav" | "orgs" | "activeOrgId" | "user"> & {
  sidebars?: ReturnType<typeof useSidebars>
  favorites: ReturnType<typeof useFavorites>
  onNavigate?: () => void
}) {
  const current = currentPage(nav, usePathname())
  const active = nav.find((g) => current && g.items.includes(current)) ?? nav[0]
  const [browsing, setBrowsing] = useState<string>()
  const group = browsing ? (nav.find((g) => g.rail === browsing) ?? active) : active
  const [recent, setRecent] = useState<Record<string, string>>({})
  const section = active?.label
  const href = current?.href
  useEffect(() => {
    if (section && href)
      setRecent((prev) => (prev[section] === href ? prev : { ...prev, [section]: href }))
  }, [section, href])
  const rail = useRef<HTMLElement>(null)
  const pages = useRef<HTMLDivElement>(null)
  const selected = group?.rail
  const compactRail = !!sidebars?.compactRail
  const compactPages = !!selected && !!sidebars?.compactPages
  const folded = !!sidebars?.folded
  const pinned = !!selected && favorites.names.includes(selected)
  useEffect(() => {
    if (selected)
      rail.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" })
  }, [selected, pinned, compactRail])
  useEffect(() => {
    if (!folded && selected && href)
      pages.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" })
  }, [selected, href, folded, compactPages])
  if (!group) return null
  const mobile = !!onNavigate
  const layout = railLayout(nav, favorites.names)
  function renderWorkspace(g: NavGroup) {
    const target = g.items.find((i) => i.href === recent[g.label ?? ""]) ?? g.items[0]
    if (!target) return null
    const Icon = g.icon ?? target.icon
    const props = {
      title: compactRail ? undefined : g.label,
      "data-nav-hint": compactRail ? (g.label ?? g.rail) : undefined,
      "aria-current": g === group ? ("true" as const) : undefined,
      className: cn(
        "relative flex w-full flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-medium leading-tight transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white aria-current:bg-[#406ba6] aria-current:text-white",
        compactRail ? "min-h-11" : "min-h-[clamp(2.75rem,6.8dvh,3.5rem)]",
      ),
    }
    const content = (
      <>
        <Icon aria-hidden className="size-[19px] shrink-0" />
        <span className={compactRail ? "sr-only" : "max-w-full [overflow-wrap:anywhere]"}>
          {g.rail ?? g.label}
        </span>
        {layout.pinned.includes(g) && (
          <Star
            aria-hidden
            className="absolute right-1 top-1 size-2.5 fill-current text-[#c0d7ff]"
          />
        )}
      </>
    )
    return mobile ? (
      <button type="button" key={g.rail} {...props} onClick={() => setBrowsing(g.rail)}>
        {content}
      </button>
    ) : (
      <Link key={g.rail} {...props} href={target.href}>
        {content}
      </Link>
    )
  }
  const label = (pinned ? "Remove from favorites: " : "Add to favorites: ") + group.label
  return (
    <SidebarFrame mobile={mobile}>
      {selected && (
        <nav
          ref={rail}
          id={mobile ? undefined : "workspace-rail"}
          aria-label="Main workspaces"
          className={cn(
            "flex shrink-0 flex-col overflow-x-hidden overflow-y-auto bg-[#152441] pt-1.5 text-[#dae5fa] motion-safe:transition-[width] motion-safe:duration-200",
            mobile ? "w-20 pb-1.5" : compactRail ? "w-14" : "w-[84px]",
          )}
        >
          <div
            className={cn(
              "mx-1.5 mb-1 shrink-0 border-b border-white/15",
              compactRail ? "min-h-[50px] pb-1" : "pb-1.5",
            )}
          >
            <OrgSwitcher orgs={orgs} activeOrgId={activeOrgId} inRail compact={compactRail} />
          </div>
          {layout.start.length > 0 && (
            <div className="mx-1.5 grid gap-0.5 border-b border-white/15 pb-1">
              {layout.start.map(renderWorkspace)}
            </div>
          )}
          <div className="min-h-12 flex-1 overflow-y-auto overscroll-contain px-1.5 [scrollbar-width:thin]">
            {layout.pinned.length > 0 && (
              <div
                role="group"
                aria-label="Favorites"
                className="grid gap-0.5 border-b border-white/15 py-1"
              >
                {layout.pinned.map(renderWorkspace)}
              </div>
            )}
            {[...layout.clusters].map(([name, groups]) => (
              <div
                key={name}
                role="group"
                aria-label={name}
                className="grid gap-0.5 border-b border-white/15 py-1 last:border-0"
              >
                {groups.map(renderWorkspace)}
              </div>
            ))}
          </div>
          {layout.end.length > 0 && (
            <div className="mx-1.5 grid gap-0.5 border-t border-white/15 pt-1">
              {layout.end.map(renderWorkspace)}
            </div>
          )}
          {sidebars && (
            <div className="mt-1 flex h-14 shrink-0 items-center justify-center border-t border-white/15">
              <SidebarToggle
                rail
                compact={compactRail}
                onClick={() => sidebars.toggle("compactRail")}
              />
            </div>
          )}
        </nav>
      )}
      <div
        id={mobile ? undefined : "workspace-pages"}
        hidden={folded}
        className={cn(
          "min-w-0 flex-col overflow-hidden bg-[#f6f8fc] motion-safe:transition-[width] motion-safe:duration-200 dark:bg-sidebar",
          folded ? "hidden" : "flex",
          mobile ? "flex-1" : compactPages ? "w-14" : "w-56",
        )}
      >
        <div
          className={cn(
            "flex min-h-14 shrink-0 items-center gap-1 border-b px-3",
            compactPages && "justify-center",
            compactPages && group.placement && "sr-only",
          )}
        >
          {selected ? (
            <h2
              className={
                compactPages
                  ? "sr-only"
                  : "min-w-0 flex-1 pl-2 text-lg font-semibold leading-tight tracking-tight"
              }
            >
              {group.label}
            </h2>
          ) : (
            <div className="min-w-0 flex-1">
              <OrgSwitcher orgs={orgs} activeOrgId={activeOrgId} />
            </div>
          )}
          {selected && !group.placement && (
            <Button
              size="icon"
              variant="quiet"
              aria-label={label}
              title={compactPages ? undefined : label}
              data-nav-hint={compactPages ? label : undefined}
              aria-pressed={pinned}
              onClick={() => favorites.toggle(selected)}
              className="size-11 lg:size-8"
            >
              <Star
                className={
                  pinned ? "fill-current text-blue-700 dark:text-blue-300" : "text-muted-foreground"
                }
              />
            </Button>
          )}
          {mobile && (
            <Button variant="quiet" size="icon" aria-label="Close menu" onClick={onNavigate}>
              <X />
            </Button>
          )}
        </div>
        <div
          ref={pages}
          key={selected}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]"
        >
          <NavLinks
            compact={compactPages}
            groups={selected ? pageSections(group.items) : nav}
            onNavigate={onNavigate}
          />
        </div>
        {sidebars && (
          <div
            className={cn(
              "flex h-14 shrink-0 items-center border-t text-sm",
              compactPages ? "justify-center" : "gap-2 pl-5 pr-3",
            )}
          >
            {!compactPages && (
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{user.name}</p>
                <p className="truncate text-xs text-muted-foreground">{user.email}</p>
              </div>
            )}
            {selected && (
              <SidebarToggle
                compact={compactPages}
                onClick={() => sidebars.toggle("compactPages")}
              />
            )}
          </div>
        )}
      </div>
    </SidebarFrame>
  )
}
