import { recordFields } from "./custom-record"
import "server-only"
import { MODULE_LABELS, MODULES, type ModuleKey } from "@templates/core/modules"
import { db } from "@templates/db"
import { catalogItem, location, posRegister, posSettings, product } from "@templates/db/schema"
import {
  FeaturesError,
  getFeatures,
  isOrgOwner,
  setupVersion,
  teamReviewKey,
} from "@templates/features"
import { and, eq } from "drizzle-orm"

type GuideKey = Exclude<ModuleKey, "inventory" | "pos">
type Link = { href: string; label: string }
type Guide = { instructions: string; links: Link[] }
const link = (label: string, href: string) => ({ label, href })
const policies = link("Business policies", "/settings/features")
const approvals = link("Approval rules", "/settings/approvals")

// Adding a catalog module must also give owners a setup path. Guidance is
// intentionally separate from the verifiable record steps below.
const guides = {
  crm: {
    instructions:
      "Add a customer or company. Check the contact details your team needs before creating deals.",
    links: [link("Customers", "/customers"), link("New customer", "/customers/new")],
  },
  invoicing: {
    instructions:
      "Check the invoice prefix, payment terms and the business details printed on each invoice.",
    links: [link("Invoice settings", "/invoices/settings")],
  },
  orders: {
    instructions:
      "Review how your team will enter orders and confirm deliveries. Check the customer and product choices before confirming an order.",
    links: [link("Sales orders", "/orders")],
  },
  purchasing: {
    instructions:
      "Add suppliers, then choose when a request or competing quotes are required. Check your receiving policy.",
    links: [link("Suppliers", "/purchasing/suppliers"), policies, approvals],
  },
  payables: {
    instructions:
      "Set payment terms and decide how to handle bills that differ from orders or receipts.",
    links: [policies, approvals, link("Supplier bills", "/payables/bills")],
  },
  production: {
    instructions:
      "Choose how to record materials and costs. Basic needs only a recipe. For job cards, add stations and publish a route for the recipe and location before release. Preset changes apply to new drafts only.",
    links: [
      policies,
      link("Recipes", "/production/recipes"),
      link("Production setup", "/production/setup"),
    ],
  },
  jobs: {
    instructions:
      "Review job stages, deposits and pricing. Decide whether a customer must sign off before billing.",
    links: [policies, link("Jobs", "/jobs")],
  },
  bookings: {
    instructions:
      "Add a service, assign the people or rooms it needs and set their available hours. Check the booking page before sharing it.",
    links: [link("Booking setup", "/bookings/setup")],
  },
  memberships: {
    instructions:
      "Define a plan, its price and duration. Review renewal and check-in settings before enrolling members.",
    links: [link("Plans and settings", "/memberships/plans")],
  },
  hr: {
    instructions:
      "Set the working week, add departments and check leave types and holidays before entering employee records.",
    links: [link("HR setup", "/hr/setup"), link("Staff", "/hr")],
  },
  tasks: {
    instructions:
      "Decide who assigns work. Check that each responsible person can see their tasks and due dates.",
    links: [link("Tasks", "/tasks"), link("Team roles", "/settings/roles")],
  },
  projects: {
    instructions: "Create a board for a real project and confirm who can manage it.",
    links: [link("Projects", "/projects")],
  },
  files: {
    instructions:
      "Check who can upload, read and delete shared documents before adding business files.",
    links: [link("Team roles", "/settings/roles"), link("Shared files", "/files")],
  },
  forms: {
    instructions:
      "Create a draft intake form, check required fields and decide who can view responses before sharing a link.",
    links: [link("Forms", "/forms")],
  },
  expenses: {
    instructions:
      "Decide who submits and reviews expenses. Set approval thresholds and confirm which currency applies.",
    links: [approvals, link("Expenses", "/expenses")],
  },
} satisfies Record<GuideKey, Guide>

export type SetupStep = Guide & {
  id: GuideKey | "business" | "team" | "location" | "product" | "register" | "item"
  module?: ModuleKey
  title: string
  complete: boolean
  record?: string
}
type Actor = { orgId: string; user: { id: string } }
export async function businessSetup(ctx: Actor) {
  if (!(await isOrgOwner(ctx))) throw new FeaturesError("Only owners can manage setup.", 403)
  const { orgId } = ctx
  const f = await getFeatures(orgId)
  const { modules, business } = f
  const steps: SetupStep[] = []
  const enabled = MODULES.filter((k) => modules[k])
  const reviewed = (k: string) => f.setup.reviewed.includes(k)
  const [till] = modules.pos
    ? await db
        .select({ currency: posSettings.currency, timeZone: posSettings.timeZone })
        .from(posSettings)
        .where(eq(posSettings.orgId, orgId))
    : []
  const currency = till?.currency ?? business.currency
  const locations = modules.inventory
    ? await db
        .select({ id: location.id, name: location.name })
        .from(location)
        .where(and(eq(location.orgId, orgId), eq(location.status, "active")))
        .orderBy(location.name)
    : []
  if (enabled.length)
    steps.push({
      id: "business",
      title: "Business defaults",
      complete: reviewed("business"),
      instructions:
        "Choose the currency and time zone for this business. Existing module settings and past transactions stay unchanged.",
      links: [],
    })
  if (modules.inventory) {
    const [first] = await db
      .select({ name: product.name, sku: product.sku })
      .from(product)
      .where(
        and(
          eq(product.orgId, orgId),
          eq(product.status, "active"),
          modules.pos ? eq(product.currency, currency) : undefined,
        ),
      )
      .orderBy(product.name)
      .limit(1)
    const [untracked] =
      modules.pos && !first
        ? await db
            .select({ id: catalogItem.id })
            .from(catalogItem)
            .where(
              and(
                eq(catalogItem.orgId, orgId),
                eq(catalogItem.kind, "good"),
                eq(catalogItem.status, "active"),
                eq(catalogItem.currency, currency),
              ),
            )
            .limit(1)
        : []
    steps.push(
      {
        id: "location",
        module: "inventory",
        title: "Stock location",
        instructions: "Name the first place you keep stock. You can add more locations later.",
        complete: locations.length > 0,
        record: locations[0]?.name,
        links: [link("Manage locations", "/inventory/locations")],
      },
      {
        id: "product",
        module: "inventory",
        title: "Stock product",
        instructions: untracked
          ? "Already selling this good? Start stock tracking in POS setup to keep its SKU and sales history. Use this form only for a new product."
          : `Add a product priced in ${currency}. It starts at zero stock. Receive actual quantities in Inventory when you’re ready.`,
        complete: !!first,
        record: first ? `${first.name} · ${first.sku}` : undefined,
        links: [
          ...(untracked ? [link("Start tracking in POS setup", "/pos/setup")] : []),
          link("Products and stock", "/inventory"),
        ],
      },
    )
  }
  if (modules.pos) {
    const registers = await db
      .select({ name: posRegister.name, locationId: posRegister.locationId })
      .from(posRegister)
      .where(and(eq(posRegister.orgId, orgId), eq(posRegister.status, "active")))
      .orderBy(posRegister.name)
    const first = registers.find(
      (r) => !modules.inventory || locations.some((l) => r.locationId === l.id),
    )
    const source = locations.find((l) => l.id === first?.locationId)
    steps.push({
      id: "register",
      module: "pos",
      title: "Sales register",
      complete: !!first,
      instructions: modules.inventory
        ? "Connect a register to the location it sells from. To link an existing register instead, edit it in POS setup."
        : "Name the register your cashier will use for sales and refunds. No stock location is required.",
      record: first ? first.name + (source ? " · " + source.name : "") : undefined,
      links: [link("POS setup", "/pos/setup")],
    })
    if (!modules.inventory) {
      const [item] = await db
        .select({ name: catalogItem.name, sku: catalogItem.sku })
        .from(catalogItem)
        .where(
          and(
            eq(catalogItem.orgId, orgId),
            eq(catalogItem.status, "active"),
            eq(catalogItem.currency, currency),
          ),
        )
        .limit(1)
      steps.push({
        id: "item",
        module: "pos",
        title: "Item to sell",
        complete: !!item,
        instructions: `Add a service or untracked good in ${currency}. Selling it will not change stock.`,
        record: item ? `${item.name} · ${item.sku}` : undefined,
        links: [link("POS setup", "/pos/setup")],
      })
    }
  }
  for (const id of Object.keys(guides) as GuideKey[]) {
    if (modules[id])
      steps.push({
        id,
        module: id,
        title: MODULE_LABELS[id].title,
        complete: reviewed(id),
        ...guides[id],
      })
  }
  if (enabled.length)
    steps.push({
      id: "team",
      title: "Team and approvals",
      complete: reviewed(teamReviewKey(f)),
      instructions:
        "Check who can work in each module and which changes need a second person’s approval. If you work alone, check that no rule will leave requests waiting for another reviewer.",
      links: [
        link("Team members", "/settings/organization"),
        link("Roles", "/settings/roles"),
        ...(modules.pos || modules.inventory ? [link("Site access", "/settings/access")] : []),
        approvals,
      ],
    })
  return {
    orgId,
    version: setupVersion(f),
    productFields: modules.inventory ? await recordFields(orgId, "product") : null,
    itemFields: modules.pos ? await recordFields(orgId, "catalog_item") : null,
    steps,
    business,
    currency,
    till,
    locations,
    inventory: modules.inventory,
    pos: modules.pos,
  }
}
export type SetupData = Awaited<ReturnType<typeof businessSetup>>
