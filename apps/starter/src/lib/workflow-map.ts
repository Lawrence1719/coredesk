import "server-only"
import { can } from "@templates/auth/guards"
import { scopedAccess } from "@templates/db/scope"
import { type Step, workflows } from "@/config/workflows"
import { deskAccess } from "./desk-access"
import { canViewPosPerformance } from "./pos-performance"

type Desk = Awaited<ReturnType<typeof deskAccess>>

// A role or site grant cannot prove that a specific request is assigned.
// Only the Inbox resolves that, so conditional reviews never count as "mine".
async function destination(step: Step, desk: Desk) {
  const { href, access, siteRight } = step
  if (!href || !desk.allowed.includes(href) || !access || access === "automatic") return null
  if (access === "pos-performance") return (await canViewPosPerformance(desk)) ? href : null
  // Production checks site scope alongside completion rights. Jobs additionally
  // requires the Inventory permission, independently of the job logging grant.
  if (step.stockAccess === "site" && !(await scopedAccess(desk, "inventory.move")).allowed)
    return null
  if (
    step.stockAccess === "move" &&
    (!desk.features.modules.inventory || !(await can({ inventory: ["move"] })))
  )
    return null
  if (siteRight) {
    const grant = await scopedAccess(desk, siteRight)
    if (grant.scoped) return grant.allowed ? href : null
  }
  return access === "assigned" || (await can(access)) ? href : null
}

export async function loadWorkflow(id?: unknown, emphasis?: unknown) {
  const desk = await deskAccess()
  const available = workflows(desk.features, desk.floor).filter((f) =>
    f.sources.some((href) => desk.allowed.includes(href)),
  )
  const options = available.map(({ id, title }) => ({ id, title }))
  const flow = available.find((f) => f.id === id) ?? available[0]
  if (!flow) return { options, flow: null, focus: "all", lanes: [] }
  const lanes = [
    ...new Set([
      ...flow.steps.map((s) => s.lane),
      ...flow.branches.flatMap((b) => (b.via ? [b.via.lane] : [])),
    ]),
  ]
  const focus =
    typeof emphasis === "string" && (emphasis === "mine" || lanes.includes(emphasis))
      ? emphasis
      : "all"
  const project = async (step: Step) => {
    const href = await destination(step, desk)
    const { id, title, detail, stage, lane } = step
    const conditional = step.access === "assigned"
    return {
      id,
      title,
      detail,
      stage,
      lane,
      href,
      conditional,
      automatic: step.access === "automatic",
      highlight:
        focus === "mine" ? !!href && !conditional && !step.independentReview : focus === lane,
    }
  }
  const [steps, branches] = await Promise.all([
    Promise.all(flow.steps.map(project)),
    Promise.all(
      flow.branches.map(async ({ via, ...branch }) => ({
        ...branch,
        via: via ? await project(via) : undefined,
      })),
    ),
  ])
  const next = options.find((option) => option.id === flow.next?.id)
  return {
    options,
    focus,
    lanes,
    flow: {
      id: flow.id,
      title: flow.title,
      summary: flow.summary,
      steps,
      branches,
      next: next && flow.next ? { ...next, detail: flow.next.detail } : null,
    },
  }
}
