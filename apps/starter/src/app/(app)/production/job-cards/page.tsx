import { can } from "@templates/auth/guards"
import { jobCards } from "@templates/production"
import { PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import { redirect } from "next/navigation"
import { CardList } from "@/components/shop-floor"
import { deskAccess } from "@/lib/desk-access"

export const metadata = { title: "Job cards" }
export default async function CardsPage() {
  const desk = await deskAccess()
  if (!desk.allowed.includes("/production/job-cards")) redirect("/dashboard")
  const cards = await jobCards(desk)
  const dispatch = await can({ production: ["dispatch"] })
  return (
    <>
      <PageHeader
        title={dispatch ? "Job cards" : "My job cards"}
        description={
          dispatch
            ? "Assign each operation to an operator at its stock location. Open the order to report finished goods."
            : "Start your assigned operation and hand off units as you finish them. Pause before switching jobs."
        }
      />
      {cards.length ? (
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
