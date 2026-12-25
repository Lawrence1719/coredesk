"use client"

import { authClient, organization } from "@templates/auth/client"
import { organizationPicture, organizationPictures } from "@templates/auth/organization-pictures"
import { OrganizationPicture, type ShellOrg } from "@templates/shell"
import { Button } from "@templates/ui/button"
import { confirmForm } from "@templates/ui/confirm"
import { friendlyError } from "@templates/ui/errors"
import {
  ActionForm,
  CancelButton,
  ErrorText,
  Field,
  FormActions,
  FormFooter,
  SubmitButton,
} from "@templates/ui/form"
import { Dialog, DialogClose, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { Check, Pencil } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"

import { useOrganizationDialog } from "./org"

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

const pictureOptions = [{ name: "Use initial", src: null }, ...organizationPictures]

export function OrganizationEditor({ id, name, logo }: ShellOrg) {
  const { open, onOpenChange, pending, error, submit } = useOrganizationDialog()
  const savedPicture = organizationPicture(logo)?.src ?? null
  const [draft, setDraft] = useState(name)
  const [picture, setPicture] = useState(savedPicture)
  const newName = draft.trim()
  const rename = newName !== name
  const changePicture = picture !== savedPicture
  const dirty = rename || changePicture
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (value) {
          setDraft(name)
          setPicture(savedPicture)
        }
        onOpenChange(value)
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="ghost">
          <Pencil aria-hidden /> Edit
        </Button>
      </DialogTrigger>
      <ModalContent title="Edit organization" busy={pending} className="max-w-md">
        <ActionForm
          pending={pending}
          className="@container grid min-w-0 gap-5"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!dirty || !newName) return
            if (
              !(await confirmForm(e.currentTarget, {
                title: rename
                  ? `Rename the organization to “${newName}”?`
                  : "Change organization picture?",
                description: changePicture
                  ? `Everyone in this organization will see ${picture ? "the new picture" : "the business initial"}.`
                  : undefined,
                confirmLabel: changePicture ? "Save changes" : "Rename organization",
              }))
            )
              return
            await submit(
              () =>
                organization.update({
                  organizationId: id,
                  data: {
                    ...(rename && { name: newName }),
                    ...(changePicture && { logo: picture }),
                  },
                }),
              "Organization updated",
            )
          }}
        >
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-3">
            <OrganizationPicture
              name={newName || name}
              logo={picture}
              className="size-14 rounded-xl text-xl @[18rem]:size-15"
            />
            <Field
              label="Organization name"
              placeholder="e.g. Northwind Trading"
              name="name"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              required
              maxLength={80}
              autoFocus
              disabled={pending}
            />
          </div>
          <fieldset disabled={pending} className="min-w-0">
            <legend className="text-sm font-medium">Organization picture</legend>
            <p className="mt-1 text-xs text-muted-foreground">
              Choose a photo or the organization’s initial. Everyone on your team will see it.
            </p>
            <div className="mt-4 grid grid-cols-5 gap-2.5 @[18rem]:gap-3">
              {pictureOptions.map((option) => (
                <label key={option.name} title={option.name} className="relative cursor-pointer">
                  <input
                    type="radio"
                    name="picture"
                    aria-label={option.name}
                    value={option.src ?? ""}
                    checked={picture === option.src}
                    onChange={() => setPicture(option.src)}
                    className="peer sr-only"
                  />
                  <OrganizationPicture
                    name={newName || name}
                    logo={option.src}
                    className="aspect-square size-auto w-full rounded-lg text-base ring-offset-background peer-checked:ring-2 peer-checked:ring-primary peer-checked:ring-offset-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring"
                  />
                  {picture === option.src && (
                    <Check
                      aria-hidden
                      className="absolute -right-1 -bottom-1 size-4 rounded-full bg-primary p-0.5 text-primary-foreground"
                      strokeWidth={3}
                    />
                  )}
                </label>
              ))}
            </div>
          </fieldset>
          <FormFooter error={error}>
            <DialogClose asChild>
              <CancelButton />
            </DialogClose>
            <SubmitButton disabled={!dirty || !newName}>Save changes</SubmitButton>
          </FormFooter>
        </ActionForm>
      </ModalContent>
    </Dialog>
  )
}
