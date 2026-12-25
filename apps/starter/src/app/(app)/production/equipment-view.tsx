import { can } from "@templates/auth/guards"
import { equipmentBoard } from "@templates/production"
import { PageHeader } from "@templates/ui/card"
import { redirect } from "next/navigation"
import { Equipment } from "@/components/equipment"
import { deskAccess } from "@/lib/desk-access"

export async function EquipmentView({ schedule = false }: { schedule?: boolean }) {
  const desk = await deskAccess()
  if (!desk.allowed.includes(schedule ? "/production/schedule" : "/production/machines"))
    redirect("/dashboard")
  const [board, manage, book, maintain] = await Promise.all([
    equipmentBoard(desk),
    can({ production: ["manage"] }),
    can({ production: ["schedule"] }),
    can({ production: ["maintain"] }),
  ])
  return (
    <>
      <PageHeader
        title={schedule ? "Production schedule" : "Machines & maintenance"}
        description={
          schedule
            ? "Review the earliest finish for each operation. A suggestion holds no capacity until you book it."
            : "Register equipment at its station, publish working hours and record downtime."
        }
      />
      <Equipment
        org={desk.orgId}
        board={board}
        rights={{ manage, book, maintain }}
        schedule={schedule}
      />
    </>
  )
}
