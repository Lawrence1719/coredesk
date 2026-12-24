import "server-only"
import { awaitingExecution, inbox } from "@templates/approvals"
import { can } from "@templates/auth/guards"
import { scopedAccess } from "@templates/db/scope"
import type { deskAccess } from "./desk-access"

// Keep Dashboard, My Work and Inbox on the same actionable requests.
// An assigned review is independent of permission to open the source document.
export async function approvalQueues(desk: Awaited<ReturnType<typeof deskAccess>>) {
  const pos = desk.allowed.includes("/pos")
  const inventory = desk.allowed.includes("/inventory")
  const retail = pos || inventory
  // The broad check controls discovery. awaitingExecution separately checks
  // the actual sites and the original requester's current assignment.
  async function mayExecute(module: "pos" | "inventory") {
    const grant = await scopedAccess(desk, module + ".execute")
    if (grant.scoped) return grant.allowed
    return module === "pos" ? can({ pos: ["refund"] }) : can({ inventory: ["adjust"] })
  }
  const [review, execution, own, refund, adjust] = await Promise.all([
    inbox(desk),
    retail ? awaitingExecution(desk) : [],
    retail ? awaitingExecution(desk, "own") : [],
    pos && mayExecute("pos"),
    inventory && mayExecute("inventory"),
  ])
  const ready = own.filter(
    (r) => (r.docType === "pos_refund" && refund) || (r.docType === "stock_variance" && adjust),
  )
  return { review, execution, ready, canComplete: refund || adjust }
}
