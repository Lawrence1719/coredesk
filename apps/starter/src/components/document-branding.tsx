"use client"
import type { Features } from "@templates/features/definitions"
import { Button } from "@templates/ui/button"
import { ErrorText, Input, Textarea } from "@templates/ui/form"
import { useState } from "react"
import { AddressEditor } from "./address-fields"

// Re-encode locally: only a small, flattened logo goes into the shared settings.
// Public document readers never request an external URL or a private Files object.
async function resizeLogo(file: File) {
  if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 5 * 1024 * 1024)
    throw new Error()
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement("canvas")
    const scale = Math.min(1, 320 / image.width, 160 / image.height)
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error()
    ctx.fillStyle = "white"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.92, 0.78, 0.55]) {
      const url = canvas.toDataURL("image/jpeg", quality)
      if (url.length <= 24576) return url
    }
    throw new Error()
  } finally {
    image.close()
  }
}

export function DocumentBranding({
  initial,
  pending,
  setPending,
}: {
  initial: Features["documents"]
  pending: boolean
  setPending: (pending: boolean) => void
}) {
  const [logo, setLogo] = useState(initial.logo)
  const [error, setError] = useState("")
  return (
    <section className="grid min-w-0 scroll-mt-24 gap-4" id="documents">
      <div>
        <h2 className="font-semibold">Document branding</h2>
        <p className="text-sm text-muted-foreground">
          Shown on printed documents, PDFs and shared invoices. Leave fields blank to keep your
          organization name and module defaults.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
        <Input
          placeholder="Organization name"
          name="documents.name"
          label="Display name"
          defaultValue={initial.name}
          maxLength={120}
        />
        <Input
          type="color"
          name="documents.accent"
          label="Accent color"
          defaultValue={initial.accent}
          className="cursor-pointer p-1"
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {logo && (
          <img
            src={logo}
            alt="Current document logo"
            className="h-16 w-32 rounded-md border bg-white object-contain p-1"
          />
        )}
        <div className="min-w-0 flex-1 basis-56">
          <Input
            type="file"
            label="Company logo"
            accept="image/png,image/jpeg"
            disabled={pending}
            hint="PNG or JPEG, up to 5 MB. Printed on white."
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (!file) return
              setError("")
              setPending(true)
              try {
                setLogo(await resizeLogo(file))
              } catch {
                setError("Choose a smaller PNG or JPEG. The current logo hasn’t changed.")
              } finally {
                setPending(false)
              }
            }}
          />
          <ErrorText>{error}</ErrorText>
        </div>
        {logo && (
          <Button
            variant="ghost"
            type="button"
            disabled={pending}
            onClick={() => {
              setLogo("")
              setError("")
            }}
          >
            Remove logo
          </Button>
        )}
        <input type="hidden" name="documents.logo" value={logo} />
      </div>
      <AddressEditor
        label="Company address"
        name="documents.address"
        bookName="documents.addressBook"
        initial={initial.addressBook}
      />
      <Textarea
        placeholder="Phone, email and tax ID"
        name="documents.details"
        label="Contact and tax details"
        hint="If your old address is here, remove it after adding the company address above."
        rows={3}
        defaultValue={initial.details}
        maxLength={500}
      />
      <Textarea
        placeholder="e.g. Thank you for your business!"
        name="documents.footer"
        label="Document footer"
        rows={2}
        defaultValue={initial.footer}
        maxLength={300}
      />
    </section>
  )
}
