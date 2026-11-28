-- Staging-only, synthetic fixture, subtransaction rollback even on failure.
DO $qa$
DECLARE
  u uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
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
    IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=u AND role='citizen') THEN
      RAISE EXCEPTION 'Synthetic citizen profile not created';
    END IF;
    INSERT INTO public.complaints(id,reference_number,description,incident_district,incident_locality,incident_public_location,status,claim_code_hash)
    VALUES(c,ref,'QA fictional road damage','QA','QA','QA','under_review',good);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','aal','aal1')::text,true);
    PERFORM set_config('request.jwt.claim.sub',u::text,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    FOR test_name,probe IN SELECT * FROM (VALUES ('null_digest',NULL::text),('empty_digest',''),('malformed_digest','bad'),('incorrect_digest',repeat('b',64))) AS checks(name,digest) LOOP
      stage:=test_name;
      BEGIN
        PERFORM public.claim_guest_complaint(ref,probe);
        RAISE EXCEPTION USING ERRCODE='ZQ002',MESSAGE='invalid claim unexpectedly succeeded';
      EXCEPTION WHEN SQLSTATE 'P0001' THEN
        IF SQLERRM IS DISTINCT FROM 'Invalid reference number or claim code.' THEN RAISE;END IF;
      END;
      r:=r||jsonb_build_object(test_name,true);
    END LOOP;
    EXECUTE 'RESET ROLE';
    stage:='invalid_claim_preserves_ownership';
    IF NOT EXISTS(SELECT 1 FROM public.complaints WHERE id=c AND citizen_id IS NULL AND claim_code_hash=good) THEN RAISE EXCEPTION 'Invalid claim mutated complaint'; END IF;
    r:=r||jsonb_build_object(stage,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    stage:='valid_claim';
    out_result:=public.claim_guest_complaint(ref,good);
    IF out_result->>'success' IS DISTINCT FROM 'true' OR out_result->>'complaint_id' IS DISTINCT FROM c::text THEN RAISE EXCEPTION 'Valid claim failed'; END IF;
    r:=r||jsonb_build_object(stage,true);
    stage:='replay_rejected';
    BEGIN
      PERFORM public.claim_guest_complaint(ref,good);
      RAISE EXCEPTION USING ERRCODE='ZQ002',MESSAGE='claim replay succeeded';
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      IF SQLERRM IS DISTINCT FROM 'Invalid reference number or claim code.' THEN RAISE; END IF;
    END;
    r:=r||jsonb_build_object(stage,true);
    EXECUTE 'RESET ROLE';
    stage:='valid_claim_consumes_credential';
    IF NOT EXISTS(SELECT 1 FROM public.complaints WHERE id=c AND citizen_id=u AND claim_code_hash IS NULL AND claimed_at IS NOT NULL) THEN RAISE EXCEPTION 'Claim ownership or credential invalid'; END IF;
    r:=r||jsonb_build_object(stage,true);
    RAISE EXCEPTION USING ERRCODE='ZQ001',MESSAGE='rollback synthetic fixtures';
  EXCEPTION WHEN SQLSTATE 'ZQ001' THEN NULL;
  WHEN OTHERS THEN r:=r||jsonb_build_object('failed_stage',stage,'sqlstate',SQLSTATE,'error',SQLERRM);
  END;
  IF EXISTS(SELECT 1 FROM auth.users WHERE id=u) OR EXISTS(SELECT 1 FROM public.complaints WHERE id=c) THEN RAISE EXCEPTION 'Fixture rollback failed'; END IF;
  r:=r||jsonb_build_object('fixture_rollback',true);
  IF r ? 'failed_stage' OR (SELECT count(*) FROM jsonb_each(r) WHERE value='true'::jsonb) <> 9 THEN
    RAISE EXCEPTION 'V30.4 guest claim QA failed: %',r;
  END IF;
  PERFORM set_config('qa.v304.results',r::text,false);
END $qa$;
SELECT current_setting('qa.v304.results',true)::jsonb AS results;
