"use client"

import type { PermissionGroup } from "@templates/auth/catalog"
import type { Permissions } from "@templates/auth/permissions"
import { Button } from "@templates/ui/button"
import { ConfirmButton, confirm, confirmForm } from "@templates/ui/confirm"
import {
  ActionForm,
  CancelButton,
  ErrorText,
  Field,
  FormActions,
  Select,
  SubmitButton,
} from "@templates/ui/form"
import { toast } from "@templates/ui/toast"
import { Check, Lock } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"

import {
  addPresetRolesAction,
  createRoleAction,
  deleteRoleAction,
  updateRoleAction,
} from "@/app/actions/roles"

/** A catalog group plus whether its module is switched on for this business. */
export type GroupView = PermissionGroup & { off?: boolean }

const key = (resource: string, action: string) => `${resource}:${action}`

function toSet(p: Permissions) {
  const s = new Set<string>()
  for (const [r, actions] of Object.entries(p)) for (const a of actions ?? []) s.add(key(r, a))
  return s
}

function toPermissions(s: Set<string>): Permissions {
  const out: Record<string, string[]> = {}
  for (const k of s) {
    const [r, a] = k.split(":") as [string, string]
    ;(out[r] ??= []).push(a)
  }
  return out as Permissions
}

function GroupCheckbox({
  checked,
  mixed,
  ...props
}: { checked: boolean; mixed: boolean } & React.ComponentProps<"input">) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed
  }, [mixed])
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      className="size-4 accent-[var(--color-primary)]"
      {...props}
    />
  )
}

/**
 * Create or edit a role: a name, a line on who it's for, and a tick list of what it can do.
 * Actions the editor doesn't have themselves are locked (the server refuses them anyway).
 */
export function RoleEditor({
  mode,
  initial,
  groups,
  presets = [],
  grantable,
  members = 0,
}: {
  mode: "create" | "edit"
  initial: { name: string; label: string; description: string; permission: Permissions }
  groups: GroupView[]
  presets?: { name: string; label: string; description: string; permission: Permissions }[]
  /** What the editor may tick; `null` means everything (owners). */
  grantable: Permissions | null
  members?: number
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [picked, setPicked] = useState(() => toSet(initial.permission))
  const [description, setDescription] = useState(initial.description)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const allowed = grantable ? toSet(grantable) : null
  const canTick = (k: string) => !allowed || allowed.has(k)

  // Doing something with a resource needs seeing it, so ticking "Ring up sales" ticks "See sales"
  // and unticking "See sales" clears the rest of that resource.
  function toggle(resource: string, action: string, on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev)
      const readKey = key(resource, "read")
      const hasRead = groups.some((g) =>
        g.items.some((i) => i.resource === resource && i.action === "read"),
      )
      if (on) {
        next.add(key(resource, action))
        if (action !== "read" && hasRead && canTick(readKey)) next.add(readKey)
      } else {
        next.delete(key(resource, action))
        if (action === "read")
          for (const k of [...next]) if (k.startsWith(`${resource}:`) && canTick(k)) next.delete(k)
      }
      return next
    })
  }

  function setGroup(g: GroupView, on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev)
      for (const i of g.items) {
        const k = key(i.resource, i.action)
        if (!canTick(k)) continue
        if (on) next.add(k)
        else next.delete(k)
      }
      return next
    })
  }

  function startFrom(name: string) {
    const p = presets.find((x) => x.name === name)
    if (!p) return
    setPicked(new Set([...toSet(p.permission)].filter(canTick)))
    setDescription(p.description)
  }

  return (
    <ActionForm
      pending={pending}
      errors={errors}
      className="grid gap-6"
      onSubmit={async (e) => {
        e.preventDefault()
        const name = String(new FormData(e.currentTarget).get("name") ?? "")
        const input = { name, description, permission: toPermissions(picked) }
        if (
          !(await confirmForm(e.currentTarget, {
            title:
              mode === "create"
                ? `Create role “${name}”?`
                : `Update permissions for ${initial.label}?`,
            description:
              mode === "edit"
                ? `Members with this role: ${members}. Permission changes take effect immediately.`
                : "Review the selected permissions before creating this role.",
            confirmLabel: mode === "create" ? "Create role" : "Update role",
            tone: members ? "danger" : "default",
          }))
        )
          return
        start(async () => {
          const r =
            mode === "create"
              ? await createRoleAction(input)
              : await updateRoleAction(initial.name, input)
          if (!r.ok) {
            setErrors(r.fieldErrors ?? {})
            setError(r.error)
            return
          }
          setErrors({})
          setError(null)
          toast.success(mode === "create" ? "Role created" : "Role saved")
          router.push(`/settings/roles/${encodeURIComponent(r.name ?? name)}`)
          router.refresh()
        })
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1">
          <Field
            label="Role name"
            name="name"
            required
            maxLength={40}
            defaultValue={initial.label}
            placeholder="Shift lead"
          />
        </div>
        {mode === "create" && presets.length > 0 && (
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Start from</span>
            <Select
              defaultValue=""
              onChange={(e) => startFrom(e.target.value)}
              aria-label="Start from a ready-made role"
            >
              <option value="">Nothing ticked</option>
              {presets.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.label}
                </option>
              ))}
            </Select>
          </label>
        )}
        <Field
          label="Who it's for"
          name="description"
          className="sm:col-span-2"
          value={description}
          maxLength={300}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Runs the floor on weekends"
        />
      </div>

      <div className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">What this role can do</h2>
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {picked.size} ticked
          </span>
        </div>
        <ErrorText>{errors.permission ?? null}</ErrorText>
        <div className="grid gap-3 md:grid-cols-2">
          {groups.map((g) => {
            const keys = g.items.map((i) => key(i.resource, i.action))
            const on = keys.filter((k) => picked.has(k)).length
            const locked = keys.every((k) => !canTick(k))
            return (
              <fieldset
                key={g.key}
                className={`rounded-lg border p-3 ${g.off ? "opacity-60" : ""}`}
              >
                <legend className="sr-only">{g.title}</legend>
                <label className="flex items-center gap-2 border-b pb-2 text-sm font-medium">
                  <GroupCheckbox
                    checked={on === keys.length}
                    mixed={on > 0 && on < keys.length}
                    disabled={locked}
                    onChange={(e) => setGroup(g, e.target.checked)}
                    aria-label={`All of ${g.title}`}
                  />
                  {g.title}
                  {g.off && (
                    <span className="ml-auto text-xs font-normal text-muted-foreground">
                      Switched off
                    </span>
                  )}
                </label>
                <ul className="mt-2 grid gap-1.5">
                  {g.items.map((i) => {
                    const k = key(i.resource, i.action)
                    const can = canTick(k)
                    return (
                      <li key={k}>
                        <label
                          className={`flex items-start gap-2 text-sm ${can ? "cursor-pointer" : "text-muted-foreground"}`}
                          title={
                            can ? undefined : "You don't have this yourself, so you can't give it."
                          }
                        >
                          <input
                            type="checkbox"
                            className="mt-0.5 size-4 accent-[var(--color-primary)]"
                            checked={picked.has(k)}
                            disabled={!can}
                            onChange={(e) => toggle(i.resource, i.action, e.target.checked)}
                          />
                          <span>{i.label}</span>
                          {!can && (
                            <Lock
                              className="mt-0.5 ml-auto size-3.5 shrink-0"
                              aria-label="Locked"
                            />
                          )}
                        </label>
                      </li>
                    )
                  })}
                </ul>
              </fieldset>
            )
          })}
        </div>
      </div>

      <ErrorText>{error}</ErrorText>
      <FormActions className="gap-2">
        <SubmitButton>{mode === "create" ? "Create role" : "Save role"}</SubmitButton>
        <CancelButton variant="ghost" onClick={() => router.back()} />
        {mode === "edit" && (
          <DeleteRole name={initial.name} label={initial.label} members={members} />
        )}
      </FormActions>
    </ActionForm>
  )
}

function DeleteRole({ name, label, members }: { name: string; label: string; members: number }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      type="button"
      variant="danger"
      className="ml-auto"
      disabled={pending}
      onClick={async () => {
        if (members > 0) {
          toast.warning(`${members} ${members === 1 ? "person has" : "people have"} this role`, {
            description: "Give them another role on the Organization page first.",
          })
          return
        }
        const ok = await confirm({
          title: `Delete the ${label} role?`,
          description: "Nobody has it, so nothing else changes.",
          tone: "danger",
          confirmLabel: "Delete",
        })
        if (!ok) return
        start(async () => {
          const r = await deleteRoleAction(name)
          if (!r.ok) return void toast.error(r.error)
          toast.success("Role deleted")
          router.push("/settings/roles")
          router.refresh()
        })
      }}
    >
      Delete role
    </Button>
  )
}

export function AddPresetRoles({ missing }: { missing: string[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <ConfirmButton
      confirmation={{
        title: "Add preset roles?",
        description: "These roles will become available for assignment.",
        confirmLabel: "Add roles",
      }}
      variant="ghost"
      disabled={pending}
      onConfirm={() =>
        start(async () => {
          const r = await addPresetRolesAction()
          if (!r.ok) return void toast.error(r.error)
          toast.success(r.added ? `Added ${missing.join(", ")}` : "You already have them all")
          router.refresh()
        })
      }
    >
      Add ready-made roles
    </ConfirmButton>
  )
}

/** Read-only "what this role can do", for built-in roles and people who can't edit. */
export function PermissionList({
  groups,
  permission,
}: {
  groups: GroupView[]
  permission: Permissions
}) {
  const has = toSet(permission)
  const used = groups.filter((g) => g.items.some((i) => has.has(key(i.resource, i.action))))
  const none = groups.filter((g) => !used.includes(g))
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 md:grid-cols-2">
        {used.map((g) => (
          <section key={g.key} className={`rounded-lg border p-3 ${g.off ? "opacity-60" : ""}`}>
            <h3 className="flex items-center gap-2 border-b pb-2 text-sm font-medium">
              {g.title}
              {g.off && (
                <span className="ml-auto text-xs font-normal text-muted-foreground">
                  Switched off
                </span>
              )}
            </h3>
            <ul className="mt-2 grid gap-1.5 text-sm">
              {g.items.map((i) => {
                const yes = has.has(key(i.resource, i.action))
                return (
                  <li
                    key={key(i.resource, i.action)}
                    className={`flex gap-2 ${yes ? "" : "text-muted-foreground line-through decoration-muted-foreground/40"}`}
                  >
                    {yes ? (
                      <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Can" />
                    ) : (
                      <span className="mt-0.5 size-4 shrink-0" aria-label="Can't" />
                    )}
                    {i.label}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
      {none.length > 0 && (
        <p className="text-sm text-muted-foreground">
          No access to: {none.map((g) => g.title).join(", ")}.
        </p>
      )}
    </div>
  )
}
