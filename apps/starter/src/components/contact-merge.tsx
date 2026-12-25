"use client"
import { Button } from "@templates/ui/button"
import { confirmForm } from "@templates/ui/confirm"
import { ActionForm, SubmitButton } from "@templates/ui/form"
import { Dialog, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { toast } from "@templates/ui/toast"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { changeContactLink } from "@/app/actions/contacts"

type Side = {
  id: string
  version: string
  name: string
  code: string | null
  email: string | null
  phone: string | null
  originals: number
}
export function ContactMerge({
  orgId,
  left,
  right,
  separate = false,
}: {
  orgId: string
  left: Side
  right: Side
  separate?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  const router = useRouter()
  async function submit(form: HTMLFormElement) {
    const inverted = !separate && new FormData(form).get("primary") === left.id
    const [primary, source] = inverted ? [left, right] : [right, left]
    if (
      !(await confirmForm(form, {
        title: separate ? "Separate this record?" : "Merge these contacts?",
        description: separate
          ? source.name + " will appear separately again."
          : "Keep " +
            primary.name +
            " as the primary profile. Both original records and their transactions will remain intact.",
        confirmLabel: separate ? "Separate" : "Merge in Contacts",
      }))
    )
      return
    start(async () => {
      setError("")
      const result = await changeContactLink(orgId, {
        op: separate ? "separate" : "merge",
        sourceId: source.id,
        primaryId: primary.id,
        sourceVersion: source.version,
        primaryVersion: primary.version,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setOpen(false)
      toast.success(separate ? "Record separated" : "Contacts merged")
      if (!separate) router.push("/contacts/record/" + primary.id)
      router.refresh()
    })
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v)
        setError("")
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" className="min-w-max whitespace-nowrap">
          {separate ? "Separate" : "Review"}
        </Button>
      </DialogTrigger>
      <ModalContent title={separate ? "Separate record" : "Compare contacts"} busy={pending}>
        <ActionForm
          pending={pending}
          className="grid gap-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault()
            void submit(e.currentTarget)
          }}
        >
          {separate ? (
            <p>
              Remove {left.name} from {right.name}’s directory profile without changing any
              transactions.
            </p>
          ) : (
            <>
              <p>
                Select the primary contact. The directory will show one profile, but Sales and
                Buying keep the original records. You can separate them later.
              </p>
              <fieldset className="grid gap-2">
                <legend className="mb-2 font-medium">Primary contact</legend>
                {[left, right].map((r) => (
                  <div key={r.id} className="rounded-lg border p-3 has-checked:border-foreground">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="radio"
                        required
                        name="primary"
                        value={r.id}
                        disabled={(r === left ? right : left).originals > 1}
                        className="mt-1 accent-current"
                      />
                      <span className="grid min-w-0 [overflow-wrap:anywhere]">
                        <strong>{r.name}</strong>
                        <span className="text-muted-foreground">
                          {[r.code, r.email, r.phone].filter(Boolean).join(" · ")}
                        </span>
                        {r.originals > 1 && (
                          <span>{r.originals} linked originals · keep as primary</span>
                        )}
                      </span>
                    </label>
                    <Link
                      className="ml-6 inline-block text-xs underline underline-offset-2"
                      href={"/contacts/record/" + r.id}
                    >
                      View profile
                    </Link>
                  </div>
                ))}
              </fieldset>
            </>
          )}
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          {left.originals > 1 && right.originals > 1 ? (
            <p>Separate one of the existing groups first.</p>
          ) : (
            <SubmitButton>{separate ? "Review separation" : "Review merge"}</SubmitButton>
          )}
        </ActionForm>
      </ModalContent>
    </Dialog>
  )
}
