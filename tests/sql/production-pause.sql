DO $$
DECLARE
  target uuid := current_setting('test.order')::uuid;
BEGIN
  IF NOT EXISTS (SELECT FROM work_order WHERE id=target AND status='released') THEN
    RAISE EXCEPTION 'Frozen order must still be readable';
  END IF;
  BEGIN
    UPDATE work_order SET status='cancelled' WHERE id=target;
    RAISE EXCEPTION 'Paused Basic order changed';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'Module disabled: production' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE work_order_material SET required_milli=1000 WHERE work_order_id=target;
    RAISE EXCEPTION 'Paused materials changed';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'Module disabled: production' THEN RAISE; END IF;
  END;
END $$;
