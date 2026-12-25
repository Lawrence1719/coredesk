-- Executed against the migrated test database by payroll-runs.test.ts in CI.
BEGIN;
CREATE FUNCTION pg_temp.fails(stmt text, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN check_violation OR unique_violation OR exclusion_violation THEN
    IF strpos(SQLERRM,message) = 0 THEN RAISE; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected failure: %',message;
END $$;
CREATE FUNCTION pg_temp.ok(condition boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF condition IS NOT TRUE THEN RAISE EXCEPTION 'Failed: %',label; END IF;
END $$;
INSERT INTO organization(id,name,slug,created_at) VALUES
('aa000000-0000-4000-8000-000000000001','Payroll','payroll-sql-check',now());
INSERT INTO "user"(id,name,email) VALUES
('aa000000-0000-4000-8000-000000000002','Owner','owner@payroll-sql.example'),
('aa000000-0000-4000-8000-000000000003','Reviewer','review@payroll-sql.example'),
('aa000000-0000-4000-8000-000000000004','Member','member@payroll-sql.example');
INSERT INTO member(organization_id,user_id,role,created_at)
SELECT 'aa000000-0000-4000-8000-000000000001',id,CASE name WHEN 'Owner' THEN 'owner' WHEN 'Reviewer' THEN 'admin' ELSE 'member' END,now()
FROM "user" WHERE email LIKE '%@payroll-sql.example';
INSERT INTO employee(id,org_id,name,start_date) VALUES
('aa000000-0000-4000-8000-000000000005','aa000000-0000-4000-8000-000000000001','Staff','2024-01-01');

SET LOCAL app.payroll_actor='aa000000-0000-4000-8000-000000000002';
INSERT INTO payroll_run(id,org_id,week,submitted_by,revision,snapshot) VALUES
('aa000000-0000-4000-8000-000000000006','aa000000-0000-4000-8000-000000000001','2024-01-01',
 current_setting('app.payroll_actor')::uuid,repeat('a',64),
 '{"week":"2024-01-01","blocked":0,"people":[{"id":"aa000000-0000-4000-8000-000000000005","currency":"PHP","grossCents":35700,"flags":[]}],"totals":[{"currency":"PHP","cents":35700}]}');
SELECT pg_temp.fails($q$UPDATE payroll_run SET status='approved',reviewed_by=submitted_by WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'different manager');
SELECT pg_temp.fails($q$UPDATE payroll_run SET status='paid',paid_by=submitted_by WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'Invalid payroll transition');
SELECT pg_temp.fails($q$INSERT INTO payroll_run(org_id,week,submitted_by,revision,snapshot)
  SELECT org_id,week,submitted_by,revision,snapshot FROM payroll_run WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'payroll_active_week');
SELECT pg_temp.fails($q$INSERT INTO payroll_run(org_id,week,submitted_by,revision,snapshot)
  SELECT org_id,week,submitted_by,revision,jsonb_set(snapshot,'{totals,0,cents}','100') FROM payroll_run WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'totals must match');
SELECT pg_temp.fails($q$INSERT INTO money_entry(org_id,source,ref_type,ref_id,currency,amount_cents)
  SELECT org_id,'payroll','payroll_run',id,'PHP',-35700 FROM payroll_run WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'through approved payroll');
SET LOCAL app.payroll_actor='aa000000-0000-4000-8000-000000000004';
SELECT pg_temp.fails($q$UPDATE payroll_run SET status='approved',reviewed_by=current_setting('app.payroll_actor')::uuid WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'HR management access');
SET LOCAL app.payroll_actor='aa000000-0000-4000-8000-000000000003';
UPDATE payroll_run SET status='approved',reviewed_by=current_setting('app.payroll_actor')::uuid WHERE id='aa000000-0000-4000-8000-000000000006';
SELECT pg_temp.ok(NOT EXISTS(SELECT FROM money_entry WHERE ref_id='aa000000-0000-4000-8000-000000000006'),'approval does not post');
SELECT pg_temp.fails($q$UPDATE payroll_run SET snapshot='{}' WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'locked');
SELECT pg_temp.fails($q$UPDATE payroll_run SET status='paid',paid_by=reviewed_by WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'payment reference');
-- A ledger failure must not mark a run paid or leave a paid audit event.
CREATE FUNCTION pg_temp.reject_posting() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Simulated ledger failure' USING ERRCODE='check_violation';
END $$;
CREATE TRIGGER fail_payroll_posting BEFORE INSERT ON money_entry FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_posting();
SELECT pg_temp.fails($q$UPDATE payroll_run SET status='paid',paid_by=reviewed_by,reference='RETRY' WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'Simulated ledger failure');
SELECT pg_temp.ok((SELECT status='approved' AND paid_at IS NULL FROM payroll_run WHERE id='aa000000-0000-4000-8000-000000000006'),'unchanged on failure');
SELECT pg_temp.ok(NOT EXISTS(SELECT FROM audit_log WHERE target_id='aa000000-0000-4000-8000-000000000006' AND action='payroll.paid'),'no false payment audit event');
DROP TRIGGER fail_payroll_posting ON money_entry;
UPDATE payroll_run SET status='paid',paid_by=reviewed_by,reference='TEST' WHERE id='aa000000-0000-4000-8000-000000000006';
SELECT pg_temp.fails($q$UPDATE payroll_run SET status='paid' WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'Invalid payroll transition');
SELECT pg_temp.fails($q$DELETE FROM payroll_run WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'cannot be deleted');
SELECT pg_temp.ok((SELECT count(*)=1 AND sum(amount_cents)=-35700 FROM money_entry WHERE ref_id='aa000000-0000-4000-8000-000000000006'),'posted once');
SELECT pg_temp.ok((SELECT count(*)=4 AND sum(cents)=0 FROM payroll_journal WHERE run_id='aa000000-0000-4000-8000-000000000006'),'legacy journal balances');
UPDATE employee SET pay_type='hourly',pay_currency='PHP',pay_rate_cents=1000 WHERE id='aa000000-0000-4000-8000-000000000005';
SELECT pg_temp.fails($q$INSERT INTO payroll_adjustment SELECT org_id,'2024-01-01','monthly',id,'PHP','[]',current_setting('app.payroll_actor')::uuid FROM employee WHERE id='aa000000-0000-4000-8000-000000000005'$q$,'locked payroll period');
SELECT pg_temp.fails($q$INSERT INTO payroll_adjustment SELECT org_id,'2024-02-01','monthly',id,'PHP','[{"kind":"tax","label":"Tax","cents":-1}]',current_setting('app.payroll_actor')::uuid FROM employee WHERE id='aa000000-0000-4000-8000-000000000005'$q$,'payroll_adjustment_valid');
SET LOCAL app.payroll_actor='aa000000-0000-4000-8000-000000000004';
SELECT pg_temp.fails($q$INSERT INTO payroll_adjustment SELECT org_id,'2024-02-01','monthly',id,'PHP','[]',current_setting('app.payroll_actor')::uuid FROM employee WHERE id='aa000000-0000-4000-8000-000000000005'$q$,'HR management access');
SET LOCAL app.payroll_actor='aa000000-0000-4000-8000-000000000002';
CREATE TEMP VIEW feb_run AS SELECT org_id,submitted_by,revision,
  '{"week":"2024-02-01","frequency":"monthly","end":"2024-02-29","blocked":0,"people":[{"id":"aa000000-0000-4000-8000-000000000005","currency":"PHP","baseCents":35700,"grossCents":35700,"netCents":35000,"items":[{"kind":"tax","label":"Tax","cents":700}],"flags":[]}],"totals":[{"currency":"PHP","cents":35700}]}'::jsonb AS snapshot
  FROM payroll_run WHERE id='aa000000-0000-4000-8000-000000000006';
SELECT pg_temp.fails($q$INSERT INTO payroll_run(org_id,week,submitted_by,revision,snapshot)
  SELECT org_id,'2024-02-01',submitted_by,revision,jsonb_set(snapshot,'{people,0,netCents}','35600') FROM feb_run$q$,'Invalid payroll breakdown');
INSERT INTO payroll_run(org_id,week,submitted_by,revision,snapshot)
  SELECT org_id,'2024-02-01',submitted_by,revision,snapshot FROM feb_run;
SELECT pg_temp.fails($q$INSERT INTO payroll_run(org_id,week,submitted_by,revision,snapshot)
  SELECT org_id,'2024-01-29',submitted_by,revision,snapshot||'{"week":"2024-01-29"}'::jsonb FROM payroll_run WHERE id='aa000000-0000-4000-8000-000000000006'$q$,'payroll_periods_no_overlap');
ROLLBACK;
