-- Run against a released order with a live reservation.
DO $test$
DECLARE line work_order_material; site uuid;
BEGIN
 SELECT * INTO STRICT line FROM work_order_material WHERE work_order_id=current_setting('test.work_order')::uuid;
 SELECT location_id INTO site FROM work_order WHERE id=line.work_order_id;
 BEGIN
   UPDATE stock_level SET reserved_milli=0 WHERE product_id=line.component_id AND location_id=site;
   RAISE EXCEPTION 'Expected hold protection';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
   UPDATE stock_level SET quantity_milli=0 WHERE product_id=line.component_id AND location_id=site;
   RAISE EXCEPTION 'Expected physical stock to cover reservations';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
   UPDATE production_material_event SET quantity_milli=1 WHERE material_id=line.id;
   RAISE EXCEPTION 'Expected immutable history';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
   UPDATE work_order_material SET issued_milli=1 WHERE id=line.id;
   RAISE EXCEPTION 'Expected protected material totals';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
   UPDATE work_order SET status='cancelled' WHERE id=line.work_order_id;
   RAISE EXCEPTION 'Expected outstanding hold to block cancellation';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $test$;
