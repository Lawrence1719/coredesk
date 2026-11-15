import { requireModule } from "@/lib/features"

/** Hidden when the business switches crm off in Settings → Features. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("crm")
  return children
}
