import type { Metadata } from "next"
import { WorkspaceOverview } from "@/components/workspace-overview"
import { workspaces } from "@/config/workspace-overview"

export const metadata: Metadata = { title: workspaces.sales.title }

export default async function OverviewPage({ searchParams }: PageProps<"/sales/overview">) {
  return <WorkspaceOverview workspace="sales" period={(await searchParams).range} />
}
