import { PageHeader } from "@templates/ui/card"
import { cn } from "@templates/ui/cn"
import { EmptyState } from "@templates/ui/states"
import { ArrowDown, ArrowRight, ArrowUpRight, ChevronRight, Focus, LockKeyhole } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { nav } from "@/config/nav"
import { loadWorkflow } from "@/lib/workflow-map"
import { Filters } from "./filters"

export const metadata: Metadata = { title: "Workflow map" }
type Flow = NonNullable<Awaited<ReturnType<typeof loadWorkflow>>["flow"]>

// Equal-height lanes keep the two endpoints centered as labels wrap.
// The elbow runs in the 36px gutter, never through another step.
function Handoff({ column, from, to }: { column: number; from: number; to: number }) {
  const span = Math.abs(to - from) + 1
  const inset = 50 / span
  const y1 = from > to ? 100 - inset : inset
  const y2 = 100 - y1
  return (
    <span
      aria-hidden
      className="pointer-events-none relative z-10 hidden w-9 translate-x-1/2 justify-self-end text-blue-600 dark:text-blue-400 @min-[48rem]:block"
      style={{ gridColumn: column, gridRow: Math.min(from, to) + 2 + " / span " + span }}
    >
      <svg
        className="absolute inset-0 size-full"
        viewBox="0 0 36 100"
        preserveAspectRatio="none"
        aria-hidden
      >
        <path
          d={`M0 ${y1} H18 V${y2} H34`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <ChevronRight
        className="absolute -right-1 size-4 -translate-y-1/2"
        style={{ top: y2 + "%" }}
      />
    </span>
  )
}

const screens = new Map(
  nav.flatMap((group) => group.items.map((item) => [item.href, item.title] as const)),
)

function Diagram({ flow, lanes }: { flow: Flow; lanes: string[] }) {
  const { steps } = flow
  return (
    <div className="@container">
      <div className="flex flex-col gap-y-2 @min-[48rem]:block @min-[48rem]:overflow-hidden @min-[48rem]:rounded-xl @min-[48rem]:border">
        <div
          className="contents @min-[48rem]:grid @min-[48rem]:auto-rows-fr"
          style={{
            gridTemplateColumns: "8rem repeat(" + steps.length + ",minmax(0,1fr))",
            gridTemplateRows: "2.75rem",
          }}
        >
          <div
            aria-hidden
            className="hidden items-center bg-muted/60 px-4 text-sm font-medium text-muted-foreground @min-[48rem]:flex"
          >
            Role
          </div>
          {steps.map((step, i) => (
            <div
              key={step.id}
              aria-hidden
              className="hidden items-center gap-2 border-l bg-muted/60 px-4 text-sm font-medium @min-[48rem]:flex"
            >
              <span className="text-muted-foreground">{i + 1}.</span>
              {step.stage}
            </div>
          ))}
          {lanes.map((lane, i) => (
            <div
              key={lane}
              aria-hidden
              className="hidden items-center border-t bg-muted/30 px-4 py-3 text-sm font-medium @min-[48rem]:flex"
              style={{ gridColumn: 1, gridRow: i + 2 }}
            >
              {lane}
            </div>
          ))}
          {lanes.map((lane, i) =>
            steps.map((step, j) => (
              <span
                key={lane + step.id}
                aria-hidden
                className="hidden border-t border-l @min-[48rem]:block"
                style={{ gridColumn: j + 2, gridRow: i + 2 }}
              />
            )),
          )}
          {steps.map((step, i) => {
            const row = lanes.indexOf(step.lane)
            const next = steps[i + 1]
            const style = cn(
              "block rounded-lg border bg-background p-3 text-sm",
              step.href &&
                "hover:border-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600",
              step.highlight && "border-blue-600 bg-blue-50 dark:bg-blue-950",
            )
            const body = (
              <>
                <span className="mb-1 flex items-start justify-between gap-2 font-semibold">
                  {step.title}
                  {step.highlight && (
                    <Focus
                      aria-label="Highlighted"
                      className="size-4 shrink-0 text-blue-700 dark:text-blue-300"
                    />
                  )}
                </span>
                <span className="block text-pretty text-muted-foreground">{step.detail}</span>
                {step.href ? (
                  <span className="mt-2 flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-300">
                    {step.conditional
                      ? "Check Inbox"
                      : step.href === "/approvals"
                        ? "Open Inbox"
                        : screens.get(step.href)}{" "}
                    <ArrowUpRight aria-hidden className="size-3.5 shrink-0" />
                  </span>
                ) : (
                  <span className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                    {step.automatic ? (
                      "Automatic"
                    ) : (
                      <>
                        <LockKeyhole aria-hidden className="size-3" /> Other access required
                      </>
                    )}
                  </span>
                )}
              </>
            )
            return (
              <div className="contents" key={step.id}>
                <div
                  className="relative @min-[48rem]:self-center @min-[48rem]:mx-[18px] @min-[48rem]:my-3"
                  style={{ gridColumn: i + 2, gridRow: row + 2 }}
                >
                  <h3 className="mb-2 text-sm font-medium @min-[48rem]:sr-only">
                    {i + 1}. {step.stage} · {step.lane}
                  </h3>
                  {step.href ? (
                    <Link href={step.href} prefetch={false} className={style}>
                      {body}
                    </Link>
                  ) : (
                    <div className={style}>{body}</div>
                  )}
                </div>
                {next && (
                  <>
                    <ArrowDown
                      aria-hidden
                      className="ml-3 size-5 text-blue-600 @min-[48rem]:hidden"
                    />
                    <Handoff column={i + 2} from={row} to={lanes.indexOf(next.lane)} />
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default async function MapPage({ searchParams }: PageProps<"/workflows">) {
  const query = await searchParams
  const { options, flow, focus, lanes } = await loadWorkflow(query.flow, query.role)
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl grid-cols-1 gap-6">
      <PageHeader
        title="Workflow map"
        description="See who handles each step and where to go next. This guide shows the process, not live assignments."
      />
      {!flow ? (
        <section className="border-t">
          <EmptyState
            title={<h2>No workflows available</h2>}
            description="None of your enabled pages have a workflow guide yet."
          />
        </section>
      ) : (
        <>
          <Filters options={options} id={flow.id} focus={focus} lanes={lanes} />
          <section aria-labelledby="flow-title" className="grid min-w-0 grid-cols-1 gap-4">
            <div aria-live="polite">
              <h2 id="flow-title" className="text-lg font-semibold">
                {flow.title}
              </h2>
              <p className="mt-1 max-w-[75ch] text-pretty text-sm text-muted-foreground">
                {flow.summary}
              </p>
              {focus === "mine" && (
                <p className="mt-2 text-sm">
                  {flow.steps.some((s) => s.highlight) ||
                  flow.branches.some((b) => b.via?.highlight)
                    ? "Highlighted steps match your permissions."
                    : "No steps are available through your role alone."}{" "}
                  {flow.steps.some((s) => s.conditional && s.href) &&
                    "Check Inbox for reviews assigned to you."}
                </p>
              )}
            </div>
            {focus !== "all" && focus !== "mine" && (
              <p className="text-sm text-muted-foreground">
                Highlighting {focus} shows responsibilities without changing your access.
              </p>
            )}
            <Diagram
              flow={flow}
              lanes={lanes.filter((l) => flow.steps.some((step) => step.lane === l))}
            />
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <ArrowRight aria-hidden className="size-4 text-blue-600 dark:text-blue-400" />
                Next step
              </span>
              <span className="flex items-center gap-1.5">
                <ArrowUpRight aria-hidden className="size-4" />
                Available screen
              </span>
              <span className="flex items-center gap-1.5">
                <LockKeyhole aria-hidden className="size-3.5 shrink-0" />
                Requires other access
              </span>
            </div>
          </section>
          {flow.branches.length > 0 && (
            <section>
              <h2 className="mb-2 font-semibold">Other paths</h2>
              <dl className="divide-y border-y text-sm">
                {flow.branches.map((branch) => {
                  const number = (id: string) => flow.steps.findIndex((s) => s.id === id) + 1
                  return (
                    <div
                      key={branch.from + branch.when}
                      className="grid gap-1 py-3 sm:grid-cols-[12rem_1fr] sm:gap-4"
                    >
                      <dt className="font-medium">
                        {branch.when}
                        <span className="ml-2 text-xs font-normal text-muted-foreground sm:ml-0 sm:block">
                          Step {number(branch.from)}
                          {branch.to === branch.from
                            ? " · repeat"
                            : branch.to
                              ? " to step " + number(branch.to)
                              : ""}
                        </span>
                      </dt>
                      <dd className="max-w-[75ch] text-pretty text-muted-foreground">
                        {branch.via && (
                          <div className="mb-1">
                            <div
                              className={cn(
                                "mb-1 flex flex-wrap items-center gap-1 font-medium text-foreground",
                                branch.via.highlight && "text-blue-700 dark:text-blue-300",
                              )}
                            >
                              {branch.via.highlight && (
                                <Focus aria-label="Highlighted" className="size-4" />
                              )}
                              {branch.via.lane} ·{" "}
                              {branch.via.href ? (
                                <Link
                                  href={branch.via.href}
                                  prefetch={false}
                                  className="underline underline-offset-4"
                                >
                                  {branch.via.title}
                                </Link>
                              ) : (
                                <>{branch.via.title} · Other access required</>
                              )}
                            </div>
                            {branch.via.detail}
                          </div>
                        )}
                        {branch.outcome}
                      </dd>
                    </div>
                  )
                })}
              </dl>
            </section>
          )}
          {flow.next && (
            <section className="grid gap-1">
              <h2 className="font-semibold">Related workflow</h2>
              <p className="text-sm text-muted-foreground">{flow.next.detail}</p>
              <Link
                href={{
                  pathname: "/workflows",
                  query: { flow: flow.next.id, role: focus === "mine" ? "mine" : "all" },
                }}
                className="inline-flex w-fit items-center gap-1 py-1 text-sm font-medium text-blue-700 hover:underline dark:text-blue-300"
              >
                {flow.next.title}
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            </section>
          )}
          <p className="text-xs text-muted-foreground">
            Based on the app’s workflows for new submissions. Site and record permissions still
            apply.
          </p>
        </>
      )}
    </div>
  )
}
