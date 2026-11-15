import { requireModule } from "@/lib/features"

/** Hidden when the business switches jobs off in Settings → Features. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("jobs")
  return children
}
