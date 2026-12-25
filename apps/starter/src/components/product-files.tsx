"use client"

import { ACCEPT, detectType, formatBytes } from "@templates/files/client"
import { Button } from "@templates/ui/button"
import { FilePicker } from "@templates/ui/file-picker"
import { ImagePlus, Paperclip, X } from "lucide-react"
import { useEffect, useState } from "react"
import { uploadRecordFile } from "./files"

const imageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"]
const imageTypeError = "Choose a JPG, PNG, WebP or GIF for the product image."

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
      if (!detected.mime.startsWith("image/")) return imageTypeError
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
  const [imageError, setImageError] = useState("")
  const image = files.find((x) => x.type === "product_image")
  const attachments = files.filter((x) => x.type === "product")
  const limit = formatBytes(media.maxBytes)
  return (
    <fieldset
      disabled={pending}
      className="col-span-full grid min-w-0 gap-4 sm:grid-cols-2 sm:gap-5"
    >
      <legend className="sr-only">Product files</legend>
      <FilePicker
        label="Product image"
        disabled={pending}
        icon={
          <ImagePreview
            file={image && image.file.size <= media.maxBytes ? image.file : undefined}
            imageId={media.imageId}
          />
        }
        prompt={image || media.imageId ? "Drop a new image here" : "Drop an image here"}
        hint={`JPG, PNG, WebP or GIF · ${limit} max`}
        accept={imageTypes.join(",")}
        onFile={(file) => {
          // A drop bypasses the native chooser's accept filter.
          if (file.type && !imageTypes.includes(file.type)) return setImageError(imageTypeError)
          if (!file.size || file.size > media.maxBytes)
            return setImageError(`Choose a non-empty image up to ${limit}.`)
          setImageError("")
          onChange([{ type: "product_image", file }, ...attachments])
        }}
      />
      <FilePicker
        label="Product attachments"
        multiple
        disabled={pending}
        icon={<Paperclip aria-hidden className="size-5" />}
        prompt="Drop files here"
        hint={`Documents, images or ZIP · ${limit} each`}
        accept={ACCEPT}
        onFiles={(selected) => {
          const next = [...files]
          for (const file of selected) {
            if (
              !next.some(
                (x) =>
                  x.type === "product" &&
                  x.file.name === file.name &&
                  x.file.size === file.size &&
                  x.file.lastModified === file.lastModified,
              )
            )
              next.push({ type: "product", file })
          }
          onChange(next)
        }}
      />
      {imageError && (
        <p role="alert" className="col-span-full text-sm text-danger">
          {imageError}
        </p>
      )}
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
