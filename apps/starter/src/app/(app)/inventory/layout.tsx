import { requireModule } from "@/lib/features"

/** Hidden when the business switches inventory off in Settings → Features. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("inventory")
  return children
}
