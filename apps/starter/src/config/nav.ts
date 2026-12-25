import { MODULE_PAGES } from "@templates/core/modules"
import type { NavGroup, NavItem } from "@templates/shell"
import {
  Activity,
  ActivitySquare,
  ArrowLeftRight,
  Banknote,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  ClipboardList,
  Clock,
  ContactRound,
  CopyCheck,
  Factory,
  FileSpreadsheet,
  FolderKanban,
  FolderOpen,
  Globe,
  Hammer,
  Handshake,
  IdCard,
  LayoutDashboard,
  ListChecks,
  ListPlus,
  ListTodo,
  MapPin,
  PackageSearch,
  PanelsTopLeft,
  Plug,
  Plus,
  Receipt,
  ReceiptText,
  ScanLine,
  ScrollText,
  Settings,
  Shapes,
  ShieldCheck,
  ShoppingCart,
  Stamp,
  Store,
  Tags,
  ToggleRight,
  Truck,
  UserRound,
  Users,
  UsersRound,
  Wallet,
  Warehouse,
  Workflow,
} from "lucide-react"
import { type Workspace, workspaces } from "./workspace-overview"

/**
 * The app's navigation. The registry owns module routes and their permission requirements.
 * `permission` hides the link; the page itself must still check access.
 */
const pages: NavGroup[] = [
  {
    items: [
      { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard, keywords: ["home"] },
      {
        title: "My Work",
        href: "/my-work",
        icon: ListTodo,
        keywords: ["queue", "pending", "assigned", "approvals", "tasks"],
      },
      {
        title: "Workflow map",
        href: "/workflows",
        icon: Workflow,
        keywords: ["roles", "handoffs", "steps", "process", "guide"],
      },
      { title: "Notifications", href: "/notifications", icon: Bell, keywords: ["inbox", "alerts"] },
    ],
  },
  {
    label: "Sales",
    items: [
      {
        ...MODULE_PAGES.customers,
        icon: Users,
        keywords: ["crm", "clients", "contacts", "companies", "leads"],
      },
      {
        ...MODULE_PAGES.deals,
        icon: Handshake,
        keywords: ["pipeline", "sales", "opportunities"],
      },
      {
        ...MODULE_PAGES.orders,
        icon: ShoppingCart,
        keywords: ["sales orders", "fulfillment", "shipping", "delivery"],
      },
      {
        ...MODULE_PAGES.pos,
        icon: Store,
        keywords: ["pos", "till", "register", "checkout", "cash", "receipt", "shift", "retail"],
      },
      {
        ...MODULE_PAGES.invoicing,
        section: "Receivables",
        icon: ReceiptText,
        keywords: ["billing", "quotes", "estimates", "payments", "receivables"],
      },
    ],
  },
  {
    label: "Operations",
    items: [
      {
        ...MODULE_PAGES.bookings,
        section: "Appointments",
        icon: CalendarDays,
        keywords: ["appointments", "calendar", "schedule", "reservations", "slots"],
      },
      {
        ...MODULE_PAGES.bookings,
        section: "Appointments",
        title: "Booking setup",
        href: "/bookings/setup",
        icon: Settings,
        permission: { booking: ["manage"] },
      },
      {
        ...MODULE_PAGES.memberships,
        section: "Members",
        icon: IdCard,
        keywords: ["members", "plans", "subscriptions", "check-in", "gym", "renewals", "passes"],
      },
      {
        ...MODULE_PAGES.memberships,
        section: "Members",
        title: "Check-in desk",
        href: "/memberships/desk",
        icon: ScanLine,
        permission: { membership: ["checkin"] },
      },
      {
        ...MODULE_PAGES.memberships,
        section: "Members",
        title: "Membership plans",
        href: "/memberships/plans",
        icon: ListChecks,
        permission: { membership: ["manage"] },
      },
      {
        ...MODULE_PAGES.hr,
        section: "Team",
        icon: UsersRound,
        keywords: ["hr", "employees", "people", "team", "directory", "leave", "timesheets"],
      },
      {
        ...MODULE_PAGES.myTime,
        section: "Personal",
        icon: Clock,
        keywords: ["clock in", "clock out", "attendance", "vacation", "time off", "leave request"],
      },
      {
        ...MODULE_PAGES.purchasing,
        icon: Truck,
        keywords: [
          "buy",
          "suppliers",
          "vendors",
          "purchase orders",
          "po",
          "requisitions",
          "receiving",
          "procurement",
        ],
      },
      {
        ...MODULE_PAGES.payables,
        section: "Payables",
        icon: Receipt,
        keywords: [
          "payables",
          "ap",
          "supplier invoices",
          "pay suppliers",
          "credits",
          "aging",
          "three-way match",
        ],
      },
      {
        ...MODULE_PAGES.payables,
        section: "Payables",
        title: "Supplier bills",
        href: "/payables/bills",
        icon: ReceiptText,
      },
      {
        ...MODULE_PAGES.payables,
        section: "Payables",
        title: "Supplier payments",
        href: "/payables/payments",
        icon: Banknote,
      },
      {
        ...MODULE_PAGES.payables,
        section: "Payables",
        title: "Supplier credits",
        href: "/payables/credits",
        icon: Wallet,
      },
      {
        ...MODULE_PAGES.jobs,
        section: "Delivery",
        icon: Hammer,
        keywords: [
          "job orders",
          "fabrication",
          "custom work",
          "projects",
          "sign off",
          "job costing",
        ],
      },
      {
        ...MODULE_PAGES.production,
        title: "Production overview",
        icon: Factory,
        keywords: [
          "make",
          "manufacturing",
          "work orders",
          "recipes",
          "bom",
          "bill of materials",
          "mrp",
          "costing",
        ],
      },
      {
        ...MODULE_PAGES.inventory,
        icon: Boxes,
        keywords: ["stock", "products", "warehouse", "sku", "reorder", "locations"],
      },
    ],
  },
  {
    label: "Workspace",
    items: [
      {
        title: "Approvals",
        href: "/approvals",
        icon: Stamp,
        keywords: ["approve", "reject", "sign off", "requests", "inbox"],
      },
      {
        ...MODULE_PAGES.expenses,
        section: "Payables",
        icon: Wallet,
        keywords: ["spend", "receipts", "costs", "money out", "reimbursement"],
      },
      {
        ...MODULE_PAGES.invoicing,
        title: "Invoice settings",
        section: "Setup",
        href: "/invoices/settings",
        icon: Settings,
        permission: { invoice: ["settings"] },
      },
      {
        ...MODULE_PAGES.tasks,
        icon: CheckSquare,
        keywords: ["todo", "to-do", "assignments", "my tasks", "checklist"],
      },
      {
        ...MODULE_PAGES.projects,
        icon: FolderKanban,
        keywords: ["board", "kanban", "progress"],
      },
      {
        ...MODULE_PAGES.files,
        icon: FolderOpen,
        keywords: ["upload", "documents", "attachments"],
      },
      {
        ...MODULE_PAGES.forms,
        icon: ClipboardList,
        keywords: ["survey", "intake", "responses"],
      },
    ],
  },
  {
    label: "Settings",
    items: [
      {
        title: "Profile",
        href: "/settings/profile",
        section: "Personal",
        icon: UserRound,
        keywords: ["account", "name"],
      },
      {
        title: "Notification settings",
        href: "/settings/notifications",
        section: "Personal",
        icon: Bell,
        keywords: ["email", "preferences", "alerts"],
      },
      {
        title: "Organization",
        href: "/settings/organization",
        section: "Business",
        icon: Building2,
        keywords: ["team", "members", "invite"],
      },
      {
        title: "Business setup",
        href: "/settings/setup",
        section: "Business",
        icon: ListChecks,
        keywords: ["onboarding", "wizard", "guide", "get started", "configure"],
      },
      {
        title: "Site access",
        href: "/settings/access",
        section: "Business",
        icon: Warehouse,
        keywords: ["branch", "warehouse", "register", "assignments", "permissions"],
      },
      {
        title: "Roles",
        href: "/settings/roles",
        section: "Business",
        icon: ShieldCheck,
        permission: { ac: ["read"] },
        keywords: ["permissions", "access", "cashier", "manager", "accountant", "who can"],
      },
      {
        title: "Modules",
        href: "/settings/modules",
        section: "Configuration",
        icon: PanelsTopLeft,
        permission: { organization: ["update"] },
        keywords: ["install", "preset", "enable", "disable", "turn on", "turn off", "business"],
      },
      {
        title: "Features",
        href: "/settings/features",
        section: "Configuration",
        icon: ToggleRight,
        permission: { organization: ["update"] },
        keywords: ["policies", "business", "currency", "time zone"],
      },
      {
        title: "Integrations",
        href: "/settings/integrations",
        section: "Configuration",
        icon: Plug,
        permission: { organization: ["update"] },
        keywords: [
          "connected apps",
          "api keys",
          "webhooks",
          "google",
          "stripe",
          "slack",
          "automation",
        ],
      },
      {
        title: "Custom fields",
        href: "/settings/custom-fields",
        section: "Configuration",
        icon: ListPlus,
        permission: { organization: ["update"] },
        keywords: ["customize", "attributes", "forms", "products", "customers", "catalog"],
      },
      {
        title: "Geography",
        href: "/settings/geography",
        section: "Configuration",
        icon: Globe,
        keywords: ["country", "countries", "region", "province", "city", "barangay", "address"],
      },
      {
        title: "Approval rules",
        href: "/settings/approvals",
        section: "Configuration",
        icon: ListChecks,
        permission: { approval: ["manage"] },
        keywords: ["approvers", "thresholds", "levels", "sign off"],
      },
      {
        title: "System & maintenance",
        href: "/settings/maintenance",
        section: "System",
        icon: ActivitySquare,
        permission: { organization: ["update"] },
        keywords: [
          "health",
          "jobs",
          "scheduler",
          "data integrity",
          "maintenance mode",
          "pause",
          "resume",
        ],
      },
      {
        title: "Event log",
        href: "/settings/events",
        section: "System",
        icon: Activity,
        permission: { audit: ["read"] },
        keywords: ["events", "automation", "subscribers", "webhooks", "connections"],
      },
      {
        title: "Audit log",
        href: "/settings/audit-log",
        section: "System",
        icon: ScrollText,
        permission: { audit: ["read"] },
        keywords: ["history", "activity", "security", "logs"],
      },
      {
        title: "UI kit",
        href: "/settings/ui-kit",
        section: "System",
        icon: Shapes,
        keywords: ["components", "dialogs", "toasts", "dropdown", "date picker", "design"],
      },
    ],
  },
]

// Each group is a Desk workspace. The server filters its individual links
// before the shell chooses the landing page, shortcuts or search results.
const items = pages.flatMap((g) => g.items)
function byFeature(...features: string[]) {
  return items.filter((i) => i.feature && features.includes(i.feature))
}
function workspace(
  label: string,
  rail: string,
  icon: NavItem["icon"],
  area: "start" | "Trading" | "Operations" | "end",
  items: NavItem[],
): NavGroup {
  const position: Pick<NavGroup, "placement" | "cluster"> =
    area === "start" || area === "end" ? { placement: area } : { cluster: area }
  return { label, rail, icon, ...position, items }
}
function section(name: string, ...links: NavItem[]) {
  return links.map((item) => ({ ...item, section: name }))
}
function overview(key: Workspace): NavItem {
  return {
    title: key === "pos" ? "POS overview" : workspaces[key].title,
    href: "/" + key + "/overview",
    icon: LayoutDashboard,
    // HR always includes the personal desk; team and leave rights only expand it.
    requiresAny: key === "hr" ? [MODULE_PAGES.hr.href] : workspaces[key].sources,
  }
}
const directorySources = [MODULE_PAGES.customers.href, MODULE_PAGES.purchasing.href]
function contacts(
  title: string,
  view: string,
  icon: NavItem["icon"],
  requiresAny: readonly string[] = directorySources,
): NavItem {
  return {
    title,
    href: "/contacts" + view,
    icon,
    requiresAny,
    keywords: ["contacts", "directory", "address book"],
  }
}
export const nav: NavGroup[] = [
  workspace(
    "Desk",
    "Desk",
    LayoutDashboard,
    "start",
    items.filter(
      (i) =>
        i.href === "/dashboard" ||
        i.href === "/my-work" ||
        i.href === "/workflows" ||
        i.href === "/notifications",
    ),
  ),
  workspace(
    "Approvals",
    "Inbox",
    Stamp,
    "start",
    items.filter((i) => i.href === "/approvals"),
  ),
  workspace("Point of sale", "POS", Store, "Trading", [
    overview("pos"),
    ...section(
      "Checkout",
      ...byFeature("pos").map((i) => ({ ...i, title: "Registers" })),
      { ...MODULE_PAGES.pos, title: "Sales & receipts", href: "/pos/sales", icon: ReceiptText },
      { ...MODULE_PAGES.pos, title: "Shifts", href: "/pos/shifts", icon: Clock },
    ),
    ...section(
      "Setup",
      {
        ...MODULE_PAGES.pos,
        title: "Item catalog",
        href: "/pos/catalog",
        icon: PackageSearch,
        permission: { pos: ["manage"] },
      },
      {
        ...MODULE_PAGES.pos,
        title: "Register setup",
        href: "/pos/setup",
        icon: Settings,
        permission: { pos: ["manage"] },
      },
    ),
  ]),
  workspace("Inventory", "Inventory", Boxes, "Trading", [
    overview("inventory"),
    ...section(
      "Stock",
      ...byFeature("inventory").map((i) => ({
        ...i,
        title: "Products & stock",
        keywords: [...(i.keywords ?? []), "inventory"],
      })),
      {
        ...MODULE_PAGES.inventory,
        title: "Locations",
        href: "/inventory/locations",
        icon: Warehouse,
      },
      {
        ...MODULE_PAGES.inventory,
        title: "Stock movements",
        href: "/inventory/movements",
        icon: ArrowLeftRight,
      },
      {
        ...MODULE_PAGES.inventory,
        title: "New product",
        href: "/inventory/new",
        icon: Plus,
        permission: { inventory: ["manage"] },
      },
    ),
  ]),
  workspace("Contacts", "Contacts", ContactRound, "Trading", [
    contacts("Overview", "", LayoutDashboard),
    ...section(
      "Directory",
      contacts("All contacts", "/all", ContactRound),
      contacts("People", "/people", UserRound),
      contacts("Companies", "/companies", Building2),
      contacts("Customers", "/customers", Users, ["/customers"]),
      contacts("Suppliers", "/suppliers", Truck, ["/purchasing"]),
      contacts("Address book", "/addresses", MapPin),
    ),
    ...section("Reports", contacts("Directory report", "/directory", FileSpreadsheet)),
    ...section(
      "Management",
      contacts("Possible duplicates", "/duplicates", CopyCheck),
      contacts("Types & tags", "/types", Tags),
    ),
  ]),
  workspace("Sales", "Sales", ShoppingCart, "Trading", [
    overview("sales"),
    ...section("Relationships", ...byFeature("crm")),
    ...section("Fulfillment", ...byFeature("orders")),
  ]),
  workspace("Purchasing", "Buying", Truck, "Trading", [
    overview("purchasing"),
    ...byFeature("purchasing").map((i) => ({ ...i, title: "Purchasing desk" })),
    ...section(
      "Procurement",
      {
        ...MODULE_PAGES.purchasing,
        title: "Suppliers",
        href: "/purchasing/suppliers",
        icon: Users,
      },
      {
        ...MODULE_PAGES.purchasing,
        title: "Requests",
        href: "/purchasing/requests",
        icon: ClipboardList,
      },
      {
        ...MODULE_PAGES.purchasing,
        title: "Purchase orders",
        href: "/purchasing/orders",
        icon: Receipt,
      },
    ),
  ]),
  workspace("HR & leave", "HR", UsersRound, "Operations", [
    overview("hr"),
    ...byFeature("hr"),
    {
      ...MODULE_PAGES.hr,
      title: "Attendance",
      section: "Team",
      href: "/hr/time",
      icon: CalendarClock,
      permission: { hr: ["read"] },
    },
    {
      ...MODULE_PAGES.hr,
      title: "Leave requests",
      section: "Team",
      href: "/hr/leave",
      icon: CalendarDays,
      permission: { hr: ["approve"] },
    },
    {
      ...MODULE_PAGES.hr,
      title: "Payroll",
      section: "Team",
      href: "/hr/payroll",
      icon: Wallet,
      permission: { hr: ["manage"] },
      keywords: ["pay", "gross", "wages", "salary"],
    },
    {
      ...MODULE_PAGES.hr,
      title: "HR setup",
      section: "Setup",
      href: "/hr/setup",
      icon: Settings,
      permission: { hr: ["manage"] },
    },
  ]),
  workspace("Finance", "Finance", Wallet, "Operations", [
    overview("finance"),
    ...byFeature("invoicing", "payables", "expenses"),
  ]),
  workspace(
    "Services",
    "Services",
    CalendarDays,
    "Operations",
    byFeature("bookings", "memberships", "jobs"),
  ),
  workspace("Production", "Production", Factory, "Operations", [
    ...byFeature("production"),
    ...section(
      "Preparation",
      {
        ...MODULE_PAGES.production,
        title: "Planning",
        href: "/production/planning",
        icon: PackageSearch,
      },
      {
        ...MODULE_PAGES.production,
        title: "Schedule",
        href: "/production/schedule",
        icon: CalendarDays,
        keywords: ["capacity", "reservations", "machines"],
      },
      { ...MODULE_PAGES.production, title: "Recipes", href: "/production/recipes", icon: BookOpen },
    ),
    ...section(
      "Shop floor",
      {
        ...MODULE_PAGES.production,
        title: "Work orders",
        href: "/production/work-orders",
        icon: Hammer,
      },
      {
        ...MODULE_PAGES.production,
        title: "Job cards",
        href: "/production/job-cards",
        icon: ListChecks,
      },
      {
        ...MODULE_PAGES.production,
        title: "Materials & WIP",
        href: "/production/materials",
        icon: Boxes,
        keywords: ["reservations", "returns", "shortages", "work in progress"],
      },
      {
        ...MODULE_PAGES.production,
        title: "Quality control",
        href: "/production/quality",
        icon: ListChecks,
        keywords: ["inspection", "rework", "rejects", "receipts"],
      },
      {
        ...MODULE_PAGES.production,
        title: "Machines & maintenance",
        href: "/production/machines",
        icon: Factory,
        keywords: ["shifts", "service", "breakdown", "downtime"],
      },
    ),
    ...section("Reports", {
      ...MODULE_PAGES.production,
      title: "Performance",
      href: "/production/performance",
      icon: ListChecks,
      keywords: ["cost", "yield", "efficiency", "time review", "variance"],
    }),
    ...section("Setup", {
      ...MODULE_PAGES.production,
      title: "Production setup",
      href: "/production/setup",
      icon: Settings,
      permission: { production: ["read", "manage"] },
      keywords: ["stations", "routes", "release review"],
    }),
  ]),
  workspace("Work", "Work", FolderKanban, "Operations", [
    ...section("Coordination", ...byFeature("tasks", "projects")),
    ...section("Resources", ...byFeature("files", "forms")),
  ]),
  workspace(
    "Settings",
    "Settings",
    Settings,
    "end",
    items.filter((i) => i.href.startsWith("/settings/")),
  ),
]
