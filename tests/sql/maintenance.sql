BEGIN;
DO $test$
DECLARE
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid();
 x uuid:=gen_random_uuid(); y uuid:=gen_random_uuid(); rev uuid;
BEGIN
 INSERT INTO organization(id,name,slug,created_at) VALUES(a,'A',a::text,now()),(b,'B',b::text,now());
 INSERT INTO "user"(id,name,email) VALUES(actor,'Owner',actor::text||'@example.test');
 INSERT INTO member(organization_id,user_id,role,created_at) VALUES(a,actor,'owner',now()),(b,actor,'admin',now());
 INSERT INTO customer(id,org_id,name) VALUES(x,a,'First');
 BEGIN
  INSERT INTO business_maintenance(org_id,changed_by,minutes,reason) VALUES(b,actor,15,'test');
  RAISE EXCEPTION 'admin could pause another business';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%owner%' THEN RAISE; END IF; END;
 BEGIN
  INSERT INTO business_maintenance(org_id,changed_by,minutes,reason) VALUES(a,actor,500,'test');
  RAISE EXCEPTION 'unbounded duration';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO business_maintenance(org_id,changed_by,minutes,reason) VALUES(a,actor,15,'Upgrade') RETURNING revision INTO rev;
 IF NOT business_paused(a) OR business_paused(b) THEN RAISE EXCEPTION 'wrong scope'; END IF;
 INSERT INTO customer(id,org_id,name) VALUES(y,b,'Allowed');
 BEGIN
  INSERT INTO customer(org_id,name) VALUES(a,'New');
  RAISE EXCEPTION 'paused insert';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%maintenance%' THEN RAISE; END IF; END;
 BEGIN
  UPDATE customer SET name='Edit' WHERE id=x;
  RAISE EXCEPTION 'paused update';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%maintenance%' THEN RAISE; END IF; END;
 BEGIN
  DELETE FROM customer WHERE id=x;
  RAISE EXCEPTION 'paused delete';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%maintenance%' THEN RAISE; END IF; END;
 BEGIN
  UPDATE customer SET org_id=a WHERE id=y;
  RAISE EXCEPTION 'moved into paused tenant';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%maintenance%' THEN RAISE; END IF; END;
 BEGIN
  DELETE FROM business_maintenance WHERE org_id=a;
  RAISE EXCEPTION 'erased pause';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE business_maintenance SET minutes=0,reason='' WHERE org_id=a AND revision=rev;
 IF business_paused(a) OR (SELECT revision=rev FROM business_maintenance WHERE org_id=a) THEN RAISE EXCEPTION 'resume failed'; END IF;
 UPDATE customer SET name='Resumed' WHERE id=x;
 IF (SELECT count(*) FROM audit_log WHERE org_id=a AND action IN ('maintenance.paused','maintenance.resumed'))<>2 THEN RAISE EXCEPTION 'missing audit'; END IF;
 UPDATE business_maintenance SET minutes=15,reason='Short window' WHERE org_id=a;
 IF NOT EXISTS (SELECT FROM business_maintenance WHERE org_id=a AND until=changed_at+interval '15 minutes') THEN
   RAISE EXCEPTION 'wrong deadline';
 END IF;
 -- Simulate elapsed time only in this rolled-back fixture. The guard and
 -- business_paused function remain enabled; no scheduler performs a resume.
 ALTER TABLE business_maintenance DISABLE TRIGGER maintenance_transition;
 UPDATE business_maintenance SET until=statement_timestamp()-interval '1 second' WHERE org_id=a;
 ALTER TABLE business_maintenance ENABLE TRIGGER maintenance_transition;
 IF business_paused(a) THEN RAISE EXCEPTION 'expired pause'; END IF;
 UPDATE customer SET name='Automatically resumed' WHERE id=x;
END $test$;
ROLLBACK;
