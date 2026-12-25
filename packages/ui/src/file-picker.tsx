"use client"

import { CloudUpload } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { cn } from "./cn"

type FilePickerProps = {
  label: string
  hideLabel?: boolean
  prompt: string
  hint: string
  accept: string
  disabled?: boolean
  icon?: ReactNode
} & (
  | { multiple: true; onFiles: (files: File[]) => void }
  | { multiple?: false; onFile: (file: File) => void }
)

/** A keyboard-accessible file chooser. The caller handles validation, previews and uploads. */
export function FilePicker(props: FilePickerProps) {
  const { label, hideLabel, prompt, hint, accept, disabled, icon } = props
  const id = useId()
  const [over, setOver] = useState(false)
  const [tooMany, setTooMany] = useState(false)

  function select(files: File[]) {
    if (disabled || !files.length) return
    setTooMany(!props.multiple && files.length > 1)
    if (props.multiple) props.onFiles(files)
    else if (files.length === 1 && files[0]) props.onFile(files[0])
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm">
      <input
        id={id}
        type="file"
        className="peer sr-only"
        multiple={props.multiple}
        accept={accept}
        disabled={disabled}
        aria-label={label}
        aria-describedby={`${id}-hint`}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ""
          select(files)
        }}
      />
      {!hideLabel && (
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
      )}
      <label
        htmlFor={id}
        className={cn(
          "flex flex-1 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-muted-foreground/60 bg-muted/20 px-4 py-6 text-center transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
          disabled
            ? "cursor-not-allowed opacity-60"
            : "cursor-pointer hover:border-foreground/70 hover:bg-accent",
          over && !disabled && "border-primary bg-accent",
        )}
        onDragOver={(e) => {
          e.preventDefault()
          if (!e.dataTransfer.types.includes("Files")) return
          e.dataTransfer.dropEffect = disabled ? "none" : "copy"
          setOver(!disabled)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          select(Array.from(e.dataTransfer.files))
        }}
      >
        <span className="pointer-events-none mb-1 text-muted-foreground">
          {icon ?? <CloudUpload aria-hidden className="size-6" />}
        </span>
        <span className="pointer-events-none text-balance font-medium">
          {over && !disabled ? (
            "Drop here"
          ) : (
            <>
              {prompt} or <span className="underline underline-offset-4">browse</span>
            </>
          )}
        </span>
        <span
          id={`${id}-hint`}
          className="pointer-events-none text-balance text-xs text-muted-foreground"
        >
          {hint}
        </span>
      </label>
      {tooMany && (
        <span role="alert" className="text-xs text-danger">
          Choose one file at a time.
        </span>
      )}
    </div>
  )
}
