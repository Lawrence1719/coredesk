-- The caller sets test.visit to a partially paid $15 visit inside a transaction.
DO $$
DECLARE
  visit uuid := current_setting('test.visit')::uuid;
  original money_entry%ROWTYPE;
  attempt money_entry%ROWTYPE;
  scenario text;
BEGIN
  SELECT * INTO STRICT original FROM money_entry WHERE ref_id=visit AND source='booking';
  BEGIN
    UPDATE booking SET charge_cents=50000 WHERE id=visit;
    RAISE EXCEPTION 'allowed a charge rewrite';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  FOREACH scenario IN ARRAY ARRAY['stale','wrong amount','wrong currency','wrong customer','wrong type','no method','no actor','negative'] LOOP
    attempt := original;
    attempt.id := gen_random_uuid();
    attempt.prior_cents := original.amount_cents;
    CASE scenario
      WHEN 'stale' THEN attempt.prior_cents := 0;
      WHEN 'wrong amount' THEN attempt.amount_cents := 1001;
      WHEN 'wrong currency' THEN attempt.currency := 'EUR';
      WHEN 'wrong customer' THEN attempt.customer_id := NULL;
      WHEN 'wrong type' THEN attempt.ref_type := 'membership_period';
      WHEN 'no method' THEN attempt.collection_method := NULL;
      WHEN 'no actor' THEN attempt.created_by := NULL;
      WHEN 'negative' THEN attempt.amount_cents := -100;
    END CASE;
    BEGIN
      INSERT INTO money_entry SELECT attempt.*;
      RAISE EXCEPTION 'Accepted invalid payment: %', scenario;
    EXCEPTION WHEN check_violation OR insufficient_privilege THEN NULL;
    END;
  END LOOP;
END $$;
