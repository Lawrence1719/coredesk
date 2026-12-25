"use client"

import { organization } from "@templates/auth/client"
import { Button } from "@templates/ui/button"
import { ConfirmButton, confirmForm } from "@templates/ui/confirm"
import { friendlyError } from "@templates/ui/errors"
import {
  ActionForm,
  CancelButton,
  Choice,
  Field,
  FormFooter,
  SubmitButton,
} from "@templates/ui/form"
import { Dialog, DialogClose, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { toast } from "@templates/ui/toast"
import { Pencil, UserPlus } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"

export type RoleOption = { name: string; label: string }

export function useOrganizationDialog() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

  function onOpenChange(next: boolean) {
    if (pending) return
    setError(undefined)
    setOpen(next)
  }

  async function submit(
    action: () => Promise<{ error: { message?: string } | null }>,
    message: string,
  ) {
    setPending(true)
    try {
      const result = await action()
      if (result.error) {
        setError(result.error.message || "Could not save changes.")
        return
      }
      setOpen(false)
      toast.success(message)
      router.refresh()
    } catch (error) {
      setError(friendlyError(error))
    } finally {
      setPending(false)
    }
  }

  return { open, onOpenChange, pending, error, submit }
}

export function InviteDialog({ roles }: { roles: RoleOption[] }) {
  const { open, onOpenChange, pending, error, submit } = useOrganizationDialog()

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const email = String(form.get("email"))
    const role = String(form.get("role"))
    if (
      !(await confirmForm(e.currentTarget, {
        title: `Invite ${email}?`,
        description: `Role: ${roles.find((r) => r.name === role)?.label}. The invitation will be sent by email.`,
        confirmLabel: "Send invite",
      }))
    )
      return
    await submit(
      () => organization.inviteMember({ email, role: role as "member" }),
      "Invitation sent",
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" size="sm">
          <UserPlus aria-hidden /> Invite people
        </Button>
      </DialogTrigger>
      <ModalContent title="Invite people" busy={pending} className="max-w-md">
        <ActionForm pending={pending} onSubmit={onSubmit} className="grid gap-4">
          <Field
            label="Email address"
            name="email"
            type="email"
            required
            autoFocus
            disabled={pending}
          />
          <Choice
            name="role"
            label="Role"
            disabled={pending}
            defaultValue={roles.some((r) => r.name === "member") ? "member" : roles[0]?.name}
          >
            {roles.map((r) => (
              <option key={r.name} value={r.name}>
                {r.label}
              </option>
            ))}
          </Choice>
          <FormFooter error={error}>
            <DialogClose asChild>
              <CancelButton />
            </DialogClose>
            <SubmitButton pendingLabel="Sending…">Send invite</SubmitButton>
          </FormFooter>
        </ActionForm>
      </ModalContent>
    </Dialog>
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
  const { open, onOpenChange, pending, error, submit } = useOrganizationDialog()
  const [next, setNext] = useState(role)
  // Roles above the manager's own access (or the owner) can't be changed from here.
  const editable = canManage && roles.some((r) => r.name === role)

  async function changeRole(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (
      next === role ||
      !(await confirmForm(e.currentTarget, {
        title: `Change ${name}’s role?`,
        description: `From ${roleLabel} to ${roles.find((r) => r.name === next)?.label}. Their permissions will change immediately.`,
        confirmLabel: "Change role",
        tone: "danger",
      }))
    )
      return
    await submit(
      () => organization.updateMemberRole({ memberId, role: next as "member" }),
      "Role changed",
    )
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="text-sm [overflow-wrap:anywhere]">{roleLabel}</span>
      {editable && (
        <Dialog
          open={open}
          onOpenChange={(value) => {
            if (value) setNext(role)
            onOpenChange(value)
          }}
        >
          <DialogTrigger asChild>
            <Button type="button" variant="quiet" size="icon" aria-label={`Edit member ${name}`}>
              <Pencil aria-hidden />
            </Button>
          </DialogTrigger>
          <ModalContent title="Edit member" description={name} busy={pending} className="max-w-md">
            <ActionForm pending={pending} onSubmit={changeRole} className="grid gap-4">
              <Choice
                label="Role"
                value={next}
                disabled={pending}
                onChange={(e) => setNext(e.target.value)}
              >
                {roles.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.label}
                  </option>
                ))}
              </Choice>
              <FormFooter error={error}>
                <div className="mr-auto">
                  <ConfirmButton
                    variant="danger"
                    className="px-2"
                    disabled={pending}
                    confirmation={{
                      title: `Remove ${name} from this organization?`,
                      tone: "danger",
                      confirmLabel: "Remove",
                    }}
                    onConfirm={() =>
                      submit(
                        () => organization.removeMember({ memberIdOrEmail: memberId }),
                        "Member removed",
                      )
                    }
                  >
                    Remove
                  </ConfirmButton>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <DialogClose asChild>
                    <CancelButton />
                  </DialogClose>
                  <SubmitButton disabled={next === role}>Save changes</SubmitButton>
                </div>
              </FormFooter>
            </ActionForm>
          </ModalContent>
        </Dialog>
      )}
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
      className="px-2"
      onConfirm={async () => {
        await organization.cancelInvitation({ invitationId: id })
        router.refresh()
      }}
    >
      Cancel
    </ConfirmButton>
  )
}
