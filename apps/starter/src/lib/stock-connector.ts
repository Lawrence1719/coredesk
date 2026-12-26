import "server-only"

import {
  InventoryError,
  issueMany,
  restockMany,
  sendLowStockAlerts,
  syncReorderTasks,
} from "@coredesk/inventory"
import { connectStock } from "@coredesk/pos"

connectStock({
  async issue(ctx, input, tx) {
    const { low } = await issueMany(ctx, { ...input, reason: "sold" }, tx)
    return () => sendLowStockAlerts(ctx, low)
  },
  stockErrors: (error) => (error instanceof InventoryError ? error.fieldErrors : undefined),
  restock: restockMany,
  afterReturn: syncReorderTasks,
})
