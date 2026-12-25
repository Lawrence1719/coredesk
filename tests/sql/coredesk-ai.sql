BEGIN;
DO $test$
DECLARE
 a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); actor uuid := gen_random_uuid(); rev uuid; run uuid;
BEGIN
 INSERT INTO organization(id,name,slug,created_at) VALUES(a,'A',a::text,now()),(b,'B',b::text,now());
 INSERT INTO "user"(id,name,email) VALUES(actor,'Test owner',actor::text || '@example.test');
 INSERT INTO member(organization_id,user_id,role,created_at) VALUES(a,actor,'owner',now()),(b,actor,'member',now());
 BEGIN
   INSERT INTO ai_settings(org_id,updated_by) VALUES(b,actor);
   RAISE EXCEPTION 'Member configured AI';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%owner%' THEN RAISE; END IF; END;
 INSERT INTO ai_settings(org_id,updated_by,enabled,provider,roles,modules,budget_cents,request_limit,schedule)
 VALUES(a,actor,true,'local',array['owner'],array['tasks'],5,10,'daily') RETURNING revision INTO rev;
 BEGIN
   INSERT INTO ai_usage(org_id,actor_id,revision,provider,modules,mode,cents)
   VALUES(a,actor,rev,'local',array['pos'],'ask',2);
   RAISE EXCEPTION 'Ungranted module';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%grant%' THEN RAISE; END IF; END;
 BEGIN
   INSERT INTO ai_usage(org_id,actor_id,revision,provider,modules,mode,cents)
   VALUES(a,gen_random_uuid(),rev,'local',array['tasks'],'ask',2);
   RAISE EXCEPTION 'Foreign actor';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%grant%' THEN RAISE; END IF; END;
 INSERT INTO ai_usage(org_id,actor_id,revision,provider,modules,mode,cents)
 VALUES(a,actor,rev,'local',array['tasks'],'brief',2) RETURNING id INTO run;
 BEGIN
   INSERT INTO ai_usage(org_id,actor_id,revision,provider,modules,mode,cents)
   VALUES(a,actor,rev,'local',array['tasks'],'brief',2);
   RAISE EXCEPTION 'Duplicate daily call';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
   UPDATE ai_usage SET cents=1 WHERE id=run;
   RAISE EXCEPTION 'Changed allowance';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%immutable%' THEN RAISE; END IF; END;
 BEGIN
   INSERT INTO ai_usage(org_id,actor_id,revision,provider,modules,mode,cents)
   VALUES(a,actor,rev,'local',array['tasks'],'ask',4);
   RAISE EXCEPTION 'Over budget';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%limit%' THEN RAISE; END IF; END;
 UPDATE ai_settings SET enabled=false,schedule='off' WHERE org_id=a;
 BEGIN
   INSERT INTO ai_usage(org_id,actor_id,revision,provider,modules,mode,cents)
   VALUES(a,actor,rev,'local',array['tasks'],'ask',1);
   RAISE EXCEPTION 'Stale grant';
 EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%grant%' THEN RAISE; END IF; END;
END $test$;
ROLLBACK;
