import "server-only"
import "./stock-connector"
import { connectReorders, formatQuantity } from "@templates/inventory"
import { announceTask, closeSourceTasks, raiseTask } from "@templates/tasks"

connectReorders(async (ctx, p, after) => {
  if (p.reorderPointMilli > 0 && after <= p.reorderPointMilli) {
    const t = await raiseTask({
      orgId: ctx.orgId,
      title: `Reorder ${p.name} (${formatQuantity(after, p.unit)} left)`,
      duty: "reorders",
      dueOn: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
      source: { type: "product", id: p.id },
      description: p.reorderQtyMilli
        ? `Suggested order: ${formatQuantity(p.reorderQtyMilli, p.unit)}. This task closes by itself when stock is back above ${formatQuantity(p.reorderPointMilli, p.unit)}.`
        : undefined,
    })
    await announceTask(ctx.orgId, t)
  } else await closeSourceTasks(ctx.orgId, { type: "product", id: p.id })
})
