import { type FileListItem, formatBytes } from "@templates/files"
import { FileArchive, File as FileIcon, FileImage, FileSpreadsheet, FileText } from "lucide-react"
import { DeleteFileButton } from "@/components/files"
import { RecordReference } from "@/components/record-reference"
import { timeAgo } from "@/components/time-ago"

function iconFor(mime: string) {
  if (mime.startsWith("image/")) return FileImage
  if (mime.includes("spreadsheet") || mime === "text/csv") return FileSpreadsheet
  if (mime === "application/zip") return FileArchive
  if (mime.startsWith("text/") || mime.includes("pdf") || mime.includes("word")) return FileText
  return FileIcon
}

export function FileList({
  files,
  userId,
  canDeleteAny,
}: {
  files: FileListItem[]
  userId: string
  canDeleteAny: boolean
}) {
  return (
    <ul className="divide-y">
      {files.map((f) => {
        const Icon = iconFor(f.mimeType)
        const canDelete = canDeleteAny || f.uploadedBy === userId
        return (
          <li key={f.id} className="flex items-center gap-3 px-5 py-3">
            <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <a
                href={`/api/files/${f.id}`}
                className="block truncate text-sm font-medium hover:underline"
              >
                {f.name}
              </a>
              <p className="text-xs text-muted-foreground">
                {formatBytes(f.size)} <RecordReference code={f.businessRef} /> ·{" "}
                {f.uploaderName ?? "Former member"} · {timeAgo(f.createdAt)}
              </p>
            </div>
            {/^image\/|pdf$/.test(f.mimeType) && (
              <a
                href={`/api/files/${f.id}?inline=1`}
                target="_blank"
                rel="noopener"
                className="hidden text-sm text-muted-foreground hover:text-foreground sm:inline"
              >
                Preview
              </a>
            )}
            {canDelete && <DeleteFileButton id={f.id} name={f.name} />}
          </li>
        )
      })}
    </ul>
  )
}
