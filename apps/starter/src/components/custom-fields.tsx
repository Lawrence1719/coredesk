"use client"

import { Button } from "@templates/ui/button"
import { Card } from "@templates/ui/card"
import { ActionForm, Choice, ErrorText, FormActions, Input, SubmitButton } from "@templates/ui/form"
import { toast } from "@templates/ui/toast"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { saveCatalogFieldsAction } from "@/app/actions/custom-fields"
import { type FieldData, type FieldInput, fieldName } from "@/lib/custom-fields"

export function collectFields(data: FieldData, form: FormData): FieldInput {
  return {
    schemaVersion: data.schemaVersion,
    recordVersion: data.recordVersion,
    values: Object.fromEntries(
      data.fields.map((f) => [f.id, String(form.get(fieldName(f.id)) ?? "")]),
    ),
  }
}

export function CustomFields({
  data,
  errors,
}: {
  data: FieldData
  errors?: Record<string, string>
}) {
  if (!data.fields.length) return null
  return (
    <fieldset className="grid min-w-0 gap-4 sm:col-span-2 sm:grid-cols-2">
      <legend className="mb-3 w-full border-t pt-4 text-sm font-semibold">Custom fields</legend>
      {data.fields.map((f) => {
        const name = fieldName(f.id)
        const props = {
          name,
          label: f.label + (f.required ? " *" : ""),
          required: f.required,
          defaultValue: data.values[f.id] ?? "",
          error: errors?.[name],
        }
        if (f.kind === "select" || f.kind === "boolean")
          return (
            <Choice key={f.id} {...props}>
              <option value="">Choose…</option>
              {(f.kind === "boolean" ? ["Yes", "No"] : f.options).map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </Choice>
          )
        return (
          <Input
            placeholder={
              f.kind === "number"
                ? "Enter a number"
                : f.kind === "text"
                  ? "Enter a value"
                  : undefined
            }
            key={f.id}
            {...props}
            type={f.kind === "date" ? "date" : "text"}
            inputMode={f.kind === "number" ? "decimal" : undefined}
            maxLength={500}
          />
        )
      })}
    </fieldset>
  )
}

export function CustomDetails({ data, catalogId }: { data: FieldData; catalogId?: string }) {
  const [editing, setEditing] = useState(false)
  const [pending, start] = useTransition()
  const [error, setError] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const router = useRouter()
  if (!data.fields.length) return null
  if (editing && catalogId)
    return (
      <Card>
        <ActionForm
          noValidate
          className="grid gap-4"
          pending={pending}
          errors={errors}
          onSubmit={(e) => {
            e.preventDefault()
            const fields = collectFields(data, new FormData(e.currentTarget))
            start(async () => {
              try {
                const result = await saveCatalogFieldsAction(data.orgId, catalogId, fields)
                if ("error" in result) {
                  setError(result.error)
                  setErrors("fieldErrors" in result ? (result.fieldErrors ?? {}) : {})
                  return
                }
                setEditing(false)
                router.refresh()
                toast.success("Custom fields saved")
              } catch {
                setError("Couldn’t confirm the save. Reload to check the item.")
              }
            })
          }}
        >
          <CustomFields data={data} />
          <ErrorText>{error}</ErrorText>
          <FormActions>
            <SubmitButton>Save changes</SubmitButton>
            <Button
              variant="ghost"
              type="button"
              disabled={pending}
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
          </FormActions>
        </ActionForm>
      </Card>
    )
  return (
    <Card className="grid min-w-0 gap-4 p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Custom fields</h2>
        {catalogId && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setErrors({})
              setError("")
              setEditing(true)
            }}
          >
            Edit fields
          </Button>
        )}
      </div>
      <dl className="grid min-w-0 gap-4 text-sm [overflow-wrap:anywhere] sm:grid-cols-2">
        {data.fields.map((f) => (
          <div key={f.id}>
            <dt className="text-xs text-muted-foreground">{f.label}</dt>
            <dd className="mt-1">{data.values[f.id] || "—"}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}
