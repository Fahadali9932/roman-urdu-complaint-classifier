-- Synthetic rollback-only work-order assignment scope checks. No real users or records.
DO $qa$
DECLARE h uuid:=gen_random_uuid();o uuid:=gen_random_uuid();adm uuid:=gen_random_uuid();cid uuid:=gen_random_uuid();assigned uuid:=gen_random_uuid();stale uuid:=gen_random_uuid();foreign_c uuid:=gen_random_uuid();ord uuid;due timestamptz:=now()+interval '24 hours';r jsonb:='{}'; stage text:='fixture'; target uuid; op text;
BEGIN
 BEGIN
  INSERT INTO auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data)
  SELECT u,'qa-'||u::text||'@example.invalid','authenticated','authenticated','{}'::jsonb,jsonb_build_object('full_name','Synthetic QA') FROM unnest(ARRAY[h,o,adm]) AS a(u);
  UPDATE public.profiles SET role='department_staff' WHERE id IN(h,o);
  UPDATE public.profiles SET role='main_admin' WHERE id=adm;
  INSERT INTO public.department_memberships(user_id,department_id,status,approved_by,staff_role,must_change_password)
  VALUES(h,'kmc','active',adm,'head',false),(o,'kmc','active',adm,'officer',false);
  INSERT INTO public.complaints(id,reference_number,description,incident_district,incident_locality,incident_public_location,status,assigned_department_id,assigned_department_ids,is_demonstration)
  VALUES(cid,'QA-'||upper(replace(cid::text,'-','')),'QA synthetic issue','QA','QA','QA','under_review',NULL,ARRAY[]::text[],true),
  (stale,'QA-'||upper(replace(stale::text,'-','')),'QA synthetic issue','QA','QA','QA','under_review','kmc',ARRAY['kmc'],true),
  (foreign_c,'QA-'||upper(replace(foreign_c::text,'-','')),'QA synthetic water issue','QA','QA','QA','assigned','kwsc',ARRAY['kwsc'],true),
  (assigned,'QA-'||upper(replace(assigned::text,'-','')),'QA synthetic road damage','QA','QA','QA','assigned','kmc',ARRAY['kmc'],true);
  PERFORM set_config('request.jwt.claim.sub',h::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',h,'role','authenticated','aal','aal2')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  stage:='valid_fixture_order';ord:=public.v1318_assign_work('kmc',assigned,ARRAY[assigned],'Synthetic order',o,due,'Synthetic QA instructions');
  IF ord IS NULL THEN RAISE EXCEPTION 'valid assignment failed'; END IF;r:=r||jsonb_build_object(stage,true);
  FOR target IN SELECT unnest(ARRAY[cid,stale,foreign_c]) LOOP
   FOR op IN SELECT unnest(ARRAY['legacy','create','attach','advisory']) LOOP
    stage:=op||'_'||CASE WHEN target=cid THEN 'unassigned' WHEN target=stale THEN 'held_stale' ELSE 'foreign' END;
    BEGIN
     CASE op
     WHEN 'legacy' THEN PERFORM public.v1318_assign_work('kmc',target,ARRAY[target],'Synthetic order',o,due,'Synthetic QA instructions');
     WHEN 'create' THEN PERFORM public.v16_create_work_order_with_advisory('kmc',target,o,due,'Synthetic QA instructions','Synthetic order','qa-create-'||target::text);
     WHEN 'attach' THEN PERFORM public.v16_attach_report_to_work_order('kmc',ord,target,'qa-attach-'||target::text,'Synthetic attachment');
     ELSE PERFORM public.v16_find_candidate_orders('kmc',target,30,false);
     END CASE;
     RAISE EXCEPTION USING ERRCODE='ZQ003',MESSAGE='unauthorized operation accepted';
    EXCEPTION WHEN insufficient_privilege THEN r:=r||jsonb_build_object(stage,true); END;
   END LOOP;
  END LOOP;
  EXECUTE 'RESET ROLE';
  IF EXISTS(SELECT 1 FROM public.department_work_order_reports WHERE complaint_id IN(cid,stale,foreign_c)) THEN RAISE EXCEPTION 'unauthorized report link';END IF;
  r:=r||'{"no_unauthorized_links":true}';
  RAISE EXCEPTION USING ERRCODE='ZQ001',MESSAGE='rollback synthetic fixtures';
 EXCEPTION WHEN SQLSTATE 'ZQ001' THEN NULL;WHEN OTHERS THEN r:=r||jsonb_build_object('failed_stage',stage,'sqlstate',SQLSTATE,'error',SQLERRM);END;
 IF EXISTS(SELECT 1 FROM auth.users WHERE id IN(h,o,adm)) OR EXISTS(SELECT 1 FROM public.complaints WHERE id IN(cid,assigned,stale,foreign_c)) THEN RAISE EXCEPTION 'fixture rollback failed';END IF;
 r:=r||'{"fixture_rollback":true}';
 IF r?'failed_stage' OR (SELECT count(*) FROM jsonb_each(r) WHERE value='true'::jsonb)<>15 THEN RAISE EXCEPTION 'Work-order scope QA failed: %',r; END IF;
 PERFORM set_config('qa.v30.scope',r::text,false);
END $qa$;
SELECT current_setting('qa.v30.scope',true)::jsonb AS results;
