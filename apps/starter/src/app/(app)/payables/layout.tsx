import { PayablesTabs } from "@/components/payables"
import { requireModule } from "@/lib/features"

/** Hidden when the business switches bills to pay off in Settings → Features. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireModule("payables")
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PayablesTabs />
      {children}
    </div>
  )
}
