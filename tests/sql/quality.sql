DO $$
DECLARE h production_quality_event; wo uuid;
BEGIN
 SELECT * INTO STRICT h FROM production_quality_event WHERE id=current_setting('test.hold')::uuid;
 SELECT work_order_id INTO STRICT wo FROM work_order_completion WHERE id=h.completion_id;
 BEGIN
 UPDATE production_quality_event SET quantity_milli=1 WHERE id=h.id;
 RAISE EXCEPTION 'rewrote history';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
 UPDATE work_order SET produced_milli=1000 WHERE id=wo;
 RAISE EXCEPTION 'bypassed receipt';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
 INSERT INTO production_quality_event(org_id,completion_id,actor_id,quantity_milli,kind,source_id,command_key,note)
 VALUES(h.org_id,h.completion_id,h.actor_id,1000,'pass',h.id,gen_random_uuid(),'OK');
 RAISE EXCEPTION 'self approval';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
 INSERT INTO production_quality_event(org_id,completion_id,actor_id,quantity_milli,kind,source_id,command_key,note)
 VALUES(h.org_id,h.completion_id,current_setting('test.inspector')::uuid,1000,'dispose',h.id,gen_random_uuid(),'Broken');
 RAISE EXCEPTION 'disposed without rejection';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
