import "server-only"
import { db } from "@templates/db"
import { getFeatures } from "@templates/features"
import { sql } from "drizzle-orm"
import { z } from "zod"
import { componentNeed } from "./definitions"
import { conflict, notFound, type ProductionContext, parse } from "./shared"

type Demand = {
  orderId: string
  number: string
  site: string
  locationId: string
  dueOn: string
  productId: string
  need: number
}
type Supply = { locationId: string; productId: string; date: string | null; qty: number }
type Component = {
  parent: string
  id: string
  quantityMilli: number
  scrapPercent: number
  output: number
}
type Projection = Demand & {
  name: string
  unit: string
  freeApplied: number
  expected: number
  shortage: number
  orderBy: string | null
  parent: string | null
}

function group<T>(rows: T[], key: (row: T) => string) {
  const result = new Map<string, T[]>()
  for (const row of rows) {
    const k = key(row)
    const list = result.get(k)
    if (list) list.push(row)
    else result.set(k, [row])
  }
  return result
}

/** Simulate in due-date order, not per order in isolation. Requisitions have no
 * guaranteed site receipt: leave them to the existing purchase-request calculation. */
export async function datedMaterials(ctx: ProductionContext, through?: string) {
  const until = parse(z.iso.date().optional(), through)
  return db.transaction(
    async (t) => {
      const f = await getFeatures(ctx.orgId, t)
      if (!f.modules.production) throw notFound()
      const demand = await t.execute<Demand>(sql`
      select w.id "orderId", w.number, l.name site, w.location_id "locationId", w.due_on::text "dueOn",
        m.component_id "productId", (ceil(m.required_milli::numeric*(w.quantity_milli+w.scrap_milli)/w.quantity_milli)
          -m.issued_milli-coalesce(b.held,0))::float8 need
      from work_order w join location l on l.id=w.location_id
      join work_order_material m on m.work_order_id=w.id left join production_line_balance b on b.material_id=m.id
      where w.org_id=${ctx.orgId} and production_can(w.org_id,${ctx.user.id},'read',w.location_id)
        and w.status in ('draft','released','in_progress') and w.due_on is not null
        and ${until ? sql`w.due_on<=${until}` : sql`true`}
      order by w.due_on,w.number,m.component_id`)
      if (!demand.length) return []
      const supplies = await t.execute<Supply>(sql`
      with sites as (select id from location where org_id=${ctx.orgId} and production_can(org_id,${ctx.user.id},'read',id))
      select location_id "locationId",product_id "productId",null::text date,(quantity_milli-reserved_milli)::float8 qty
        from stock_level where location_id in (select id from sites)
      union all select location_id,product_id,due_on::text,(quantity_milli-produced_milli)::float8
        from work_order where location_id in (select id from sites) and status in ('released','in_progress') and due_on is not null
      union all select p.location_id,i.product_id,p.expected_on::text,(i.quantity_milli-i.accepted_milli)::float8
        from purchase_order p join purchase_order_line i on i.purchase_order_id=p.id
        where ${f.modules.purchasing} and p.location_id in (select id from sites) and p.expected_on is not null
        and p.status in ('approved','sent','partially_received') and i.product_id is not null
      order by date nulls first`)
      const products = await t.execute<{
        id: string
        name: string
        unit: string
        lead: number | null
      }>(sql`
      select p.id,p.name,p.unit,case when p.replenishment='buy' and ${f.modules.purchasing} then s.lead_time_days end lead
      from product p left join supplier_profile s on s.supplier_id=p.preferred_supplier_id and s.org_id=p.org_id
      where p.org_id=${ctx.orgId}`)
      const parts = await t.execute<Component>(sql`
      select p.id parent,c.component_id id, c.quantity_milli::float8 "quantityMilli",c.scrap_percent "scrapPercent",
        b.output_qty_milli::float8 output from product p join bom b on b.product_id=p.id and b.active
      join bom_component c on c.bom_id=b.id where p.org_id=${ctx.orgId} and p.replenishment<>'buy'
      order by c.position`)
      const byId = new Map(products.map((p) => [p.id, p]))
      const recipes = group(parts, (c) => c.parent)
      const stock = group(supplies, (s) => s.locationId + ":" + s.productId)
      const rows: Projection[] = []
      function expand(d: Demand, path: string[]) {
        if (d.need <= 0) return
        if (path.includes(d.productId))
          throw conflict("Check the recipe: a component depends on itself.")
        const item = byId.get(d.productId)
        if (!item) throw notFound()
        let shortage = d.need
        let freeApplied = 0
        for (const s of stock.get(d.locationId + ":" + d.productId) ?? []) {
          if (!shortage || (s.date && s.date > d.dueOn)) break
          const take = Math.min(shortage, Math.max(s.qty, 0))
          if (!s.date) freeApplied += take
          shortage -= take
          s.qty -= take
        }
        const orderBy =
          shortage && item.lead !== null
            ? new Date(Date.parse(d.dueOn) - item.lead * 86400000).toISOString().slice(0, 10)
            : null
        rows.push({
          ...d,
          name: item.name,
          unit: item.unit,
          parent: byId.get(path.at(-1) ?? "")?.name ?? null,
          freeApplied,
          expected: d.need - shortage - freeApplied,
          shortage,
          orderBy,
        })
        if (shortage)
          for (const c of recipes.get(d.productId) ?? []) {
            expand({ ...d, productId: c.id, need: componentNeed(c, c.output, shortage) }, [
              ...path,
              d.productId,
            ])
          }
      }
      for (const d of demand) expand(d, [])
      return rows
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  )
}
