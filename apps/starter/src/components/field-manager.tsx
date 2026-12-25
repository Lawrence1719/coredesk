"use client"
import { Button } from "@templates/ui/button"
import { Card } from "@templates/ui/card"
import { confirm } from "@templates/ui/confirm"
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownSeparator,
  DropdownTrigger,
} from "@templates/ui/dropdown"
import { ActionForm, Choice, ErrorText, Input, SubmitButton, Textarea } from "@templates/ui/form"
import { Dialog, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { toast } from "@templates/ui/toast"
import { Archive, ArrowDown, ArrowUp, Ellipsis, Pencil, Plus, Undo2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { changeFieldAction } from "@/app/actions/custom-fields"
import {
  type FieldDefinition,
  type FieldTarget,
  fieldLabels,
  fieldTypes,
  typeLabels,
} from "@/lib/custom-fields"
import type { FieldEdit } from "@/lib/custom-record"

type Props = { orgId: string; target: FieldTarget; revision: number; fields: FieldDefinition[] }
export function FieldManager({ fields, ...scope }: Props) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [editing, setEditing] = useState<FieldDefinition | null | undefined>()
  const [kind, setKind] = useState("text")
  const [error, setError] = useState("")
  const active = fields.filter((f) => !f.archived)
  const archived = fields.filter((f) => f.archived)
  function edit(field: FieldDefinition | null) {
    setError("")
    setKind(field?.kind ?? "text")
    setEditing(field)
  }
  function change(input: Omit<FieldEdit, keyof typeof scope>) {
    setError("")
    start(async () => {
      try {
        const result = await changeFieldAction({ ...scope, ...input })
        if ("error" in result) {
          setError(result.error)
          return
        }
        setEditing(undefined)
        toast.success(
          {
            save: "Field saved",
            archive: "Field archived",
            restore: "Field restored",
            up: "Field moved",
            down: "Field moved",
          }[input.action],
        )
        router.refresh()
      } catch {
        setError("Couldn’t confirm the change. Reload before trying again.")
      }
    })
  }
  async function archive(field: FieldDefinition) {
    if (
      await confirm({
        title: "Archive " + field.label + "?",
        description:
          "This hides the field on forms and records. Saved values will return if you restore it.",
        confirmLabel: "Archive field",
        tone: "danger",
      })
    )
      change({ action: "archive", id: field.id })
  }
  const title = editing ? "Edit field" : "Add field"
  return (
    <div className="grid min-w-0 gap-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">{fieldLabels[scope.target]}</h2>
          <p className="text-sm text-muted-foreground">
            Fields appear in this order on forms and records.
          </p>
        </div>
        <Dialog
          open={editing !== undefined}
          onOpenChange={(open) => {
            if (!pending) {
              if (open) edit(null)
              else {
                setEditing(undefined)
                setError("")
              }
            }
          }}
        >
          <DialogTrigger asChild>
            <Button type="button" disabled={pending || active.length >= 20}>
              <Plus />
              Add field
            </Button>
          </DialogTrigger>
          <ModalContent title={title} description={fieldLabels[scope.target]} busy={pending}>
            <ActionForm
              pending={pending}
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault()
                const data = new FormData(event.currentTarget)
                change({
                  action: "save",
                  id: editing?.id,
                  label: String(data.get("label") ?? ""),
                  kind,
                  required: data.has("required"),
                  options:
                    kind === "select"
                      ? String(data.get("options") ?? "")
                          .split("\n")
                          .map((v) => v.trim())
                          .filter(Boolean)
                      : [],
                })
              }}
            >
              <Input
                label="Field label"
                name="label"
                placeholder="e.g. Delivery zone"
                required
                maxLength={60}
                defaultValue={editing?.label}
              />
              <Choice
                label="Field type"
                name="kind"
                value={kind}
                disabled={!!editing}
                onChange={(e) => setKind(e.target.value)}
                hint={editing ? "Type is fixed to protect existing values." : undefined}
              >
                {fieldTypes.map((type) => (
                  <option key={type} value={type}>
                    {typeLabels[type]}
                  </option>
                ))}
              </Choice>
              {kind === "select" && (
                <Textarea
                  label="Choices"
                  placeholder={"North\nSouth"}
                  name="options"
                  defaultValue={editing?.options.join("\n")}
                  rows={4}
                  required
                  hint="One per line, 2–20 choices. Keep existing choices when editing."
                />
              )}
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  name="required"
                  defaultChecked={editing?.required}
                  className="mt-1 accent-current"
                />
                <span>
                  Required
                  <span className="block text-muted-foreground">
                    Applies when creating, editing or importing records.
                  </span>
                </span>
              </label>
              <ErrorText>{error}</ErrorText>
              <div className="flex justify-end gap-2 border-t pt-4">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => {
                    setEditing(undefined)
                    setError("")
                  }}
                >
                  Cancel
                </Button>
                <SubmitButton>{editing ? "Save changes" : "Add field"}</SubmitButton>
              </div>
            </ActionForm>
          </ModalContent>
        </Dialog>
      </div>
      {editing === undefined && <ErrorText>{error}</ErrorText>}
      <Card className="min-w-0 overflow-hidden p-0">
        {active.length ? (
          <ul className="divide-y">
            {active.map((f, i) => (
              <li key={f.id} className="flex items-center gap-3 px-4 py-3">
                <span className="w-4 text-sm tabular-nums text-muted-foreground">{i + 1}</span>
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <p className="text-sm font-medium">{f.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {typeLabels[f.kind]} · {f.required ? "Required" : "Optional"}
                    {f.options.length ? " · " + f.options.length + " choices" : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="quiet"
                  disabled={pending}
                  onClick={() => edit(f)}
                  aria-label={"Edit " + f.label}
                >
                  <Pencil />
                  Edit
                </Button>
                <Dropdown>
                  <DropdownTrigger asChild>
                    <Button
                      type="button"
                      size="icon"
                      variant="quiet"
                      disabled={pending}
                      aria-label={"Actions for " + f.label}
                    >
                      <Ellipsis />
                    </Button>
                  </DropdownTrigger>
                  <DropdownContent align="end">
                    <DropdownItem
                      disabled={i === 0}
                      onSelect={() => change({ action: "up", id: f.id })}
                    >
                      <ArrowUp />
                      Move up
                    </DropdownItem>
                    <DropdownItem
                      disabled={i === active.length - 1}
                      onSelect={() => change({ action: "down", id: f.id })}
                    >
                      <ArrowDown />
                      Move down
                    </DropdownItem>
                    <DropdownSeparator />
                    <DropdownItem onSelect={() => void archive(f)}>
                      <Archive />
                      Archive
                    </DropdownItem>
                  </DropdownContent>
                </Dropdown>
              </li>
            ))}
          </ul>
        ) : (
          <div className="grid gap-1 px-5 py-9 text-center text-sm">
            <p className="font-medium">No custom fields yet</p>
            <p className="text-muted-foreground">
              Add a field for{" "}
              {
                {
                  customer: "a delivery zone or account reference",
                  product: "a material or warranty period",
                  catalog_item: "a service duration or item code",
                }[scope.target]
              }
              .
            </p>
          </div>
        )}
      </Card>
      {active.length >= 20 && (
        <p className="text-sm text-muted-foreground">
          Archive a field before adding another. Up to 20 can be active.
        </p>
      )}
      {archived.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Archived fields ({archived.length})
          </summary>
          <ul className="mt-2 divide-y">
            {archived.map((f) => (
              <li className="flex items-center justify-between gap-3 py-2 text-sm" key={f.id}>
                <span className="min-w-0 [overflow-wrap:anywhere]">{f.label}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => change({ action: "restore", id: f.id })}
                >
                  <Undo2 />
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
