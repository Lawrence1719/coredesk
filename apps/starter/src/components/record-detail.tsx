import { recordHistory } from "@templates/audit"
import { can } from "@templates/auth/guards"
import { listFiles, MAX_FILE_BYTES } from "@templates/files"
import { EmptyState } from "@templates/ui/states"
import { type WorkflowStep, WorkflowStepper } from "@templates/ui/workflow-stepper"
import { History, Paperclip } from "lucide-react"
import type { ReactNode } from "react"
import { deskAccess } from "@/lib/desk-access"
import { canAccessAttachment, type RecordKind } from "@/lib/record-access"
import { FileList } from "./file-list"
import { FileDropzone } from "./files"
import { RecordSections } from "./record-sections"

type Event = { id?: string; at: Date | null; label: string; by?: string | null }

function Timeline({
  title,
  events,
  timeZone,
}: {
  title: string
  events: Event[]
  timeZone: string
}) {
  const stamp = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone })
  const dated = events
    .filter((e): e is Event & { at: Date } => !!e.at)
    .sort((a, b) => b.at.getTime() - a.at.getTime())
  return (
    <section className="min-w-0 rounded-xl border">
      <h2 className="border-b px-5 py-3 text-sm font-semibold">{title}</h2>
      {dated.length ? (
        <ol className="divide-y">
          {dated.map((e) => (
            <li
              key={e.id ?? e.at.toISOString() + e.label}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-4 text-sm"
            >
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="font-medium">{e.label}</p>
                {e.by && <p className="mt-1 text-xs text-muted-foreground">{e.by}</p>}
              </div>
              <time
                className="text-xs text-muted-foreground tabular-nums"
                dateTime={e.at.toISOString()}
              >
                {stamp.format(e.at)}
              </time>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState icon={<History />} title="No recorded changes yet." />
      )}
    </section>
  )
}

/** Render only after the module has authorized and loaded this record. */
export async function RecordDetail({
  type,
  id,
  children,
  activity,
  workflow,
  events,
}: {
  type: RecordKind
  id: string
  children: ReactNode
  workflow?: WorkflowStep[]
  activity?: ReactNode
  events?: Event[]
}) {
  const desk = await deskAccess()
  const { orgId, user, features } = desk
  const target = { type, id }
  const [withFiles, withHistory] = await Promise.all([
    features.modules.files && canAccessAttachment(orgId, target),
    can({ audit: ["read"] }),
  ])
  const auditType = type === "supplier" ? "customer" : type === "recipe" ? "product" : type
  const [files, upload, deleteAny, history] = await Promise.all([
    withFiles
      ? listFiles(
          { orgId },
          {
            attachedTo: type === "product" ? { type: ["product", "product_image"], id } : target,
            limit: 100,
          },
        )
      : [],
    withFiles && can({ file: ["upload"] }),
    withFiles && can({ file: ["delete"] }),
    withHistory ? recordHistory(orgId, { type: auditType, id }) : [],
  ])
  const timeZone = features.business.timeZone
  return (
    <>
      {workflow && <WorkflowStepper steps={workflow} />}
      <RecordSections
        panels={{
          overview: children,
          activity:
            activity ??
            (events ? <Timeline title="Activity" events={events} timeZone={timeZone} /> : null),
          attachments: withFiles ? (
            <>
              {upload && <FileDropzone maxBytes={MAX_FILE_BYTES} attachTo={target} />}
              <section className="min-w-0 overflow-hidden rounded-xl border">
                <h2 className="border-b px-5 py-3 text-sm font-semibold">
                  {files.length === 100 ? "Latest 100 attachments" : "Attachments"}
                </h2>
                {files.length ? (
                  <FileList files={files} userId={user.id} canDeleteAny={deleteAny} />
                ) : (
                  <EmptyState
                    icon={<Paperclip />}
                    title="No attachments yet."
                    description={
                      upload && MAX_FILE_BYTES > 0
                        ? "Upload a document or image to keep it with this record."
                        : undefined
                    }
                  />
                )}
              </section>
            </>
          ) : null,
          history: withHistory ? (
            <Timeline
              title={history.length === 50 ? "Latest 50 audit entries" : "Audit history"}
              timeZone={timeZone}
              events={history.map((row) => ({
                id: row.id,
                at: row.createdAt,
                label: row.summary,
                by: row.actorName ?? "System",
              }))}
            />
          ) : null,
        }}
      />
    </>
  )
}
