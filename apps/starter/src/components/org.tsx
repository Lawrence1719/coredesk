"use client"

import { organization } from "@templates/auth/client"
import { Button } from "@templates/ui/button"
import { ConfirmButton, confirm, confirmForm } from "@templates/ui/confirm"
import { friendlyError } from "@templates/ui/errors"
import { ActionForm, ErrorText, Field, Select, SubmitButton } from "@templates/ui/form"
import { toast } from "@templates/ui/toast"
import { useRouter } from "next/navigation"
import { useState } from "react"

export type RoleOption = { name: string; label: string }

export function InviteForm({ roles }: { roles: RoleOption[] }) {
  const router = useRouter()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const formEl = e.currentTarget
    const form = new FormData(formEl)
    if (
      !(await confirmForm(formEl, {
        title: `Invite ${form.get("email")}?`,
        description: `Role: ${roles.find((r) => r.name === form.get("role"))?.label}. The invitation will be sent by email.`,
        confirmLabel: "Send invite",
      }))
    )
      return
    setPending(true)
    try {
      const { error } = await organization.inviteMember({
        email: String(form.get("email")),
        role: String(form.get("role")) as "member",
      })

      if (error) return setMsg({ ok: false, text: error.message ?? "Could not send invite" })
      formEl.reset()
      setMsg({ ok: true, text: "Invitation sent." })
      router.refresh()
    } catch (error) {
      setMsg({ ok: false, text: friendlyError(error) })
    } finally {
      setPending(false)
    }
  }

  return (
    <ActionForm
      pending={pending}
      onSubmit={onSubmit}
      className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end"
    >
      <Field label="Invite by email" name="email" type="email" required />
      <Select
        name="role"
        aria-label="Role"
        defaultValue={roles.some((r) => r.name === "member") ? "member" : roles[0]?.name}
      >
        {roles.map((r) => (
          <option key={r.name} value={r.name}>
            {r.label}
          </option>
        ))}
      </Select>
      <SubmitButton pendingLabel="Sending…">Invite</SubmitButton>
      {msg && (
        <p
          role={msg.ok ? "status" : "alert"}
          tabIndex={-1}
          className={`text-sm sm:col-span-3 ${msg.ok ? "text-success" : "text-danger"}`}
        >
          {msg.text}
        </p>
      )}
    </ActionForm>
  )
}

export function MemberActions({
  memberId,
  name,
  role,
  roleLabel,
  roles,
  canManage,
}: {
  memberId: string
  name: string
  role: string
  roleLabel: string
  roles: RoleOption[]
  canManage: boolean
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  // Roles above the manager's own access (or the owner) can't be changed from here.
  if (!canManage || !roles.some((r) => r.name === role))
    return <span className="text-sm">{roleLabel}</span>
  return (
    <div className="flex items-center gap-2">
      <Select
        aria-label="Change role"
        value={role}
        className="h-8 rounded-md border bg-transparent px-2 text-sm"
        onChange={async (e) => {
          const next = e.target.value
          if (
            !(await confirm({
              title: `Change ${name}’s role?`,
              description: `From ${roleLabel} to ${roles.find((r) => r.name === next)?.label}. Their permissions will change immediately.`,
              confirmLabel: "Change role",
              tone: "danger",
            }))
          )
            return
          const { error } = await organization.updateMemberRole({
            memberId,
            role: next as "member",
          })
          setError(error?.message ?? null)
          if (!error) toast.success("Role changed")
          router.refresh()
        }}
      >
        {roles.map((r) => (
          <option key={r.name} value={r.name}>
            {r.label}
          </option>
        ))}
      </Select>
      <Button
        variant="danger"
        className="h-8 px-2"
        onClick={async () => {
          if (
            !(await confirm({
              title: `Remove ${name} from this organization?`,
              tone: "danger",
              confirmLabel: "Remove",
            }))
          )
            return
          const { error } = await organization.removeMember({ memberIdOrEmail: memberId })
          setError(error?.message ?? null)
          router.refresh()
        }}
      >
        Remove
      </Button>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

export function CancelInvite({ id, email }: { id: string; email: string }) {
  const router = useRouter()
  return (
    <ConfirmButton
      confirmation={{
        title: `Revoke the invitation for ${email}?`,
        description: "This invitation will no longer let them join.",
        confirmLabel: "Revoke invite",
        cancelLabel: "Keep invite",
        tone: "danger",
      }}
      variant="danger"
      className="h-8 px-2"
      onConfirm={async () => {
        await organization.cancelInvitation({ invitationId: id })
        router.refresh()
      }}
    >
      Cancel
    </ConfirmButton>
  )
}
