"use client"
import { Button } from "@templates/ui/button"
import { ActionForm, SubmitButton } from "@templates/ui/form"
import { Dialog, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { toast } from "@templates/ui/toast"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { addCustomerRole } from "@/app/actions/contacts"
import type { FieldData } from "@/lib/custom-fields"
import { CustomFields, collectFields } from "./custom-fields"

export function CustomerRole({
  id,
  name,
  fields,
}: {
  id: string
  name: string
  fields: FieldData
}) {
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>()
  const router = useRouter()
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v)
        setError("")
        setErrors(undefined)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          Add customer role
        </Button>
      </DialogTrigger>
      <ModalContent title="Also use this supplier as a customer?" busy={pending}>
        <ActionForm
          className="grid min-w-0 gap-4 text-sm"
          pending={pending}
          errors={errors}
          onSubmit={(e) => {
            e.preventDefault()
            const input = collectFields(fields, new FormData(e.currentTarget))
            start(async () => {
              const result = await addCustomerRole(fields.orgId, id, input)
              if (!result.ok) {
                setError(result.error)
                setErrors("fieldErrors" in result ? result.fieldErrors : undefined)
                return
              }
              toast.success("Customer role added")
              setOpen(false)
              router.refresh()
            })
          }}
        >
          <p className="[overflow-wrap:anywhere]">
            {name} will appear in Sales with the same contact code and addresses. Buying records
            stay in place.
          </p>
          <CustomFields data={fields} errors={errors} />
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          <SubmitButton>Add to Sales</SubmitButton>
        </ActionForm>
      </ModalContent>
    </Dialog>
  )
}
