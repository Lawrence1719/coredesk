import type { Metadata } from "next"
import { WorkspaceOverview } from "@/components/workspace-overview"
import { workspaces } from "@/config/workspace-overview"

export const metadata: Metadata = { title: workspaces.hr.title }

export default async function OverviewPage({ searchParams }: PageProps<"/hr/overview">) {
  return <WorkspaceOverview workspace="hr" period={(await searchParams).range} />
}
