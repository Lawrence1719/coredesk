import { can, requireOrg } from "@templates/auth/guards"
import { listFiles, MAX_FILE_BYTES } from "@templates/files"
import { Card, PageHeader } from "@templates/ui/card"
import { EmptyState } from "@templates/ui/states"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { FileList } from "@/components/file-list"
import { FileDropzone } from "@/components/files"
import { deskAccess } from "@/lib/desk-access"
import { visibleFiles } from "@/lib/record-access"

export const metadata: Metadata = { title: "Files" }

export default async function FilesPage() {
  const { user, orgId } = await requireOrg()
  const [canRead, canUpload, canDeleteAny] = await Promise.all([
    can({ file: ["read"] }),
    can({ file: ["upload"] }),
    can({ file: ["delete"] }),
  ])
  if (!canRead) redirect("/dashboard")
  const files = await listFiles({ orgId }, { visible: await visibleFiles(await deskAccess()) })

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="Files" description="Documents and images shared in this organization." />
      {canUpload && <FileDropzone maxBytes={MAX_FILE_BYTES} />}
      <Card className="overflow-hidden p-0">
        {files.length === 0 ? (
          <EmptyState
            title="No files yet."
            description={
              canUpload && MAX_FILE_BYTES > 0
                ? "Upload a file to share it with your team."
                : undefined
            }
          />
        ) : (
          <FileList files={files} userId={user.id} canDeleteAny={canDeleteAny} />
        )}
      </Card>
    </div>
  )
}
