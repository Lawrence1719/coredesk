import { readFileSync } from "node:fs"

// Compose only the requested tables and their constraints from the versioned
// migrations. Never bootstrap the full suite and drop the unwanted tables.
export function pilotSchema(pilot) {
  const inventory = pilot === "inventory" || pilot === "shop"
  const pos = pilot === "pos" || pilot === "shop"
  if (!inventory && !pos) throw new Error("No standalone schema for " + pilot)
  const selected = (s) =>
    !s.startsWith("-- @") ||
    (inventory && s.startsWith("-- @inventory")) ||
    (pos && s.startsWith("-- @pos"))
  const parts = (file) =>
    readFileSync(new URL(`./drizzle/${file}.sql`, import.meta.url), "utf8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean)
  const retail = [
    ...parts("0039_retail_workflows").filter(
      (s) => selected(s) && (pos || !s.startsWith('ALTER TABLE "catalog_item"')),
    ),
    ...parts("0040_retail_scope").filter(selected),
  ]
  const shared = [
    ...parts("0000_auth"),
    ...parts("0041_workspace_preferences"),
    ...parts("0001_audit_log"),
    ...parts("0002_audit_log_append_only"),
    ...parts("0003_notifications"),
    ...parts("0024_foundations").filter((s) => !s.includes("hr_department")),
    ...parts("0025_foundation_rules").filter((s) =>
      /"(org_features|business_event|business_event_delivery|approval_\w+)"|FUNCTION (business_event|approval_decision)_protect/.test(
        s,
      ),
    ),
  ]
  const guards = parts("0037_module_write_guards")
  shared.push(
    ...guards.filter((s) =>
      /CREATE FUNCTION (locked_org_settings|guard_module_write|guard_approval_decision)\(|CREATE TRIGGER approval_decision_guard/.test(
        s,
      ),
    ),
  )
  if (inventory)
    shared.push(
      ...parts("0010_inventory"),
      ...parts("0011_inventory_ledger"),
      ...parts("0049_material_control").filter(
        (s) => s.startsWith('ALTER TABLE "stock_level"') || s.startsWith("-- P3: reservations"),
      ),
      ...parts("0044_structured_addresses").filter((s) => s.startsWith('ALTER TABLE "location"')),
      ...parts("0027_purchasing").filter((s) => s.startsWith('ALTER TABLE "product" ADD COLUMN')),
      ...guards.filter((s) => s.includes("CREATE TRIGGER inventory_")),
    )
  if (pos)
    shared.push(
      ...parts("0016_pos").filter(
        (s) =>
          !s.includes("pos_sale_customer_fk") &&
          (inventory ||
            (!s.includes("pos_register_location_fk") && !s.includes("pos_sale_line_product_fk"))),
      ),
      ...parts("0017_pos_locks"),
      ...parts("0022_connect").filter(
        (s) =>
          (s.includes('"money_entry"') || s.includes('"pos_settings"')) &&
          !s.includes("money_entry_customer_fk"),
      ),
      ...parts("0047_service_collections").filter(
        (s) =>
          s.startsWith('ALTER TABLE "money_entry" ADD COLUMN') ||
          s.startsWith('CREATE UNIQUE INDEX "money_entry_collection_step"'),
      ),
      ...parts("0023_ledger_rules").filter((s) => !s.includes('"membership_plan"')),
      ...parts("0025_foundation_rules").filter((s) => s.includes('"money_entry"')),
      ...guards.filter(
        (s) =>
          s.includes("CREATE TRIGGER pos_") || s.includes("CREATE FUNCTION guard_pos_shutdown"),
      ),
      ...parts("0038_standalone_catalog"),
    )
  const fields = parts("0042_custom_fields").filter(
    (s) =>
      !s.includes('"customer_fields"') &&
      (inventory || !s.includes('"product_fields"')) &&
      (pos || !s.includes('"catalog_item_fields"')),
  )
  const references = parts("0054_automatic_references").filter(
    (s) => selected(s) || (inventory && pos && s.startsWith("-- @combined")),
  )
  return [
    ...shared,
    ...retail,
    ...fields,
    ...(pos ? parts("0045_pos_journal") : []),
    ...references,
    ...parts("0058_system_maintenance"),
  ]
}
