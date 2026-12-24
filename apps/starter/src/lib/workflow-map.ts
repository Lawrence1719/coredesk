import "server-only"
import { can } from "@templates/auth/guards"
import { scopedAccess } from "@templates/db/scope"
import { type Step, workflows } from "@/config/workflows"
import { deskAccess } from "./desk-access"

type Desk = Awaited<ReturnType<typeof deskAccess>>

// A role or site grant cannot prove that a specific request is assigned.
// Only the Inbox resolves that, so conditional reviews never count as "mine".
async function destination(step: Step, desk: Desk) {
  const { href, access, siteRight } = step
  if (!href || !desk.allowed.includes(href) || !access || access === "automatic") return null
  if (siteRight) {
    const grant = await scopedAccess(desk, siteRight)
    if (grant.scoped) return grant.allowed ? href : null
  }
  return access === "assigned" || (await can(access)) ? href : null
}

export async function loadWorkflow(id?: unknown, emphasis?: unknown) {
  const desk = await deskAccess()
  const available = workflows(desk.features).filter((f) =>
    f.sources.some((href) => desk.allowed.includes(href)),
  )
  const options = available.map(({ id, title }) => ({ id, title }))
  const flow = available.find((f) => f.id === id) ?? available[0]
  if (!flow) return { options, flow: null, focus: "all", lanes: [] }
  const lanes = [...new Set(flow.steps.map((s) => s.lane))]
  const focus =
    typeof emphasis === "string" && (emphasis === "mine" || lanes.includes(emphasis))
      ? emphasis
      : "all"
  const steps = await Promise.all(
    flow.steps.map(async (step) => {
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
        highlight: focus === "mine" ? !!href && !conditional : focus === lane,
      }
    }),
  )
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
      branches: flow.branches,
      next: next && flow.next ? { ...next, detail: flow.next.detail } : null,
    },
  }
}
