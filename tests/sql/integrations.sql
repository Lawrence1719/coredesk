BEGIN;
DO $test$
DECLARE
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); app uuid; evt uuid; actor uuid := gen_random_uuid();
BEGIN
  INSERT INTO organization(id,name,slug,created_at) VALUES(a,'A',a::text,now()),(b,'B',b::text,now());
  INSERT INTO "user"(id,name,email) VALUES(actor,'Test owner',actor::text || '@example.test');
  INSERT INTO member(organization_id,user_id,role,created_at) VALUES(a,actor,'owner',now()),(b,actor,'member',now());
  BEGIN
    INSERT INTO connected_app(org_id,created_by,name,kind,scopes,key_hash)
      VALUES(b,actor,'Sales','api',array['sale.completed'],repeat('b',64));
    RAISE EXCEPTION 'Member issued an API key';
  EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%business owner%' THEN RAISE; END IF; END;
  INSERT INTO connected_app(org_id,created_by,name,kind,scopes,key_hash)
    VALUES(a,actor,'Sales','api',array['sale.completed'],repeat('a',64)) RETURNING id INTO app;
  INSERT INTO business_event(org_id,type,payload) VALUES(a,'sale.completed','{}'),(a,'invoice.paid','{}');
  INSERT INTO business_event(org_id,type,payload) VALUES(b,'sale.completed','{}') RETURNING id INTO evt;
  IF (SELECT count(*) FROM integration_delivery WHERE app_id=app) <> 1 THEN RAISE EXCEPTION 'Wrong subscribed events'; END IF;
  BEGIN
    INSERT INTO integration_delivery(app_id,event_id) VALUES(app,evt);
    RAISE EXCEPTION 'Cross-organization link';
  EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%outside%' THEN RAISE; END IF; END;
  BEGIN
    UPDATE connected_app SET org_id=b WHERE id=app;
    RAISE EXCEPTION 'Reassigned app';
  EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%immutable%' THEN RAISE; END IF; END;
  UPDATE connected_app SET revoked_at=now() WHERE id=app;
  BEGIN
    UPDATE connected_app SET revoked_at=null WHERE id=app;
    RAISE EXCEPTION 'Restored revoked app';
  EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%revoked%' THEN RAISE; END IF; END;
  INSERT INTO business_event(org_id,type,payload) VALUES(a,'sale.completed','{}');
  IF (SELECT count(*) FROM integration_delivery WHERE app_id=app) <> 1 THEN RAISE EXCEPTION 'Revoked app received event'; END IF;
END $test$;
ROLLBACK;
