"use client"

import type { CatalogChange } from "@templates/catalog/definitions"
import { centsToInput, formatMoney, parseMoney } from "@templates/pos/definitions"
import { Button } from "@templates/ui/button"
import { ConfirmButton, confirmForm } from "@templates/ui/confirm"
import {
  ActionForm,
  CancelButton,
  ErrorText,
  FormActions,
  Input,
  SubmitButton,
  Textarea,
} from "@templates/ui/form"
import { Dialog, DialogTrigger, ModalContent } from "@templates/ui/sheet"
import { toast } from "@templates/ui/toast"
import { Archive, Pencil, Undo2 } from "lucide-react"
import { useState } from "react"
import { changeCatalogItemAction, type PosResult } from "@/app/actions/pos"
import { useModuleAction } from "./use-module-action"

type Item = {
  id: string
  version: string
  currency: string
  name: string
  sku: string
  unit: string
  status: string
  priceCents: number
  barcode: string | null
  category: string | null
  description: string | null
}

export function CatalogControls({ orgId, item }: { orgId: string; item: Item }) {
  const [open, setOpen] = useState(false)
  const { pending, submit, errors, formError, reset } = useModuleAction<PosResult>()
  const archived = item.status === "archived"
  const close = () => {
    setOpen(false)
    reset()
  }
  const save = (change: CatalogChange["change"]) =>
    submit(
      () =>
        changeCatalogItemAction(orgId, {
          id: item.id,
          version: item.version,
          currency: item.currency,
          change,
        }),
      () => {
        close()
        toast.success(
          { edit: "Item updated", archive: "Item archived", restore: "Item restored" }[
            change.action
          ],
        )
      },
    )
  const action = archived ? "Restore" : "Archive"
  return (
    <>
      <div className="flex items-center justify-end gap-1">
        {!archived && (
          <Dialog
            open={open}
            onOpenChange={(next) => {
              if (!pending) {
                reset()
                setOpen(next)
              }
            }}
          >
            <DialogTrigger asChild>
              <Button variant="quiet" size="sm" aria-label={"Edit " + item.name} disabled={pending}>
                <Pencil />
                <span className="hidden sm:inline">Edit</span>
              </Button>
            </DialogTrigger>
            <ModalContent
              title="Edit POS item"
              description={
                item.sku + " · " + formatMoney(item.priceCents, item.currency) + " per " + item.unit
              }
              busy={pending}
            >
              <ActionForm
                className="grid gap-4"
                pending={pending}
                errors={errors}
                onSubmit={async (e) => {
                  e.preventDefault()
                  const data = new FormData(e.currentTarget)
                  const val = (key: string) => String(data.get(key) ?? "").trim()
                  const price = val("price")
                  const cents = parseMoney(price)
                  if (
                    cents !== null &&
                    cents !== item.priceCents &&
                    !(await confirmForm(e.currentTarget, {
                      title: "Change the till price?",
                      description: `${item.name}: ${formatMoney(item.priceCents, item.currency)} to ${formatMoney(cents, item.currency)} per ${item.unit}. Existing receipts keep their original price.`,
                      confirmLabel: "Change price",
                    }))
                  )
                    return
                  save({
                    action: "edit",
                    fields: {
                      name: val("name"),
                      price,
                      category: val("category"),
                      barcode: val("barcode"),
                      description: val("description"),
                    },
                  })
                }}
              >
                <Input
                  placeholder="e.g. House blend"
                  name="name"
                  label="Item name"
                  defaultValue={item.name}
                  required
                  maxLength={120}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    name="price"
                    label={"Price (" + item.currency + ")"}
                    inputMode="decimal"
                    pattern="[0-9]{1,13}([.][0-9]{1,2})?"
                    title="Enter a price like 12.50, without separators."
                    defaultValue={centsToInput(item.priceCents)}
                    required
                  />
                  <Input
                    placeholder="Scan or enter barcode"
                    name="barcode"
                    label="Barcode"
                    defaultValue={item.barcode ?? ""}
                    maxLength={64}
                  />
                </div>
                <Input
                  placeholder="e.g. Beverages"
                  name="category"
                  label="Category"
                  defaultValue={item.category ?? ""}
                  maxLength={60}
                />
                <Textarea
                  placeholder="Item details, size or variant"
                  name="description"
                  label="Description"
                  defaultValue={item.description ?? ""}
                  rows={3}
                  maxLength={2000}
                />
                <ErrorText>{formError}</ErrorText>
                <FormActions>
                  <SubmitButton>Save changes</SubmitButton>
                  <CancelButton onClick={close} />
                </FormActions>
              </ActionForm>
            </ModalContent>
          </Dialog>
        )}
        <ConfirmButton
          size="sm"
          variant="quiet"
          disabled={pending}
          aria-label={action + " " + item.name}
          title={action}
          confirmation={{
            title: action + " " + item.name + "?",
            description: archived
              ? "This item will be available at the till again at " +
                formatMoney(item.priceCents, item.currency) +
                "."
              : "This removes the item from the till. Past receipts and refunds are not affected.",
            confirmLabel: action + " item",
            tone: archived ? "default" : "danger",
          }}
          onConfirm={() => save({ action: archived ? "restore" : "archive" })}
        >
          {archived ? (
            <>
              <Undo2 />
              <span className="hidden sm:inline">Restore</span>
            </>
          ) : (
            <Archive />
          )}
        </ConfirmButton>
      </div>
      {!open && <ErrorText>{formError}</ErrorText>}
    </>
  )
}
