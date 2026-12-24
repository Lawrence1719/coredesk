-- CI contract: all fixtures and temporary functions roll back together.
BEGIN;
CREATE FUNCTION pg_temp.ok(condition boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF condition IS DISTINCT FROM true THEN RAISE EXCEPTION 'Failed: %',label; END IF;
END $$;
CREATE FUNCTION pg_temp.fails(stmt text,expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN
   EXECUTE stmt;
 EXCEPTION WHEN check_violation THEN
   IF SQLERRM=expected THEN RETURN; END IF;
   RAISE;
 END;
 RAISE EXCEPTION 'Expected rejection: %',expected;
END $$;
DO $test$
DECLARE
 tenant uuid:='10000000-0000-4000-8000-000000000001';
 actor uuid:='10000000-0000-4000-8000-000000000002';
 who uuid:='10000000-0000-4000-8000-000000000003';
 north uuid:='10000000-0000-4000-8000-000000000004';
 south uuid:='10000000-0000-4000-8000-000000000005';
 shelf uuid:='10000000-0000-4000-8000-000000000006';
 item uuid:='10000000-0000-4000-8000-000000000007';
 branch uuid:='10000000-0000-4000-8000-000000000008';
BEGIN
 INSERT INTO organization(id,name,slug,created_at) VALUES(tenant,'Scope','scope-db-test',now());
 INSERT INTO "user"(id,name,email) VALUES(actor,'Operator','scope-db@example.test');
 INSERT INTO member(id,organization_id,user_id,role,created_at) VALUES(who,tenant,actor,'member',now());
 INSERT INTO pos_register(id,org_id,name) VALUES(north,tenant,'North'),(south,tenant,'South');
 INSERT INTO location(id,org_id,name) VALUES(shelf,tenant,'Warehouse');
 INSERT INTO product(id,org_id,name,sku) VALUES(item,tenant,'Stock','STOCK');
 INSERT INTO retail_branch(id,org_id,name) VALUES(branch,tenant,'North');
 UPDATE retail_site SET branch_id=branch WHERE org_id=tenant AND id=north;
 PERFORM pg_temp.fails(format('insert into retail_profile values (%L,%L,%L,1)',who,tenant,
  jsonb_build_array(jsonb_build_object('kind','register','target',shelf,'rights',array['pos.sell']))),'Invalid retail scope');
 PERFORM pg_temp.fails(format('insert into retail_profile values (%L,%L,%L,1)',who,tenant,
  jsonb_build_array(jsonb_build_object('kind','register','target',north,'rights',array['pos.read','pos.manage']))),'Invalid retail permissions');
 INSERT INTO retail_profile(member_id,org_id,grants) VALUES(who,tenant,jsonb_build_array(
  jsonb_build_object('kind','branch','target',branch,'rights',array['pos.sell','pos.read']),
  jsonb_build_object('kind','register','target',south,'rights',array['pos.approve','pos.read']),
  jsonb_build_object('kind','location','target',shelf,'rights',array['inventory.request','inventory.read'])));
 PERFORM pg_temp.ok(retail_has(tenant,actor,'pos.approve',south) AND NOT retail_has(tenant,actor,'pos.approve',north),'review stays at its assigned register');
 INSERT INTO pos_shift(org_id,register_id,opening_float_cents,opened_by) VALUES(tenant,north,0,actor);
 PERFORM pg_temp.fails(format('insert into pos_shift(org_id,register_id,opening_float_cents,opened_by) values(%L,%L,0,%L)',tenant,south,actor),'Register operation outside assigned scope');
 INSERT INTO stock_movement(org_id,product_id,location_id,kind,quantity_milli,balance_after_milli,created_by)
 VALUES(tenant,item,shelf,'count',0,0,actor);
 PERFORM pg_temp.fails(format('insert into stock_movement(org_id,product_id,location_id,kind,quantity_milli,balance_after_milli,created_by) values(%L,%L,%L,''count'',1000,1000,%L)',tenant,item,shelf,actor),'Direct posting outside assigned scope');
 PERFORM pg_temp.fails(format('insert into stock_movement(org_id,product_id,location_id,kind,quantity_milli,balance_after_milli,created_by) values(%L,%L,%L,''receive'',1000,1000,%L)',tenant,item,shelf,actor),'Stock movement outside assigned scope');
 UPDATE retail_profile SET grants='[]' WHERE member_id=who;
 PERFORM pg_temp.ok(NOT retail_has(tenant,actor,'pos.sell',north),'revocation does not restore broad access');
END $test$;
ROLLBACK;
