import type { Metadata } from "next"
import { WorkspaceOverview } from "@/components/workspace-overview"
import { workspaces } from "@/config/workspace-overview"

export const metadata: Metadata = { title: workspaces.purchasing.title }

export default async function OverviewPage({ searchParams }: PageProps<"/purchasing/overview">) {
  return <WorkspaceOverview workspace="purchasing" period={(await searchParams).range} />
}
