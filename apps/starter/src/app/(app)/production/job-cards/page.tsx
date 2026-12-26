import { can } from "@coredesk/auth/guards"
import { jobCards } from "@coredesk/production"
import { PageHeader } from "@coredesk/ui/card"
import { EmptyState } from "@coredesk/ui/states"
import Link from "next/link"
import { redirect } from "next/navigation"
import { ProductionScan } from "@/components/camera-scan"
import { CardList } from "@/components/shop-floor"
import { deskAccess } from "@/lib/desk-access"

export const metadata = { title: "Job cards" }
export default async function CardsPage({ searchParams }: PageProps<"/production/job-cards">) {
  const desk = await deskAccess()
  if (!desk.allowed.includes("/production/job-cards")) redirect("/dashboard")
  const { card } = await searchParams
  const allowed = await jobCards(desk)
  const cards = card ? allowed.filter((c) => c.id === card) : allowed
  const dispatch = await can({ production: ["dispatch"] })
  return (
    <>
      <PageHeader
        actions={<ProductionScan />}
        title={dispatch ? "Job cards" : "My job cards"}
        description={
          dispatch
            ? "Assign each operation to an operator at its stock location. Open the order to report finished goods."
            : "Start your assigned operation and hand off units as you finish them. Pause before switching jobs."
        }
      />
      {card && (
        <Link href="/production/job-cards" className="text-sm underline">
          Show all job cards
        </Link>
      )}
      {card && !cards.length ? (
        <EmptyState
          title="Job card unavailable"
          description="Check the label, assignment and work order status."
        />
      ) : cards.length ? (
        <CardList org={desk.orgId} cards={cards} active links />
      ) : (
        <EmptyState
          title={dispatch ? "No released work yet" : "No assignments yet"}
          description={
            dispatch
              ? "Release a work order with a station route to create cards."
              : "Your dispatcher can assign a released operation to you."
          }
        />
      )}
    </>
  )
}
