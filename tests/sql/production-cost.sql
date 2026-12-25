DO $$
BEGIN
 BEGIN
   UPDATE work_order SET estimate_cents=1 WHERE id=current_setting('test.order')::uuid;
   RAISE EXCEPTION 'estimate was mutable';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
   INSERT INTO work_order_completion(org_id,work_order_id,quantity_milli,scrap_milli,labour_minutes,material_cost_cents,labour_cost_cents,overhead_cost_cents,unit_cost_cents,effort_version)
   SELECT org_id,id,1000,0,10,400,200,0,600,1 FROM work_order WHERE id=current_setting('test.order')::uuid;
   RAISE EXCEPTION 'unapproved timer was posted';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
