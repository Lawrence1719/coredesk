"use client"

import { addressInput } from "@templates/db/address"
import type { Features } from "@templates/features/definitions"
import { confirmForm } from "@templates/ui/confirm"
import { ActionForm, Choice, ErrorText, FormActions, Input, SubmitButton } from "@templates/ui/form"
import { useRouter } from "next/navigation"
import { type ReactNode, useState, useTransition } from "react"
import { setFeaturesAction } from "@/app/actions/features"
import { DocumentBranding } from "./document-branding"

function Toggle({
  name,
  defaultChecked,
  title,
  description,
}: {
  name: string
  defaultChecked: boolean
  title: string
  description: ReactNode
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm has-[:checked]:border-primary/40 has-[:checked]:bg-primary/5">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="mt-0.5 size-4 accent-[var(--color-primary)]"
      />
      <span className="grid gap-0.5">
        <span className="font-medium">{title}</span>
        <span className="text-muted-foreground">{description}</span>
      </span>
    </label>
  )
}

/** Save only visible policy groups, never module selections. */
export function FeaturesForm({
  initial,
  currencies,
  orgId,
}: {
  orgId: string
  initial: Features
  currencies: string[]
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [logoPending, setLogoPending] = useState(false)
  const [state, setState] = useState<{ ok: boolean; error?: string } | null>(null)
  return (
    <ActionForm
      pending={pending}
      className="grid gap-8"
      onSubmit={async (e) => {
        e.preventDefault()
        if (logoPending) return
        const f = new FormData(e.currentTarget)
        const on = (k: string) => f.get(k) === "on"
        const companyAddress = addressInput().safeParse(f.get("documents.addressBook") ?? "[]")
        if (!companyAddress.success) {
          setState({
            ok: false,
            error: companyAddress.error.issues[0]?.message ?? "Check the company address.",
          })
          return
        }
        const patch = {
          business: {
            currency: String(f.get("currency") ?? ""),
            timeZone: String(f.get("timeZone") ?? "").trim(),
          },
          documents: {
            name: String(f.get("documents.name") ?? ""),
            details: String(f.get("documents.details") ?? ""),
            addressBook: companyAddress.data,
            footer: String(f.get("documents.footer") ?? ""),
            logo: String(f.get("documents.logo") ?? ""),
            accent: String(f.get("documents.accent") ?? ""),
          },
          approvals: { enabled: on("approvals.enabled"), allowSelfApproval: on("approvals.self") },
          purchasing: initial.modules.purchasing
            ? {
                requireRequest: on("purchasing.requireRequest"),
                quotes: String(
                  f.get("purchasing.quotes") ?? "never",
                ) as Features["purchasing"]["quotes"],
                quotesAboveCents: Math.round(Number(f.get("purchasing.quotesAbove") || 0) * 100),
                quotesMin: Number(f.get("purchasing.quotesMin") || 2),
                receivingQc: on("purchasing.qc"),
                partialReceipts: on("purchasing.partial"),
                overReceiptPercent: Number(f.get("purchasing.over") || 0),
                autoRequestOnLowStock: on("purchasing.auto"),
              }
            : undefined,
          payables: initial.modules.payables
            ? {
                matching: String(
                  f.get("payables.matching") ?? "three_way",
                ) as Features["payables"]["matching"],
                priceTolerancePercent: Number(f.get("payables.priceTol") || 0),
                qtyTolerancePercent: Number(f.get("payables.qtyTol") || 0),
                onMismatch: String(
                  f.get("payables.onMismatch") ?? "hold",
                ) as Features["payables"]["onMismatch"],
                defaultTermsDays: Number(f.get("payables.terms") || 30),
              }
            : undefined,
          production: initial.modules.production
            ? {
                consumption: String(
                  f.get("production.consumption") ?? "backflush",
                ) as Features["production"]["consumption"],
                costing: String(
                  f.get("production.costing") ?? "materials_labour",
                ) as Features["production"]["costing"],
                overheadPercent: Number(f.get("production.overhead") || 0),
                updateProductCost: on("production.updateCost"),
                overProducePercent: Number(f.get("production.over") || 0),
                autoWorkOrderOnLowStock: on("production.auto"),
                workOrdersFromSalesOrders: on("production.mto"),
                requestShortagesOnRelease: on("production.request"),
              }
            : undefined,
          jobs: initial.modules.jobs
            ? {
                stages: String(f.get("jobs.stages") ?? "")
                  .split("\n")
                  .map((x) => x.trim())
                  .filter(Boolean),
                requireSignOff: on("jobs.signOff"),
                pricing: String(f.get("jobs.pricing") ?? "fixed") as Features["jobs"]["pricing"],
                markupPercent: Number(f.get("jobs.markup") || 0),
                depositPercent: Number(f.get("jobs.deposit") || 0),
                labourRateCents: Math.round(Number(f.get("jobs.rate") || 0) * 100),
              }
            : undefined,
          automation: {
            ...(initial.modules.crm && initial.modules.orders
              ? { wonDealCreatesOrder: on("automation.dealOrder") }
              : {}),
            ...(initial.modules.pos ? { posJournal: on("automation.posJournal") } : {}),
          },
        }
        if (
          !(await confirmForm(e.currentTarget, {
            title: "Apply changes across the organization?",
            description: "These settings affect how your team works in the enabled modules.",
            confirmLabel: "Apply changes",
          }))
        )
          return
        start(async () => {
          const r = await setFeaturesAction(patch, orgId)
          setState(r.ok ? { ok: true } : { ok: false, error: r.error })
          if (r.ok) router.refresh()
        })
      }}
    >
      <section className="grid gap-3">
        <div>
          <h2 className="font-semibold">Business</h2>
          <p className="text-sm text-muted-foreground">
            Where new modules start. Modules with their own settings keep them.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice label="Currency" name="currency" defaultValue={initial.business.currency}>
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Choice>
          <Input
            label="Time zone"
            placeholder="Asia/Manila"
            name="timeZone"
            defaultValue={initial.business.timeZone}
            hint="e.g. Asia/Manila, Europe/London"
            maxLength={64}
          />
        </div>
      </section>

      <DocumentBranding
        initial={initial.documents}
        pending={pending || logoPending}
        setPending={setLogoPending}
      />
      <section className="grid gap-3">
        <div>
          <h2 className="font-semibold">Approvals</h2>
          <p className="text-sm text-muted-foreground">
            Who signs off is set in{" "}
            <a href="/settings/approvals" className="underline underline-offset-2">
              approval rules
            </a>
            . With no matching rule, things go straight through.
          </p>
        </div>
        <div className="grid gap-2">
          <Toggle
            name="approvals.enabled"
            defaultChecked={initial.approvals.enabled}
            title="Use approvals"
            description="Off: everything is approved as soon as it's submitted, whatever the rules say."
          />
          <Toggle
            name="approvals.self"
            defaultChecked={initial.approvals.allowSelfApproval}
            title="Let people approve their own requests"
            description="Off: nobody can approve their own request, including a sole owner. Requests wait for another eligible reviewer."
          />
        </div>
      </section>

      {initial.modules.purchasing && (
        <section className="grid gap-3">
          <div>
            <h2 className="font-semibold">Purchasing</h2>
            <p className="text-sm text-muted-foreground">
              How this business buys. Used when the Purchasing module is on.
            </p>
          </div>
          <div className="grid gap-2">
            <Toggle
              name="purchasing.requireRequest"
              defaultChecked={initial.purchasing.requireRequest}
              title="Every purchase order starts as a request"
              description="Off: buyers can also order straight from a supplier."
            />
            <Toggle
              name="purchasing.auto"
              defaultChecked={initial.purchasing.autoRequestOnLowStock}
              title="Ask for low-stock products automatically"
              description="Products you buy, at their reorder point, are added to a draft request for someone to send."
            />
            <Toggle
              name="purchasing.qc"
              defaultChecked={initial.purchasing.receivingQc}
              title="Check goods at receiving"
              description="Record accepted and rejected quantities. Rejected goods aren't stocked and stay due."
            />
            <Toggle
              name="purchasing.partial"
              defaultChecked={initial.purchasing.partialReceipts}
              title="Accept deliveries in parts"
              description="Off: a delivery must bring everything still due."
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <Choice
              label="Supplier quotes"
              name="purchasing.quotes"
              defaultValue={initial.purchasing.quotes}
            >
              <option value="never">Not needed</option>
              <option value="above">Above an amount</option>
              <option value="always">Always</option>
            </Choice>
            <Input
              label="Quotes from (amount)"
              name="purchasing.quotesAbove"
              inputMode="decimal"
              defaultValue={(initial.purchasing.quotesAboveCents / 100).toFixed(2)}
              hint="With “above an amount”"
            />
            <Input
              label="Quotes needed"
              placeholder="2"
              name="purchasing.quotesMin"
              type="number"
              min={1}
              max={5}
              defaultValue={initial.purchasing.quotesMin}
            />
            <Input
              label="Over-delivery allowed (%)"
              placeholder="0"
              name="purchasing.over"
              type="number"
              min={0}
              max={100}
              defaultValue={initial.purchasing.overReceiptPercent}
            />
          </div>
        </section>
      )}

      {initial.modules.payables && (
        <section className="grid gap-3">
          <div>
            <h2 className="font-semibold">Bills to pay</h2>
            <p className="text-sm text-muted-foreground">
              How supplier bills are checked against purchase orders before they can be paid.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Choice
              label="Check bills"
              name="payables.matching"
              defaultValue={initial.payables.matching}
              className="lg:col-span-2"
            >
              <option value="three_way">Against the order and what arrived (three-way)</option>
              <option value="two_way">Against the order (two-way)</option>
              <option value="none">Don&apos;t check</option>
            </Choice>
            <Choice
              label="When it doesn't match"
              name="payables.onMismatch"
              defaultValue={initial.payables.onMismatch}
            >
              <option value="hold">Hold it for someone to release</option>
              <option value="block">Refuse it</option>
            </Choice>
            <Input
              label="Price leeway (%)"
              placeholder="0"
              name="payables.priceTol"
              type="number"
              min={0}
              max={100}
              defaultValue={initial.payables.priceTolerancePercent}
            />
            <Input
              label="Quantity leeway (%)"
              placeholder="0"
              name="payables.qtyTol"
              type="number"
              min={0}
              max={100}
              defaultValue={initial.payables.qtyTolerancePercent}
            />
            <Input
              label="Pay within (days)"
              placeholder="30"
              name="payables.terms"
              type="number"
              min={0}
              max={365}
              defaultValue={initial.payables.defaultTermsDays}
              hint="When a supplier has no terms"
            />
          </div>
        </section>
      )}

      {initial.modules.production && (
        <section className="grid gap-3">
          <div>
            <h2 className="font-semibold">Production</h2>
            <p className="text-sm text-muted-foreground">
              How making things works. Used when the Production module is on.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Choice
              label="Materials are used"
              name="production.consumption"
              defaultValue={initial.production.consumption}
            >
              <option value="backflush">Automatically, when output is reported</option>
              <option value="manual">When someone takes them from stock</option>
            </Choice>
            <Choice
              label="A made product costs"
              name="production.costing"
              defaultValue={initial.production.costing}
            >
              <option value="materials">Materials only</option>
              <option value="materials_labour">Materials and labour</option>
              <option value="full">Materials, labour and overhead</option>
            </Choice>
            <Input
              label="Overhead (%)"
              placeholder="0"
              name="production.overhead"
              type="number"
              min={0}
              max={500}
              defaultValue={initial.production.overheadPercent}
              hint="With full costing"
            />
            <Input
              label="Over-production allowed (%)"
              placeholder="0"
              name="production.over"
              type="number"
              min={0}
              max={100}
              defaultValue={initial.production.overProducePercent}
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Toggle
              name="production.updateCost"
              defaultChecked={initial.production.updateProductCost}
              title="Update the product's cost after each batch"
              description="Its cost follows what the last batch actually cost."
            />
            <Toggle
              name="production.auto"
              defaultChecked={initial.production.autoWorkOrderOnLowStock}
              title="Make ahead automatically"
              description="Products made ahead get a draft work order at their reorder point."
            />
            <Toggle
              name="production.mto"
              defaultChecked={initial.production.workOrdersFromSalesOrders}
              title="Make to order"
              description="Confirmed customer orders get draft work orders for products made to order."
            />
            <Toggle
              name="production.request"
              defaultChecked={initial.production.requestShortagesOnRelease}
              title="Ask for short materials on release"
              description="Releasing a work order sends Purchasing a request for what's short."
            />
          </div>
        </section>
      )}

      {initial.modules.jobs && (
        <section className="grid gap-3">
          <div>
            <h2 className="font-semibold">Jobs</h2>
            <p className="text-sm text-muted-foreground">
              Custom work for customers. Used when the Jobs module is on; each job keeps the
              settings it started with.
            </p>
          </div>
          <div className="grid gap-3 lg:grid-cols-[16rem_1fr]">
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Stages, one per line</span>
              <textarea
                placeholder={"Design\nProduction\nDelivery"}
                name="jobs.stages"
                rows={6}
                defaultValue={initial.jobs.stages.join("\n")}
                className="rounded-md border bg-transparent px-3 py-2 text-sm"
              />
            </label>
            <div className="grid content-start gap-3">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Choice
                  label="New jobs bill"
                  name="jobs.pricing"
                  defaultValue={initial.jobs.pricing}
                >
                  <option value="fixed">A fixed price</option>
                  <option value="cost_plus">Cost plus markup</option>
                </Choice>
                <Input
                  label="Markup (%)"
                  placeholder="10"
                  name="jobs.markup"
                  type="number"
                  min={0}
                  max={1000}
                  defaultValue={initial.jobs.markupPercent}
                />
                <Input
                  label="Deposit (%)"
                  placeholder="20"
                  name="jobs.deposit"
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={initial.jobs.depositPercent}
                  hint="Of a fixed price, on start"
                />
                <Input
                  label="Labour per hour"
                  name="jobs.rate"
                  inputMode="decimal"
                  defaultValue={(initial.jobs.labourRateCents / 100).toFixed(2)}
                />
              </div>
              <Toggle
                name="jobs.signOff"
                defaultChecked={initial.jobs.requireSignOff}
                title="Customer signs off before a job is completed"
                description="After the last stage, the job waits for the customer's sign-off."
              />
            </div>
          </div>
        </section>
      )}

      {initial.modules.pos && (
        <section className="grid gap-3">
          <h2 className="font-semibold">POS accounting</h2>
          <Toggle
            name="automation.posJournal"
            defaultChecked={initial.automation.posJournal}
            title="Record sales and cost of goods sold"
            description="Starts with new receipts. Set a nonzero cost for each tracked product to see gross profit. Turning this off pauses posting and hides reports without deleting history."
          />
        </section>
      )}

      {initial.modules.crm && initial.modules.orders && (
        <section className="grid gap-3">
          <div>
            <h2 className="font-semibold">Automation</h2>
            <p className="text-sm text-muted-foreground">
              What happens by itself when something happens elsewhere. Every run is in the{" "}
              <a href="/settings/events" className="underline underline-offset-2">
                event log
              </a>
              .
            </p>
          </div>
          <Toggle
            name="automation.dealOrder"
            defaultChecked={initial.automation.wonDealCreatesOrder}
            title="A won deal becomes a draft order"
            description="Needs the Orders module. One order per deal."
          />
        </section>
      )}

      <FormActions>
        <SubmitButton disabled={logoPending}>Save</SubmitButton>
        {state?.ok && <span className="text-sm text-success">Saved</span>}
        <ErrorText>{state?.ok === false ? state.error : null}</ErrorText>
      </FormActions>
    </ActionForm>
  )
}
