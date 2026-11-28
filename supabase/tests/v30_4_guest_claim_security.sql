-- Staging-only, synthetic fixture, subtransaction rollback even on failure.
DO $qa$
DECLARE
  u uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid();
  qkey text := 'claim:' || u::text;
  qkey2 text := 'claim:' || u2::text;
  ref text := 'QA-V304-' || upper(replace(c::text,'-',''));
  good text := repeat('a',64);
  r jsonb := '{}'::jsonb;
  out_result jsonb;
  stage text := 'fixture';
  probe text;
  test_name text;
BEGIN
  BEGIN
    INSERT INTO auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data)
    VALUES(u,'qa-'||u::text||'@example.invalid','authenticated','authenticated','{}','{"full_name":"Synthetic QA"}');
    INSERT INTO auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data)
    VALUES(u2,'qa-'||u2::text||'@example.invalid','authenticated','authenticated','{}','{"full_name":"Synthetic QA 2"}');
    IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=u AND role='citizen') OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=u2 AND role='citizen') THEN
      RAISE EXCEPTION 'Synthetic citizen profile not created';
    END IF;
    INSERT INTO public.complaints(id,reference_number,description,incident_district,incident_locality,incident_public_location,status,claim_code_hash)
    VALUES(c,ref,'QA fictional road damage','QA','QA','QA','under_review',good);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','aal','aal1')::text,true);
    PERFORM set_config('request.jwt.claim.sub',u::text,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    FOR test_name,probe IN SELECT * FROM (VALUES ('null_digest',NULL::text),('empty_digest',''),('malformed_digest','bad'),('incorrect_digest',repeat('b',64))) AS checks(name,digest) LOOP
      stage:=test_name;
      out_result:=public.claim_guest_complaint(ref,probe);
      IF out_result->>'success' IS DISTINCT FROM 'false' OR out_result->>'error' IS DISTINCT FROM 'Invalid reference number or claim code.' THEN RAISE EXCEPTION 'invalid claim not rejected'; END IF;
      r:=r||jsonb_build_object(test_name,true);
    END LOOP;
    EXECUTE 'RESET ROLE';
    stage:='invalid_claim_preserves_ownership';
    IF NOT EXISTS(SELECT 1 FROM public.complaints WHERE id=c AND citizen_id IS NULL AND claim_code_hash=good) THEN RAISE EXCEPTION 'Invalid claim mutated complaint'; END IF;
    r:=r||jsonb_build_object(stage,true);
    stage:='persistent_quota';
    IF NOT EXISTS(SELECT 1 FROM public.auth_rate_limits WHERE identifier=qkey AND failed_attempts=4 AND locked_until IS NULL) THEN RAISE EXCEPTION 'failed attempts not retained'; END IF;
    r:=r||jsonb_build_object(stage,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    stage:='threshold';
    FOR i IN 1..6 LOOP
      out_result:=public.claim_guest_complaint(ref,repeat('b',64));
      IF out_result->>'success' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'invalid claim accepted'; END IF;
    END LOOP;
    EXECUTE 'RESET ROLE';
    IF NOT EXISTS(SELECT 1 FROM public.auth_rate_limits WHERE identifier=qkey AND failed_attempts=10 AND locked_until>clock_timestamp()) THEN RAISE EXCEPTION 'threshold did not lock'; END IF;
    r:=r||jsonb_build_object(stage,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    stage:='locked_correct_digest';
    out_result:=public.claim_guest_complaint(ref,good);
    IF out_result->>'success' IS DISTINCT FROM 'false' OR out_result->>'error' NOT LIKE 'Too many failed claim attempts.%' THEN RAISE EXCEPTION 'locked account accepted'; END IF;
    r:=r||jsonb_build_object(stage,true);
    EXECUTE 'RESET ROLE';
    stage:='separate_citizen_quota';
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u2,'role','authenticated','aal','aal1')::text,true);
    PERFORM set_config('request.jwt.claim.sub',u2::text,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    out_result:=public.claim_guest_complaint(ref,repeat('b',64));
    EXECUTE 'RESET ROLE';
    IF out_result->>'success' IS DISTINCT FROM 'false' OR NOT EXISTS(SELECT 1 FROM public.auth_rate_limits WHERE identifier=qkey2 AND failed_attempts=1 AND locked_until IS NULL) THEN RAISE EXCEPTION 'separate quota failed'; END IF;
    r:=r||jsonb_build_object(stage,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','aal','aal1')::text,true);
    PERFORM set_config('request.jwt.claim.sub',u::text,true);
    stage:='expired_lock';
    UPDATE public.auth_rate_limits SET locked_until=clock_timestamp()-interval '1 second' WHERE identifier=qkey;
    EXECUTE 'SET LOCAL ROLE authenticated';
    out_result:=public.claim_guest_complaint(ref,repeat('b',64));
    EXECUTE 'RESET ROLE';
    IF out_result->>'success' IS DISTINCT FROM 'false' OR NOT EXISTS(SELECT 1 FROM public.auth_rate_limits WHERE identifier=qkey AND failed_attempts=1 AND locked_until IS NULL) THEN RAISE EXCEPTION 'expired lock not reset'; END IF;
    r:=r||jsonb_build_object(stage,true);
    stage:='expired_window';
    UPDATE public.auth_rate_limits SET first_attempt_at=clock_timestamp()-interval '16 minutes',failed_attempts=5 WHERE identifier=qkey;
    EXECUTE 'SET LOCAL ROLE authenticated';
    out_result:=public.claim_guest_complaint(ref,repeat('b',64));
    EXECUTE 'RESET ROLE';
    IF out_result->>'success' IS DISTINCT FROM 'false' OR NOT EXISTS(SELECT 1 FROM public.auth_rate_limits WHERE identifier=qkey AND failed_attempts=1 AND locked_until IS NULL) THEN RAISE EXCEPTION 'expired window not reset'; END IF;
    r:=r||jsonb_build_object(stage,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    stage:='valid_claim';
    out_result:=public.claim_guest_complaint(ref,good);
    IF out_result->>'success' IS DISTINCT FROM 'true' OR out_result->>'complaint_id' IS DISTINCT FROM c::text THEN RAISE EXCEPTION 'Valid claim failed'; END IF;
    r:=r||jsonb_build_object(stage,true);
    stage:='replay_rejected';
    EXECUTE 'RESET ROLE';
    stage:='successful_claim_clears_quota';
    IF EXISTS(SELECT 1 FROM public.auth_rate_limits WHERE identifier=qkey) THEN RAISE EXCEPTION 'successful claim did not clear quota'; END IF;
    r:=r||jsonb_build_object(stage,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    stage:='replay_rejected';
    out_result:=public.claim_guest_complaint(ref,good);
    IF out_result->>'success' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'claim replay succeeded'; END IF;
    r:=r||jsonb_build_object(stage,true);
    EXECUTE 'RESET ROLE';
    stage:='valid_claim_consumes_credential';
    IF NOT EXISTS(SELECT 1 FROM public.complaints WHERE id=c AND citizen_id=u AND claim_code_hash IS NULL AND claimed_at IS NOT NULL) THEN RAISE EXCEPTION 'Claim ownership or credential invalid'; END IF;
    r:=r||jsonb_build_object(stage,true);
    RAISE EXCEPTION USING ERRCODE='ZQ001',MESSAGE='rollback synthetic fixtures';
  EXCEPTION WHEN SQLSTATE 'ZQ001' THEN NULL;
  WHEN OTHERS THEN r:=r||jsonb_build_object('failed_stage',stage,'sqlstate',SQLSTATE,'error',SQLERRM);
  END;
  IF EXISTS(SELECT 1 FROM auth.users WHERE id IN(u,u2)) OR EXISTS(SELECT 1 FROM public.complaints WHERE id=c) OR EXISTS(SELECT 1 FROM public.auth_rate_limits WHERE identifier IN(qkey,qkey2)) THEN RAISE EXCEPTION 'Fixture rollback failed'; END IF;
  r:=r||jsonb_build_object('fixture_rollback',true);
  IF r ? 'failed_stage' OR (SELECT count(*) FROM jsonb_each(r) WHERE value='true'::jsonb) <> 16 THEN
    RAISE EXCEPTION 'V30.4 guest claim QA failed: %',r;
  END IF;
  PERFORM set_config('qa.v304.results',r::text,false);
END $qa$;
SELECT current_setting('qa.v304.results',true)::jsonb AS results;
