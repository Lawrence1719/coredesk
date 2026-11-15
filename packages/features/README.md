# Business features

What each business uses, and how. One settings document per organization, laid over defaults in code, so a new business works out of the box and adding an option needs no migration.

## What's in it

- **Business:** default currency and time zone for new modules.
- **Modules:** switch any module off. Its menu items disappear and its pages return 404; its data stays, and switching it back on brings everything back.
- **Approvals:** on or off, and whether people may approve their own requests.
- **Purchasing:** requests required, supplier quotes (never / above an amount / always), quality checks, partial deliveries, over-delivery tolerance, automatic low-stock requests.
- **Bills to pay:** two- or three-way matching (or none), hold or refuse mismatches, price and quantity leeway, default payment terms.
- **Production:** backflush or manual materials, costing level and overhead, product cost updates, over-production, make ahead, make to order, ask for short materials on release.
- **Jobs:** your own stages, fixed or cost-plus billing, markup, deposit, labour rate, customer sign-off.
- **Automation:** what happens by itself, e.g. a won deal becoming a draft order.

Owners and admins change them at **Settings → Features**.

## Using it

```ts
import { getFeatures, setFeatures } from "@templates/features"

const f = await getFeatures(orgId)
if (f.modules.orders && f.automation.wonDealCreatesOrder) {
  // ...
}

await setFeatures({ orgId, user: { id: userId } }, { modules: { pos: false } }) // only what changes
```

- `getFeatures` never throws on bad data: an unknown key is dropped and a malformed value falls back to its default.
- `setFeatures` accepts known keys with the right types only, and is row-locked, so two admins saving different switches at once both stick.
- In the starter, nav items carry a `feature` key (hidden when off) and each module's `layout.tsx` calls `requireModule("pos")`.

## Adding an option

Add it to `featuresSchema` and `FEATURE_DEFAULTS` in `src/definitions.ts`, then read it with `getFeatures`. That's all; stored documents pick up the default.

## Setup

`pnpm --filter @templates/db db:migrate` creates the `org_features` table. It needs the Auth module.
