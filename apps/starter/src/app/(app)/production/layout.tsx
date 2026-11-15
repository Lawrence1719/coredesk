import { ProductionTabs } from "@/components/production"
import { requireModule } from "@/lib/features"

/** Hidden when the business switches production off in Settings → Features. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("production")
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <ProductionTabs />
      {children}
    </div>
  )
}
