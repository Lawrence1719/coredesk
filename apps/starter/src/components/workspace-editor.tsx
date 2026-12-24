"use client"
import { Button } from "@templates/ui/button"
import { DrawerContent, Sheet, SheetClose, SheetTrigger } from "@templates/ui/sheet"
import { ArrowDown, ArrowUp, RotateCcw, SlidersHorizontal } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { saveWorkspace } from "@/app/actions/workspace-overview"
import {
  defaultLayout,
  layoutFor,
  type Workspace,
  type WorkspaceLayout,
  workspaces,
} from "@/config/workspace-overview"

export function WorkspaceEditor({
  workspace,
  memberId,
  layout,
}: {
  workspace: Workspace
  memberId: string
  layout: WorkspaceLayout
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(layout)
  const [error, setError] = useState("")
  const [pending, start] = useTransition()
  const router = useRouter()
  const labels = workspaces[workspace]
  const last = draft.hidden.length === draft.order.length - 1
  function move(index: number, offset: number) {
    const order = [...draft.order]
    const item = order[index]
    if (!item || !order[index + offset]) return
    order.splice(index, 1)
    order.splice(index + offset, 0, item)
    setDraft({ ...draft, order })
  }
  function save() {
    setError("")
    start(async () => {
      try {
        const result = await saveWorkspace(workspace, memberId, draft)
        if (!result.ok) {
          setError(result.error)
          return
        }
        setOpen(false)
        router.replace("/" + workspace + "/overview", { scroll: false })
      } catch {
        setError("Could not save your layout. Try again.")
      }
    })
  }
  return (
    <Sheet
      open={open}
      onOpenChange={(v) => {
        if (pending) return
        if (v) {
          setDraft(layout)
          setError("")
        }
        setOpen(v)
      }}
    >
      <SheetTrigger asChild>
        <Button variant="ghost">
          <SlidersHorizontal aria-hidden />
          Customize
        </Button>
      </SheetTrigger>
      <DrawerContent
        title="Customize overview"
        busy={pending}
        className="max-w-[26rem]"
        footer={
          <>
            {" "}
            {error && (
              <p role="alert" className="pb-3 text-sm text-danger">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <SheetClose asChild>
                <Button variant="ghost" disabled={pending}>
                  Cancel
                </Button>
              </SheetClose>
              <Button onClick={save} disabled={pending}>
                {pending ? "Saving…" : "Save layout"}
              </Button>
            </div>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">
          Changes apply only to your {labels.title} in this business.
        </p>
        <fieldset disabled={pending} className="mt-6 min-w-0">
          <legend className="font-medium">Visible sections</legend>
          <p className="mt-1 text-sm text-muted-foreground">
            Keep at least one. Use the arrows to change the order.
          </p>
          <ol className="mt-3 divide-y">
            {draft.order.map((id, i) => {
              const shown = !draft.hidden.includes(id)
              return (
                <li key={id} className="flex items-center gap-1 py-2">
                  <label className="flex min-h-10 flex-1 items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={shown}
                      disabled={shown && last}
                      className="size-4 shrink-0 accent-primary"
                      onChange={() =>
                        setDraft({
                          ...draft,
                          hidden: shown
                            ? [...draft.hidden, id]
                            : draft.hidden.filter((s) => s !== id),
                        })
                      }
                    />
                    {labels[id]}
                  </label>
                  <Button
                    size="icon"
                    variant="quiet"
                    disabled={i === 0}
                    aria-label={"Move " + labels[id] + " up"}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    size="icon"
                    variant="quiet"
                    disabled={i === draft.order.length - 1}
                    aria-label={"Move " + labels[id] + " down"}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown />
                  </Button>
                </li>
              )
            })}
          </ol>
        </fieldset>
        <fieldset disabled={pending} className="mt-6">
          <legend className="font-medium">Default trend period</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {(["7d", "30d", "90d"] as const).map((range) => (
              <label
                className="inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-2 text-sm has-checked:border-primary"
                key={range}
              >
                <input
                  type="radio"
                  className="accent-primary"
                  name="period"
                  checked={draft.range === range}
                  onChange={() => setDraft({ ...draft, range })}
                />
                {range.slice(0, -1)} days
              </label>
            ))}
          </div>
        </fieldset>
        <Button
          variant="quiet"
          disabled={pending}
          className="mt-6 px-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
          onClick={() => {
            setDraft(layoutFor(defaultLayout, layout.order.includes("approvals")))
            setError("")
          }}
        >
          <RotateCcw />
          Restore defaults
        </Button>
      </DrawerContent>
    </Sheet>
  )
}
