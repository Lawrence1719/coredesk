"use client"

import { organization } from "@templates/auth/client"
import { Button } from "@templates/ui/button"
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
  User,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { CommandPalette, useOpenPalette } from "./command-palette"
import { currentPage, NavLinks } from "./nav"
import { OrganizationPicture } from "./organization-picture"
import { useSignOut } from "./sign-out"
import { ThemeToggle } from "./theme"
import type { NavGroup, RecordSearch, ShellOrg, ShellUser } from "./types"

type Props = {
  nav: NavGroup[]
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
  recordSearch,
  allowed,
  user,
  orgs,
  activeOrgId,
  topbarActions,
  children,
}: Props) {
  const [folded, setFolded] = useState(false)
  const nav = allNav
    .map((g) => ({ ...g, items: g.items.filter((i) => allowed.includes(i.href)) }))
    .filter((g) => g.items.length > 0)
  return (
    <CommandPalette groups={nav} recordSearch={recordSearch}>
      <div className="flex min-h-dvh">
        <WorkspaceNav
          key={JSON.stringify([activeOrgId, user.email, allowed])}
          nav={nav}
          orgs={orgs}
          activeOrgId={activeOrgId}
          user={user}
          folded={folded}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar
            folded={folded}
            toggle={() => setFolded((v) => !v)}
            nav={nav}
            user={user}
            orgs={orgs}
            activeOrgId={activeOrgId}
            actions={topbarActions}
          />
          <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">{children}</main>
        </div>
      </div>
    </CommandPalette>
  )
}

function SidebarBody({
  nav,
  orgs,
  activeOrgId,
  onNavigate,
}: Pick<Props, "nav" | "orgs" | "activeOrgId"> & { onNavigate?: () => void }) {
  return (
    <>
      <div className="border-b p-3">
        <OrgSwitcher orgs={orgs} activeOrgId={activeOrgId} />
      </div>
      <div className="flex-1 overflow-y-auto">
        <NavLinks groups={nav} onNavigate={onNavigate} />
      </div>
    </>
  )
}

function OrgSwitcher({ orgs, activeOrgId }: { orgs: ShellOrg[]; activeOrgId: string }) {
  const router = useRouter()
  const active = orgs.find((o) => o.id === activeOrgId)
  if (active?.locked)
    return (
      <div className="px-1.5 py-1">
        <div className="flex items-center gap-2">
          <OrganizationPicture name={active.name} logo={active.logo} />
          <p className="truncate text-sm font-medium">{active.name}</p>
        </div>
        <p className="text-xs text-muted-foreground">Shared demo · Fictional data only</p>
      </div>
    )
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-md p-1.5 text-left hover:bg-accent"
        >
          {active && <OrganizationPicture name={active.name} logo={active.logo} />}
          <span className="flex-1 truncate text-sm font-medium">{active?.name}</span>
          <ChevronsUpDown className="size-4 text-muted-foreground" />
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
            <span className="flex-1 truncate">{o.name}</span>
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
  nav,
  user,
  orgs,
  activeOrgId,
  actions,
}: Omit<Props, "children" | "allowed" | "topbarActions"> & {
  actions?: React.ReactNode
  folded: boolean
  toggle: () => void
}) {
  const openPalette = useOpenPalette()
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/80 px-2 backdrop-blur min-[375px]:px-4 sm:px-6">
      <Button
        variant="quiet"
        size="icon"
        className="hidden lg:inline-flex"
        aria-expanded={!folded}
        aria-controls="workspace-pages"
        aria-label={folded ? "Show sidebar" : "Hide sidebar"}
        onClick={toggle}
      >
        <PanelLeft />
      </Button>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetTrigger asChild>
          <Button variant="quiet" size="icon" className="lg:hidden" aria-label="Open menu">
            <Menu />
          </Button>
        </SheetTrigger>
        <SheetContent title="Navigation">
          <SidebarBody
            nav={nav}
            orgs={orgs}
            activeOrgId={activeOrgId}
            onNavigate={() => setMenuOpen(false)}
          />
        </SheetContent>
      </Sheet>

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
          <span className="block font-medium text-foreground">{user.name}</span>
          {user.email}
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
  folded,
}: Pick<Props, "nav" | "orgs" | "activeOrgId" | "user"> & { folded: boolean }) {
  const current = currentPage(nav, usePathname())
  const group = nav.find((g) => current && g.items.includes(current)) ?? nav[0]
  const [recent, setRecent] = useState<Record<string, string>>({})
  const section = group?.label
  const href = current?.href
  useEffect(() => {
    if (section && href)
      setRecent((prev) => (prev[section] === href ? prev : { ...prev, [section]: href }))
  }, [section, href])
  if (!group) return null
  const links = group.rail ? [{ items: group.items }] : nav
  return (
    <aside className="sticky top-0 hidden h-dvh shrink-0 border-r lg:flex">
      {group.rail && (
        <nav
          aria-label="Main workspaces"
          className="flex w-[84px] flex-col gap-1 overflow-y-auto bg-[#152441] px-2 py-3 text-[#dae5fa] [scrollbar-width:thin]"
        >
          {nav.map((g) => {
            const target = g.items.find((i) => i.href === recent[g.label ?? ""]) ?? g.items[0]
            if (!target) return null
            const Icon = g.icon ?? target.icon
            return (
              <div
                key={g.label ?? target.href}
                className={g.rail === "Inbox" ? "mb-1 border-b border-white/20 pb-2" : undefined}
              >
                <Link
                  title={g.label}
                  href={target.href}
                  aria-current={g === group ? "true" : undefined}
                  className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-medium leading-tight transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white aria-current:bg-[#3466dc] aria-current:text-white"
                >
                  <Icon aria-hidden className="size-5" />
                  {g.rail ?? g.label}
                </Link>
              </div>
            )
          })}
        </nav>
      )}
      <div
        id="workspace-pages"
        hidden={folded}
        className={folded ? "hidden" : "flex w-56 flex-col bg-[#f6f8fc] dark:bg-sidebar"}
      >
        <div className="border-b p-3">
          <OrgSwitcher orgs={orgs} activeOrgId={activeOrgId} />
        </div>
        {group.rail && (
          <h2 className="px-5 pt-6 text-lg font-semibold tracking-tight">{group.label}</h2>
        )}
        <div className="flex-1 overflow-y-auto">
          <NavLinks groups={links} />
        </div>
        <div className="border-t px-5 py-4 text-sm">
          <p className="truncate font-medium">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </div>
      </div>
    </aside>
  )
}
