import { requireModule } from "@/lib/features"

/** Hidden when the business switches pos off in Settings → Features. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("pos")
  return children
}
