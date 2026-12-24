"use server"
import { revalidatePath } from "next/cache"
import type { Workspace, WorkspaceLayout } from "@/config/workspace-overview"
import { saveOverviewLayout } from "@/lib/workspace-overview"

export async function saveWorkspace(key: Workspace, memberId: string, layout: WorkspaceLayout) {
  const result = await saveOverviewLayout(key, memberId, layout)
  if (result.ok) revalidatePath("/" + key + "/overview")
  return result
}
