BEGIN;
DO $test$
DECLARE
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid();
 x uuid:=gen_random_uuid(); y uuid:=gen_random_uuid(); z uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
BEGIN
 INSERT INTO organization(id,name,slug,created_at) VALUES(a,'A',a::text,now()),(b,'B',b::text,now());
 INSERT INTO "user"(id,name,email) VALUES(actor,'Owner',actor::text||'@example.test');
 INSERT INTO member(organization_id,user_id,role,created_at) VALUES(a,actor,'owner',now());
 INSERT INTO customer(id,org_id,name) VALUES(x,a,'Shop'),(y,a,'Shop'),(z,a,'Shop'),(other,b,'Shop');
 BEGIN
  INSERT INTO contact_link(org_id,source_id,primary_id,linked_by) VALUES(a,x,x,actor);
  RAISE EXCEPTION 'self link';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  INSERT INTO contact_link(org_id,source_id,primary_id,linked_by) VALUES(a,x,other,actor);
  RAISE EXCEPTION 'cross business';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  INSERT INTO contact_link(org_id,source_id,primary_id,linked_by) VALUES(a,x,y,gen_random_uuid());
  RAISE EXCEPTION 'missing owner';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%owner%' THEN RAISE; END IF; END;
 INSERT INTO contact_link(org_id,source_id,primary_id,linked_by) VALUES(a,x,y,actor);
 BEGIN
  INSERT INTO contact_link(org_id,source_id,primary_id,linked_by) VALUES(a,y,z,actor);
  RAISE EXCEPTION 'made chain';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%chain%' THEN RAISE; END IF; END;
 BEGIN
  UPDATE contact_link SET primary_id=z WHERE source_id=x;
  RAISE EXCEPTION 'retargeted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%immutable%' THEN RAISE; END IF; END;
 INSERT INTO contact_link(org_id,source_id,primary_id,linked_by) VALUES(a,z,y,actor);
 DELETE FROM contact_link WHERE org_id=a;
 IF (SELECT count(*) FROM customer WHERE org_id=a)<>3 THEN RAISE EXCEPTION 'lost source records'; END IF;
END $test$;
ROLLBACK;
