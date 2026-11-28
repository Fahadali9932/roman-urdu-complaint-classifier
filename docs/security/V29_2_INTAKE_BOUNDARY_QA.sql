-- V29.2 intake guard regression. Staging QA identities only; all records rollback.
DO $qa$
DECLARE
 c uuid; a jsonb; x uuid; res jsonb:='{}'; cases jsonb; item jsonb; name text; flags jsonb; expected text; pred text; dept_count int; issue_count int; status text; test_stage text:='setup'; input_text text; expected_issue_count int; expected_deps text[];
BEGIN
 BEGIN
 SELECT id INTO c FROM auth.users WHERE raw_app_meta_data->>'qa_run'='f27d9f3f4d46' AND email LIKE '%-citizen-a@example.com';
 IF c IS NULL THEN RAISE EXCEPTION 'Missing QA citizen'; END IF;
 cases:='[
 {"name":"legacy_single","pred":"kmc","flags":{},"status":"assigned","count":1,"issues":1},
 {"name":"consistent_dual","pred":"kmc","deps":["kmc","kwsc"],"items":[{"departmentId":"kmc"},{"departmentId":"kwsc"}],"status":"assigned","count":2,"issues":2},
 {"name":"three_detected","pred":"kmc","deps":["kmc","kwsc","kelectric"],"items":[{"departmentId":"kmc"},{"departmentId":"kwsc"},{"departmentId":"kelectric"}],"status":"under_review","count":0,"issues":3},
 {"name":"duplicate_departments","pred":"kmc","deps":["kmc","kmc"],"items":[{"departmentId":"kmc"}],"status":"under_review","count":0,"issues":1},
 {"name":"duplicate_issues","pred":"kmc","deps":["kmc"],"items":[{"departmentId":"kmc"},{"departmentId":"kmc"}],"status":"under_review","count":0,"issues":1},
 {"name":"extra_issue_department","pred":"kmc","deps":["kmc","kwsc"],"items":[{"departmentId":"kmc"},{"departmentId":"kwsc"},{"departmentId":"kelectric"}],"status":"under_review","count":0,"issues":3},
 {"name":"missing_secondary_issue","pred":"kmc","deps":["kmc","kwsc"],"items":[{"departmentId":"kmc"}],"status":"under_review","count":0,"issues":1},
 {"name":"primary_not_listed","pred":"kelectric","deps":["kmc","kwsc"],"items":[{"departmentId":"kmc"},{"departmentId":"kwsc"}],"status":"under_review","count":0,"issues":2},
 {"name":"unknown_department","pred":"invalid","deps":["invalid","kmc"],"items":[{"departmentId":"invalid"},{"departmentId":"kmc"}],"status":"under_review","count":0,"issues":1},
 {"name":"malformed_department_shape","pred":"kmc","deps":"kmc","items":[{"departmentId":"kmc"}],"status":"under_review","count":0,"issues":1},
 {"name":"malformed_issue_shape","pred":"kmc","deps":["kmc"],"items":{"departmentId":"kmc"},"status":"under_review","count":0,"issues":0},
 {"name":"invalid_issue_confidence","pred":"kmc","deps":["kmc"],"items":[{"departmentId":"kmc","confidence":"invalid"}],"status":"under_review","count":0,"issues":1}
 ]'::jsonb;
 FOR item IN SELECT value FROM jsonb_array_elements(cases) LOOP
  name:=item->>'name';test_stage:=name;pred:=item->>'pred';expected:=item->>'status';expected_issue_count:=(item->>'issues')::int;
  flags:=CASE WHEN item ? 'flags' THEN item->'flags' ELSE jsonb_build_object('multi_department_routing',jsonb_build_object('departments',item->'deps','issues',item->'items')) END;
  EXECUTE 'SET LOCAL ROLE service_role';
  a:=public.submit_citizen_complaint(p_citizen_id=>c,p_title=>'QA intake',p_description=>'QA road damage',p_sanitized_description=>'QA road damage',
      p_redaction_flags=>flags,p_incident_district=>'QA',p_incident_locality=>'QA',p_incident_public_location=>'QA',
      p_citizen_name=>'QA',p_citizen_phone=>'03000000000',p_residential_address=>'QA',p_predicted_department_id=>pred,p_prediction_confidence=>0.9,p_needs_review=>false);
  EXECUTE 'RESET ROLE';
  x:=(a->>'complaint_id')::uuid;
  SELECT c.status,cardinality(c.assigned_department_ids) INTO status,dept_count FROM public.complaints c WHERE c.id=x;
  SELECT count(*) INTO issue_count FROM public.complaint_issues WHERE complaint_id=x;
  IF status IS DISTINCT FROM expected OR dept_count IS DISTINCT FROM (item->>'count')::int OR issue_count IS DISTINCT FROM expected_issue_count OR EXISTS(SELECT 1 FROM public.complaint_issues ci WHERE ci.complaint_id=x AND ci.status IS DISTINCT FROM expected) THEN RAISE EXCEPTION 'Unexpected % status %, assigned %, issues %',name,status,dept_count,issue_count; END IF;
  IF status='assigned' AND (SELECT assigned_department_id FROM public.complaints WHERE id=x) IS DISTINCT FROM pred THEN RAISE EXCEPTION 'Primary mismatch';END IF;
  IF status='under_review' AND (SELECT assigned_department_id FROM public.complaints WHERE id=x) IS NOT NULL THEN RAISE EXCEPTION 'Held complaint has primary department';END IF;
  res:=res||jsonb_build_object(name,true);
 END LOOP;
 test_stage:='word_limit';input_text:=repeat('word ',201);
 EXECUTE 'SET LOCAL ROLE service_role';
 BEGIN
  PERFORM public.submit_citizen_complaint(p_citizen_id=>c,p_description=>input_text,p_sanitized_description=>'QA',p_incident_district=>'QA',p_incident_locality=>'QA',p_incident_public_location=>'QA',p_citizen_name=>'QA',p_citizen_phone=>'03000000000',p_residential_address=>'QA',p_predicted_department_id=>'kmc',p_prediction_confidence=>0.9,p_needs_review=>false);
  RAISE EXCEPTION USING ERRCODE='ZQ002',MESSAGE='word limit accepted';
 EXCEPTION WHEN SQLSTATE 'P0001' THEN
  IF SQLERRM NOT LIKE '%200 words%' THEN RAISE;END IF;
 END;
 EXECUTE 'RESET ROLE';res:=res||'{"direct_rpc_word_limit":true}';
 test_stage:='privacy_hold';
 EXECUTE 'SET LOCAL ROLE service_role';a:=public.submit_citizen_complaint(p_citizen_id=>c,p_description=>'QA private phone 03000000000',p_sanitized_description=>'QA',p_redaction_needs_review=>true,p_incident_district=>'QA',p_incident_locality=>'QA',p_incident_public_location=>'QA',p_citizen_name=>'QA',p_citizen_phone=>'03000000000',p_residential_address=>'QA',p_predicted_department_id=>'kmc',p_prediction_confidence=>0.9,p_needs_review=>false);EXECUTE 'RESET ROLE';
 IF a->>'status'<>'under_review' OR a->>'sanitized_description'<>'Complaint pending privacy review.' THEN RAISE EXCEPTION 'privacy hold incorrect';END IF;
 res:=res||'{"privacy_hold_preserved":true}';
 RAISE EXCEPTION USING ERRCODE='ZQ001',MESSAGE='rollback';
 EXCEPTION WHEN SQLSTATE 'ZQ001' THEN NULL;WHEN OTHERS THEN res:=res||jsonb_build_object('failed_stage',test_stage,'error',SQLERRM,'sqlstate',SQLSTATE);END;
 PERFORM set_config('qa.results',res::text,false);
END $qa$;
SELECT current_setting('qa.results',true)::jsonb results,(select count(*) from public.complaints) complaints,(select count(*) from public.department_work_orders) work_orders;
