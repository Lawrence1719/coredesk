-- P7: a module pause freezes Basic and pre-policy orders too. Use the same
-- settings lock as Inventory. Leave identity-only FK cleanup possible.
CREATE TRIGGER production_order_enabled BEFORE INSERT OR UPDATE OF
  status, product_id, bom_id, location_id, quantity_milli, due_on, notes, produced_milli,
  held_milli, scrap_milli, material_cost_cents, absorbed_material_cents, labour_minutes,
  labour_cost_cents, overhead_cost_cents OR DELETE ON work_order
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('production');
--> statement-breakpoint
CREATE TRIGGER production_material_enabled BEFORE INSERT OR UPDATE OR DELETE ON work_order_material
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('production');
--> statement-breakpoint
CREATE TRIGGER production_completion_enabled BEFORE INSERT ON work_order_completion
  FOR EACH ROW EXECUTE FUNCTION guard_module_write('production');
