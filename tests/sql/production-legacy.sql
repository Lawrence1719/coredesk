-- Minimal released Basic order, using only the columns available at 0047.
DO $$
DECLARE
  tenant uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  site uuid := gen_random_uuid();
  part uuid := gen_random_uuid();
  item uuid := gen_random_uuid();
  recipe uuid := gen_random_uuid();
  wo uuid := gen_random_uuid();
BEGIN
  INSERT INTO organization(id,name,slug,created_at) VALUES (tenant,'Pilot-legacy','pilot-legacy',now());
  INSERT INTO "user"(id,name,email) VALUES (actor,'Owner','legacy@example.test');
  INSERT INTO member(organization_id,user_id,role,created_at) VALUES (tenant,actor,'owner',now());
  INSERT INTO location(id,org_id,name) VALUES (site,tenant,'Factory');
  INSERT INTO product(id,org_id,name,sku,currency,cost_cents) VALUES
    (part,tenant,'Blank','RAW','USD',400),(item,tenant,'Bracket','FIN','USD',600);
  INSERT INTO stock_level(org_id,product_id,location_id,quantity_milli) VALUES (tenant,part,site,4000);
  INSERT INTO stock_movement(org_id,product_id,location_id,kind,quantity_milli,balance_after_milli,unit_cost_cents)
    VALUES (tenant,part,site,'receive',4000,4000,400);
  INSERT INTO bom(id,org_id,product_id,version,output_qty_milli) VALUES (recipe,tenant,item,1,1000);
  INSERT INTO bom_component(org_id,bom_id,position,component_id,quantity_milli) VALUES (tenant,recipe,0,part,1000);
  INSERT INTO work_order(id,org_id,product_id,bom_id,location_id,number,quantity_milli,currency,status,released_at,standard_minutes,labour_rate_cents)
    VALUES (wo,tenant,item,recipe,site,'LEGACY-1',2000,'USD','released',now(),20,1200);
  INSERT INTO work_order_material(org_id,work_order_id,component_id,required_milli) VALUES (tenant,wo,part,2000);
END $$;
