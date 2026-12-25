"use client"

import { organization } from "@templates/auth/client"
import { OrganizationPicture, type ShellOrg } from "@templates/shell"
import { Button } from "@templates/ui/button"
import { confirmForm } from "@templates/ui/confirm"
import { friendlyError } from "@templates/ui/errors"
import { ActionForm, ErrorText, SubmitButton } from "@templates/ui/form"
import { ArrowRight, Building2, ChevronRight } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"

import styles from "@/app/(auth)/auth.module.css"
import { EntryField } from "@/app/(auth)/entry-field"

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")

export function ChooseOrganization({ orgs }: { orgs: ShellOrg[] }) {
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function openOrganization(organizationId: string) {
    setPending(organizationId)
    setError(null)
    try {
      const result = await organization.setActive({ organizationId })
      if (!result.error) {
        // Start with a fresh router cache for the selected organization.
        window.location.replace("/dashboard")
        return
      }
      setError(result.error.message ?? "Could not open this organization.")
    } catch (error) {
      setError(friendlyError(error))
    }
    setPending(null)
  }

  return (
    <div className="mt-7 grid min-w-0 gap-3">
      {orgs.map((org) => (
        <Button
          key={org.id}
          type="button"
          variant="ghost"
          className="h-auto min-w-0 justify-start gap-3 rounded-xl bg-[var(--control)] px-4 py-4 text-left"
          disabled={pending !== null}
          onClick={() => openOrganization(org.id)}
        >
          <OrganizationPicture name={org.name} logo={org.logo} />
          <span className="min-w-0 flex-1 wrap-anywhere">
            {pending === org.id ? "Opening…" : org.name}
          </span>
          <ChevronRight aria-hidden className="shrink-0 text-muted-foreground" />
        </Button>
      ))}
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

export function CreateOrgForm() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = String(new FormData(e.currentTarget).get("name")).trim()
    if (
      !(await confirmForm(e.currentTarget, {
        title: `Create “${name}”?`,
        description: "You’ll switch to the new organization to set up its modules.",
        confirmLabel: "Create organization",
      }))
    )
      return
    setError(null)
    setPending(true)
    try {
      const slug = `${slugify(name)}-${crypto.randomUUID().slice(0, 6)}`
      const { data, error } = await organization.create({ name, slug })
      if (error || !data) {
        return setError(error?.message ?? "Could not create organization")
      }
      const active = await organization.setActive({ organizationId: data.id })
      if (active.error)
        return setError("Organization created. Switch to it from the business menu.")
      router.replace("/settings/modules")
      router.refresh()
    } catch (error) {
      setError(friendlyError(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <ActionForm pending={pending} onSubmit={onSubmit} className={styles.form}>
      <EntryField
        label="Organization name"
        icon={Building2}
        name="name"
        autoComplete="organization"
        placeholder="e.g. Northwind Trading"
        maxLength={80}
        pattern=".*\S.*"
        title="Enter an organization name"
      />
      <ErrorText>{error}</ErrorText>
      <SubmitButton className={styles.submit} pendingLabel="Creating…">
        Create organization <ArrowRight aria-hidden data-icon="inline-end" />
      </SubmitButton>
    </ActionForm>
  )
}
