"use client"

import { ACCEPT, detectType, formatBytes } from "@templates/files/client"
import { Button } from "@templates/ui/button"
import { ImagePlus, Paperclip, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { uploadRecordFile } from "./files"

export type ProductUpload = {
  file: File
  type: "product" | "product_image"
  error?: string
}

export type ProductMedia = { maxBytes: number; imageId?: string }

// Keep binary data out of the product server action. Check the queue before
// creating a product; the Files endpoint repeats the checks on the actual bytes.
export async function checkProductFiles(files: ProductUpload[], maxBytes: number) {
  for (const { file, type } of files) {
    if (!file.size) return `${file.name} is empty. Remove it or choose another file.`
    if (file.size > maxBytes) return `${file.name} exceeds the ${formatBytes(maxBytes)} limit.`
    const detected = detectType(new Uint8Array(await file.arrayBuffer()), file.name)
    if (!detected) return `${file.name} isn't a supported file. Choose another file.`
    if (type === "product_image") {
      if (!detected.mime.startsWith("image/"))
        return "Choose a JPG, PNG, WebP or GIF for the product image."
      const src = URL.createObjectURL(file)
      try {
        const image = new Image()
        image.src = src
        await image.decode()
      } catch {
        return "This image could not be opened. Choose another image."
      } finally {
        URL.revokeObjectURL(src)
      }
    }
  }
  return null
}

export async function uploadProductFiles(id: string, files: ProductUpload[]) {
  const failed: ProductUpload[] = []
  for (const { type, file } of files) {
    const error = await uploadRecordFile(file, { type, id })
    if (error) failed.push({ type, file, error })
  }
  return failed
}

function ImagePreview({ file, imageId }: { file?: File; imageId?: string }) {
  const [url, setUrl] = useState("")
  useEffect(() => {
    if (!file) return
    const src = URL.createObjectURL(file)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [file])
  const src = file ? url : imageId && `/api/files/${imageId}?inline=1`
  return src ? (
    <img src={src} alt="Product preview" className="size-12 shrink-0 rounded object-contain" />
  ) : (
    <ImagePlus className="size-5 shrink-0 text-muted-foreground" aria-hidden />
  )
}

export function ProductFiles({
  media,
  files,
  onChange,
  pending,
}: {
  media: ProductMedia
  files: ProductUpload[]
  onChange: (files: ProductUpload[]) => void
  pending: boolean
}) {
  const photo = useRef<HTMLInputElement>(null)
  const docs = useRef<HTMLInputElement>(null)
  const image = files.find((x) => x.type === "product_image")
  const attachments = files.filter((x) => x.type === "product")
  const limit = formatBytes(media.maxBytes)
  const style =
    "flex min-h-20 w-full min-w-0 items-center gap-3 rounded-lg border border-dashed px-3 py-2 text-left hover:bg-accent disabled:opacity-60"
  return (
    <fieldset
      disabled={pending}
      className="col-span-full grid min-w-0 gap-4 sm:grid-cols-2 sm:gap-5"
    >
      <legend className="sr-only">Product files</legend>
      <div className="min-w-0">
        <button type="button" className={style} onClick={() => photo.current?.click()}>
          <ImagePreview
            file={image && image.file.size <= media.maxBytes ? image.file : undefined}
            imageId={media.imageId}
          />
          <span className="grid min-w-0 gap-1">
            <span className="text-sm font-medium">
              {image || media.imageId ? "Change product image" : "Add product image"}
            </span>
            <span className="text-xs text-muted-foreground">
              JPG, PNG, WebP or GIF · {limit} max
            </span>
          </span>
        </button>
        <input
          ref={photo}
          type="file"
          hidden
          aria-label="Product image"
          accept="image/jpeg,image/png,image/webp,image/gif"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) onChange([{ type: "product_image", file }, ...attachments])
            e.target.value = ""
          }}
        />
      </div>
      <div className="min-w-0">
        <button type="button" className={style} onClick={() => docs.current?.click()}>
          <Paperclip aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          <span className="grid min-w-0 gap-1">
            <span className="text-sm font-medium">Add attachments</span>
            <span className="text-xs text-muted-foreground">
              Documents, images or ZIP · {limit} each
            </span>
          </span>
        </button>
        <input
          ref={docs}
          type="file"
          hidden
          aria-label="Product attachments"
          multiple
          accept={ACCEPT}
          onChange={(e) => {
            const next = [...files]
            for (const file of Array.from(e.target.files ?? [])) {
              if (
                !attachments.some(
                  (x) =>
                    x.file.name === file.name &&
                    x.file.size === file.size &&
                    x.file.lastModified === file.lastModified,
                )
              )
                next.push({ type: "product", file })
            }
            onChange(next)
            e.target.value = ""
          }}
        />
      </div>
      {files.length > 0 && (
        <ul aria-live="polite" className="col-span-full min-w-0 divide-y">
          {files.map((item, i) => (
            <li key={i} className="flex min-w-0 items-center gap-2 py-1 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate">{item.file.name}</p>
                {item.error && <p className="text-xs text-danger">{item.error}</p>}
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">
                {formatBytes(item.file.size)}
              </span>
              <Button
                type="button"
                variant="quiet"
                size="icon"
                aria-label={`Remove ${item.file.name}`}
                onClick={() => onChange(files.filter((x) => x !== item))}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  )
}
