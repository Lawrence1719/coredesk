import { can, requirePermission } from "@templates/auth/guards"
import { productionOptions } from "@templates/production"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { WorkOrderForm } from "@/components/production"

export const metadata: Metadata = { title: "New work order" }

export default async function NewWorkOrderPage({
  searchParams,
}: PageProps<"/production/work-orders/new">) {
  const { orgId, user } = await requirePermission({ production: ["write"] }).catch(() =>
    redirect("/production"),
  )
  const [o, sp] = await Promise.all([productionOptions(orgId, user), searchParams])
  const preset = typeof sp.product === "string" ? sp.product : ""
  return (
    <>
      <PageHeader
        title="New work order"
        description="Materials and labour come from the product's recipe."
      />
      {o.makeable.length === 0 ? (
        <EmptyState
          className="rounded-xl border"
          title="No product has a recipe yet."
          description="A work order needs a product with a recipe."
          actions={
            (await can({ production: ["manage"] })) ? (
              <Link href="/production/recipes" className="underline underline-offset-2">
                Add a recipe
              </Link>
            ) : (
              <span className="text-muted-foreground">
                Ask a production manager to add a recipe.
              </span>
            )
          }
        />
      ) : (
        <Card className="min-w-0 p-4 sm:p-6">
          <WorkOrderForm
            id={null}
            products={o.makeable}
            locations={o.locations}
            initial={{
              productId: o.makeable.some((p) => p.id === preset) ? preset : "",
              quantity: "1",
              locationId: o.locations.length === 1 ? (o.locations[0]?.id ?? "") : "",
              dueOn: "",
              notes: "",
            }}
          />
        </Card>
      )}
    </>
  )
}
