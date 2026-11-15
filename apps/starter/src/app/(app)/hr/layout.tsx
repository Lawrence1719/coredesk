import { requireModule } from "@/lib/features"

/** Hidden when the business switches hr off in Settings → Features. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("hr")
  return children
}
