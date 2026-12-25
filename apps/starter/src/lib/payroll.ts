import "server-only"
import { payrollDesk } from "@templates/hr"
import { requireModulePermission } from "./module-access"

export async function payrollReview(week?: string, overtime?: string, frequency?: string) {
  const ctx = await requireModulePermission("hr", { hr: ["manage"] })
  return payrollDesk(ctx, { week, overtime, frequency })
}
