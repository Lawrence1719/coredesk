import { PurchasingTabs } from "@/components/purchasing"
import { requireModule } from "@/lib/features"

/** Hidden when the business switches purchasing off in Settings → Features. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("purchasing")
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PurchasingTabs />
      {children}
    </div>
  )
}
