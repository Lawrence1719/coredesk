-- The integration fixture supplies a managed draft in this transaction.
DO $test$
DECLARE draft uuid := current_setting('test.work_order')::uuid;
BEGIN
  BEGIN
    UPDATE work_order SET status='released' WHERE id=draft;
    RAISE EXCEPTION 'Expected an independent release review';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Release review required' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE work_order SET policy_version=NULL WHERE id=draft;
    RAISE EXCEPTION 'Expected pinned policy';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Plan is pinned' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE production_policy SET review=false
      WHERE org_id=(SELECT org_id FROM work_order WHERE id=draft);
    RAISE EXCEPTION 'Expected immutable policy history';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Published production records cannot change' THEN RAISE; END IF;
  END;
END $test$;
