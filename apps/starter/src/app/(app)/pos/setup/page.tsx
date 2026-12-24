import { ExportMenu } from "@templates/ui/export-menu"
import { EmptyState } from "@templates/ui/states"
import Link from "next/link"
import { SpreadsheetImport } from "@/components/spreadsheet-import"
import { recordFields } from "@/lib/custom-record"
import "@/lib/retail"

import { can, requirePermission } from "@templates/auth/guards"
import { listCatalogItems } from "@templates/catalog"
import { getFeatures } from "@templates/features"
import { listLocations } from "@templates/inventory"
import { getPosSettings, listRegisters } from "@templates/pos"
import { Card, PageHeader } from "@templates/ui/card"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import {
  CatalogItemForm,
  PosSettingsForm,
  RegisterForm,
  RegisterRow,
  StartTrackingForm,
} from "@/components/pos"

export const metadata: Metadata = { title: "Point-of-sale setup" }

export default async function PosSetupPage() {
  const ctx = await requirePermission({ pos: ["manage"] }).catch(() => redirect("/pos"))
  const { modules } = await getFeatures(ctx.orgId)
  const [settings, registers, locations] = await Promise.all([
    getPosSettings(ctx),
    listRegisters(ctx, { includeArchived: true }),
    modules.inventory ? listLocations(ctx) : [],
  ])
  const goods =
    modules.inventory && (await can({ inventory: ["manage", "adjust"] }))
      ? (await listCatalogItems(ctx, settings.currency))
          .filter((i) => i.kind === "good")
          .map((i) => ({ id: i.id, name: i.sku + " · " + i.name + " (" + i.unit + ")" }))
      : []
  const locs = locations.map((l) => ({ id: l.id, name: l.name }))

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <PageHeader
        title="Point-of-sale setup"
        description="Registers, tax, discounts and what the receipt says."
      />

      <Card className="grid gap-4 p-5">
        <div>
          <h2 className="font-semibold">Registers</h2>
          <p className="text-sm text-muted-foreground">
            Select a stock location for tracked products, or choose no stock tracking for goods and
            services.
          </p>
        </div>
        <RegisterForm id={null} locations={locs} />
        {registers.length > 0 && (
          <ul className="divide-y border-t">
            {registers.map((r) => (
              <RegisterRow key={r.id} register={r} locations={locs} />
            ))}
          </ul>
        )}
      </Card>

      <Card className="grid gap-4 p-5" id="add-item">
        <div>
          <h2 className="font-semibold">Items without stock tracking</h2>
          <p className="text-sm text-muted-foreground">
            Add a service or a good that doesn't need a stock count. It will be available across
            registers using {settings.currency}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="text-sm font-medium underline underline-offset-4" href="/pos/catalog">
            Manage items
          </Link>
          <SpreadsheetImport key={ctx.orgId} orgId={ctx.orgId} kind="catalog" />
          <ExportMenu href="/pos/catalog/export" />
        </div>
        <CatalogItemForm
          currency={settings.currency}
          custom={await recordFields(ctx.orgId, "catalog_item")}
        />
      </Card>

      {goods.length > 0 && (
        <Card className="grid gap-4 p-5">
          <div>
            <h2 className="font-semibold">Start stock tracking</h2>
            <p className="text-sm text-muted-foreground">
              Close all shifts and count what you have now. Earlier sales and refunds stay
              unchanged. Future sales require a register with a stock location.
            </p>
          </div>
          {locs.length > 0 ? (
            <StartTrackingForm
              custom={await recordFields(ctx.orgId, "product")}
              items={goods}
              locations={locs}
              currency={settings.currency}
            />
          ) : (
            <EmptyState compact className="p-0" title="Add a stock location in Inventory first." />
          )}
        </Card>
      )}
      <Card className="grid gap-4 p-5">
        <div>
          <h2 className="font-semibold">Till settings</h2>
          <p className="text-sm text-muted-foreground">
            The till only shows products priced in this currency.
          </p>
        </div>
        <PosSettingsForm
          staffEnabled={modules.hr}
          initial={{
            receiptPrefix: settings.receiptPrefix,
            currency: settings.currency,
            taxRate: String(settings.taxRateBp / 100),
            pricesIncludeTax: settings.pricesIncludeTax,
            requireClockIn: settings.requireClockIn,
            maxDiscount: String(settings.maxDiscountBp / 100),
            timeZone: settings.timeZone,
            receiptHeader: settings.receiptHeader ?? "",
            receiptFooter: settings.receiptFooter ?? "",
          }}
        />
      </Card>
    </div>
  )
}
