-- Run inside a disposable transaction in pos-journal.test.ts. No elevated role.
DO $$
DECLARE
  tenant uuid := current_setting('test.journal_org')::uuid;
  other_org uuid := current_setting('test.other_org')::uuid;
  source pos_sale%ROWTYPE;
  posted pos_journal%ROWTYPE;
  bad uuid := gen_random_uuid();
BEGIN
  SELECT * INTO STRICT source FROM pos_sale WHERE org_id = tenant;
  SELECT * INTO STRICT posted FROM pos_journal WHERE org_id = tenant AND sale_id = source.id;
  IF (SELECT sum(amount_cents) FROM pos_journal_line WHERE journal_id = posted.id) IS DISTINCT FROM 0
    OR (SELECT count(*) FROM pos_journal_line WHERE journal_id = posted.id) < 4
    THEN RAISE EXCEPTION 'Missing or unbalanced posting'; END IF;

  BEGIN
    INSERT INTO pos_journal(org_id,sale_id,currency,posted_at) VALUES(tenant,source.id,'USD',now());
    RAISE EXCEPTION 'Accepted duplicate source';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO pos_journal_line(org_id,journal_id,account,amount_cents)
      VALUES(other_org,posted.id,'cash',10);
    RAISE EXCEPTION 'Accepted cross-business line';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE pos_journal_line SET amount_cents=0 WHERE journal_id=posted.id;
    RAISE EXCEPTION 'Changed posted amount';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM pos_journal WHERE id=posted.id;
    RAISE EXCEPTION 'Deleted journal';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO pos_payment(org_id,sale_id,tender,amount_cents,tendered_cents)
      VALUES(tenant,source.id,'cash',100,100);
    RAISE EXCEPTION 'Extended a sealed receipt';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'Receipt already posted' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO pos_sale(id,org_id,number,client_key,shift_id,register_id,currency,
        subtotal_cents,discount_cents,tax_cents,total_cents)
      VALUES(bad,tenant,'BAD',gen_random_uuid(),source.shift_id,source.register_id,'USD',100,0,0,100);
    INSERT INTO pos_sale_line(org_id,sale_id,position,description,quantity_milli,unit_price_cents,discount_cents,tax_rate_bp,tax_cents,total_cents)
      VALUES(tenant,bad,0,'Underpaid',1000,100,0,0,0,100);
    INSERT INTO pos_payment(org_id,sale_id,tender,amount_cents,tendered_cents)
      VALUES(tenant,bad,'cash',99,99);
    SET CONSTRAINTS post_pos_sale IMMEDIATE;
    RAISE EXCEPTION 'Accepted unbalanced sale';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'Unbalanced POS journal' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO pos_sale(id,org_id,number,client_key,shift_id,register_id,currency,
        subtotal_cents,discount_cents,tax_cents,total_cents)
      VALUES(bad,tenant,'BAD',gen_random_uuid(),source.shift_id,source.register_id,'PHP',100,0,0,100);
    SET CONSTRAINTS post_pos_sale IMMEDIATE;
    RAISE EXCEPTION 'Accepted mismatched currency';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'POS journal currency mismatch' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT FROM pos_sale WHERE id = bad) OR EXISTS (SELECT FROM pos_journal WHERE sale_id = bad)
    THEN RAISE EXCEPTION 'Partial write after failed posting'; END IF;
END $$;
