import type { Metadata } from "next"
import { WorkspaceOverview } from "@/components/workspace-overview"
import { workspaces } from "@/config/workspace-overview"

export const metadata: Metadata = { title: workspaces.inventory.title }

export default async function OverviewPage({ searchParams }: PageProps<"/inventory/overview">) {
  return <WorkspaceOverview workspace="inventory" period={(await searchParams).range} />
}
