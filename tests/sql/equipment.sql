DO $$
DECLARE machine uuid:=current_setting('test.machine')::uuid; actor uuid:=current_setting('test.actor')::uuid;
 s production_slot;
BEGIN
 PERFORM set_config('coredesk.actor',actor::text,true);
 SELECT * INTO STRICT s FROM production_slot WHERE machine_id=machine AND released IS NULL ORDER BY starts LIMIT 1;
 BEGIN
 INSERT INTO production_shift(org_id,machine_id,starts,ends,created_by) VALUES(s.org_id,machine,s.starts,s.ends,actor);
 RAISE EXCEPTION 'overlapping shift accepted';
 EXCEPTION WHEN exclusion_violation THEN NULL; END;
 BEGIN
 INSERT INTO production_slot(org_id,machine_id,card_id,booking,starts,ends,created_by) VALUES(s.org_id,machine,s.card_id,s.booking,s.starts,s.ends,actor);
 RAISE EXCEPTION 'duplicate capacity accepted';
 EXCEPTION WHEN exclusion_violation THEN NULL; END;
 BEGIN
 DELETE FROM production_slot WHERE id=s.id;
 RAISE EXCEPTION 'deleted booking history';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM set_config('coredesk.actor',gen_random_uuid()::text,true);
 BEGIN
 UPDATE production_slot SET released=now(),reason='Unauthorized release' WHERE id=s.id;
 RAISE EXCEPTION 'foreign actor released booking';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
