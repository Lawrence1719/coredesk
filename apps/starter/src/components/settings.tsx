"use client"

import { authClient, organization } from "@templates/auth/client"
import { confirmForm } from "@templates/ui/confirm"
import { friendlyError } from "@templates/ui/errors"
import { ActionForm, ErrorText, Field, FormActions, SubmitButton } from "@templates/ui/form"
import { useRouter } from "next/navigation"
import { useState } from "react"

function useSave() {
  const router = useRouter()
  const [state, setState] = useState<{ pending?: boolean; error?: string; saved?: boolean }>({})
  async function save(fn: () => Promise<{ error: { message?: string } | null }>) {
    setState({ pending: true })
    try {
      const { error } = await fn()
      setState(error ? { error: error.message ?? "Could not save" } : { saved: true })
      if (!error) router.refresh()
    } catch (error) {
      setState({ error: friendlyError(error) })
    }
  }
  return { state, save }
}

export function ProfileForm({ name, email }: { name: string; email: string }) {
  const { state, save } = useSave()
  return (
    <ActionForm
      pending={state.pending}
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        const name = String(new FormData(e.currentTarget).get("name")).trim()
        save(() => authClient.updateUser({ name }))
      }}
    >
      <Field
        label="Name"
        placeholder="Your full name"
        name="name"
        defaultValue={name}
        required
        maxLength={80}
      />
      <Field
        label="Email"
        placeholder="you@company.com"
        defaultValue={email}
        disabled
        hint="Email changes arrive in a later version."
      />
      <ErrorText>{state.error}</ErrorText>
      <FormActions>
        <SubmitButton>Save</SubmitButton>
        {state.saved && <span className="text-sm text-success">Saved</span>}
      </FormActions>
    </ActionForm>
  )
}

export function OrgNameForm({ name, disabled }: { name: string; disabled: boolean }) {
  const { state, save } = useSave()
  return (
    <ActionForm
      pending={state.pending}
      className="grid gap-4"
      onSubmit={async (e) => {
        e.preventDefault()
        const name = String(new FormData(e.currentTarget).get("name")).trim()
        if (
          !(await confirmForm(e.currentTarget, {
            title: `Rename the organization to “${name}”?`,
            confirmLabel: "Rename organization",
          }))
        )
          return
        save(() => organization.update({ data: { name } }))
      }}
    >
      <Field
        label="Organization name"
        placeholder="e.g. Northwind Trading"
        name="name"
        defaultValue={name}
        required
        maxLength={80}
        disabled={disabled}
        hint={disabled ? "Only owners and admins can rename the organization." : undefined}
      />
      <ErrorText>{state.error}</ErrorText>
      {!disabled && (
        <FormActions>
          <SubmitButton>Save</SubmitButton>
          {state.saved && <span className="text-sm text-success">Saved</span>}
        </FormActions>
      )}
    </ActionForm>
  )
}
