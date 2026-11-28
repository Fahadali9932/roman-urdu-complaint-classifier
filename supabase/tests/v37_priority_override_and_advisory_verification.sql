-- ==============================================================================
-- AWAAZ-E-AWAM — V37: Priority Override & Security Advisory PostgreSQL Integration Tests
-- File: supabase/tests/v37_priority_override_and_advisory_verification.sql
-- Description: Transaction-scoped (BEGIN/ROLLBACK) PostgreSQL assertions verifying
--              fail-closed parameter validation, SQLSTATE 42501 authorization,
--              empty search_path configuration, and RLS deny-by-default catalog checks.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. VERIFY search_path AND DEFINER CONFIGURATION IN pg_proc
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_proconfig text[];
    v_prosecdef boolean;
BEGIN
    SELECT proconfig, prosecdef INTO v_proconfig, v_prosecdef
    FROM pg_proc
    WHERE proname = 'staff_override_complaint_priority';

    IF v_proconfig IS NULL OR NOT ('search_path=""' = ANY(v_proconfig)) THEN
        RAISE EXCEPTION 'staff_override_complaint_priority must enforce empty search_path (""). Got: %', v_proconfig;
    END IF;

    IF NOT v_prosecdef THEN
        RAISE EXCEPTION 'staff_override_complaint_priority must be SECURITY DEFINER.';
    END IF;

    RAISE NOTICE 'CHECK 1 PASSED: staff_override_complaint_priority proconfig is securely set to empty search_path.';
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. VERIFY CATALOG FUNCTION PRIVILEGES (ANON EXECUTE REVOKED)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_anon_exec boolean;
    v_auth_exec boolean;
BEGIN
    SELECT has_function_privilege('anon', 'public.staff_override_complaint_priority(uuid, text, text)', 'EXECUTE'),
           has_function_privilege('authenticated', 'public.staff_override_complaint_priority(uuid, text, text)', 'EXECUTE')
    INTO v_anon_exec, v_auth_exec;

    IF v_anon_exec THEN
        RAISE EXCEPTION 'staff_override_complaint_priority must NOT be executable by anon.';
    END IF;

    IF NOT v_auth_exec THEN
        RAISE EXCEPTION 'staff_override_complaint_priority must be executable by authenticated.';
    END IF;

    RAISE NOTICE 'CHECK 2 PASSED: Function execution permissions correctly isolated (anon=false, authenticated=true).';
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. VERIFY TABLE PRIVILEGES ON 6 INTERNAL RLS TABLES (ZERO ANON/AUTH PRIVILEGES)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_priv_count integer;
BEGIN
    SELECT count(*) INTO v_priv_count
    FROM information_schema.table_privileges
    WHERE table_schema IN ('public', 'app_private')
      AND table_name IN (
          'complaint_intake_rate_limits',
          'v24_staff_login_quota',
          'officer_onboarding_otps',
          'staff_batch_acceptance_requests',
          'v16_assignment_operations',
          'v23_work_location_verifications'
      )
      AND grantee IN ('anon', 'authenticated');

    IF v_priv_count > 0 THEN
        RAISE EXCEPTION 'Internal RLS tables must have 0 privileges granted to anon or authenticated. Found: %', v_priv_count;
    END IF;

    RAISE NOTICE 'CHECK 3 PASSED: All 6 internal RLS tables enforce 0 table privileges for anon and authenticated.';
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. VERIFY UNAUTHENTICATED CALL REJECTED WITH SQLSTATE 42501
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_errcode text;
BEGIN
    -- No auth.uid() or AAL set in session
    PERFORM public.staff_override_complaint_priority(
        '00000000-0000-0000-0000-000000000000'::uuid,
        'high',
        'Valid justification note'
    );
    RAISE EXCEPTION 'Unauthenticated call should have raised SQLSTATE 42501';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_errcode = RETURNED_SQLSTATE;
    IF v_errcode <> '42501' THEN
        RAISE EXCEPTION 'Expected SQLSTATE 42501 for unauthenticated caller. Got: %', v_errcode;
    END IF;
    RAISE NOTICE 'CHECK 4 PASSED: Unauthenticated caller rejected with SQLSTATE 42501.';
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. SETUP FIXTURE FOR AUTHENTICATED STAFF CALLS
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_admin_id uuid := '66666666-6666-4666-8666-666666666666'::uuid;
    v_head_id uuid := '77777777-7777-4777-8777-777777777777'::uuid;
    v_other_head_id uuid := '88888888-8888-4888-8888-888888888888'::uuid;
    v_complaint_id uuid := '99999999-9999-4999-8999-999999999999'::uuid;
BEGIN
    -- Insert test auth users
    INSERT INTO auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data)
    VALUES
        (v_admin_id, 'admin-test@example.invalid', 'authenticated', 'authenticated', '{"qa":true}'::jsonb, '{"full_name":"Admin QA"}'::jsonb),
        (v_head_id, 'kmc-test-head@example.invalid', 'authenticated', 'authenticated', '{"qa":true}'::jsonb, '{"full_name":"KMC Test Head"}'::jsonb),
        (v_other_head_id, 'kwsc-test-head@example.invalid', 'authenticated', 'authenticated', '{"qa":true}'::jsonb, '{"full_name":"KWSC Test Head"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;

    -- Update or insert profiles
    INSERT INTO public.profiles (id, full_name, email, role)
    VALUES
        (v_admin_id, 'Admin QA', 'admin-test@example.invalid', 'main_admin'),
        (v_head_id, 'KMC Test Head', 'kmc-test-head@example.invalid', 'department_staff'),
        (v_other_head_id, 'KWSC Test Head', 'kwsc-test-head@example.invalid', 'department_staff')
    ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role;

    -- Department memberships
    INSERT INTO public.department_memberships (id, user_id, department_id, status, staff_role, approved_by)
    VALUES
        ('77777777-0000-0000-0000-000000000001'::uuid, v_head_id, 'kmc', 'active', 'head', v_admin_id),
        ('88888888-0000-0000-0000-000000000001'::uuid, v_other_head_id, 'kwsc', 'active', 'head', v_admin_id)
    ON CONFLICT (user_id, department_id) DO UPDATE SET status = 'active';

    -- Insert a test complaint assigned to KMC
    INSERT INTO public.complaints (
        id,
        reference_number,
        assigned_department_id,
        status,
        description,
        manual_priority,
        incident_district,
        incident_locality,
        incident_public_location
    ) VALUES (
        v_complaint_id,
        'KHI-2026-V37-001',
        'kmc',
        'assigned',
        'Sadak par khadda aur paani',
        'normal',
        'Karachi Central',
        'Gulberg',
        'Gulberg Block 3'
    ) ON CONFLICT (id) DO NOTHING;

    RAISE NOTICE 'Test fixtures initialized successfully.';
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. VERIFY FAIL-CLOSED PARAMETER CHECKS WITH AAL2 CONTEXT
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_head_id uuid := '77777777-7777-4777-8777-777777777777'::uuid;
    v_other_head_id uuid := '88888888-8888-4888-8888-888888888888'::uuid;
    v_complaint_id uuid := '99999999-9999-4999-8999-999999999999'::uuid;
    v_errcode text;
    v_res jsonb;
BEGIN
    -- Simulate authenticated KMC Head session with AAL2 in GUC
    PERFORM set_config('request.jwt.claim.sub', v_head_id::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claims', '{"sub":"' || v_head_id::text || '","aal":"aal2","role":"authenticated"}', true);

    -- Test 6a: NULL priority rejected with SQLSTATE 22004
    BEGIN
        PERFORM public.staff_override_complaint_priority(v_complaint_id, NULL, 'Valid justification');
        RAISE EXCEPTION 'NULL priority should have raised exception';
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_errcode = RETURNED_SQLSTATE;
        IF v_errcode <> '22004' THEN
            RAISE EXCEPTION 'Expected SQLSTATE 22004 for NULL priority. Got: %', v_errcode;
        END IF;
    END;

    -- Test 6b: Invalid priority domain rejected with SQLSTATE 22023
    BEGIN
        PERFORM public.staff_override_complaint_priority(v_complaint_id, 'invalid_level', 'Valid justification');
        RAISE EXCEPTION 'Invalid priority domain should have raised exception';
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_errcode = RETURNED_SQLSTATE;
        IF v_errcode <> '22023' THEN
            RAISE EXCEPTION 'Expected SQLSTATE 22023 for invalid priority domain. Got: %', v_errcode;
        END IF;
    END;

    -- Test 6c: NULL reason rejected with SQLSTATE 22004
    BEGIN
        PERFORM public.staff_override_complaint_priority(v_complaint_id, 'high', NULL);
        RAISE EXCEPTION 'NULL reason should have raised exception';
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_errcode = RETURNED_SQLSTATE;
        IF v_errcode <> '22004' THEN
            RAISE EXCEPTION 'Expected SQLSTATE 22004 for NULL reason. Got: %', v_errcode;
        END IF;
    END;

    -- Test 6d: Short reason (< 3 chars) rejected with SQLSTATE 22023
    BEGIN
        PERFORM public.staff_override_complaint_priority(v_complaint_id, 'high', 'ok');
        RAISE EXCEPTION 'Short reason should have raised exception';
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_errcode = RETURNED_SQLSTATE;
        IF v_errcode <> '22023' THEN
            RAISE EXCEPTION 'Expected SQLSTATE 22023 for short reason. Got: %', v_errcode;
        END IF;
    END;

    -- Test 6e: NULL complaint ID rejected with SQLSTATE 22004
    BEGIN
        PERFORM public.staff_override_complaint_priority(NULL, 'high', 'Valid justification');
        RAISE EXCEPTION 'NULL complaint_id should have raised exception';
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_errcode = RETURNED_SQLSTATE;
        IF v_errcode <> '22004' THEN
            RAISE EXCEPTION 'Expected SQLSTATE 22004 for NULL complaint_id. Got: %', v_errcode;
        END IF;
    END;

    -- Test 6f: Nonexistent complaint ID rejected with SQLSTATE P0002
    BEGIN
        PERFORM public.staff_override_complaint_priority('00000000-0000-0000-0000-000000000000'::uuid, 'high', 'Valid justification');
        RAISE EXCEPTION 'Nonexistent complaint should have raised exception';
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_errcode = RETURNED_SQLSTATE;
        IF v_errcode <> 'P0002' THEN
            RAISE EXCEPTION 'Expected SQLSTATE P0002 for nonexistent complaint. Got: %', v_errcode;
        END IF;
    END;

    -- Test 6g: Cross-department head rejected with SQLSTATE 42501
    PERFORM set_config('request.jwt.claim.sub', v_other_head_id::text, true);
    PERFORM set_config('request.jwt.claims', '{"sub":"' || v_other_head_id::text || '","aal":"aal2","role":"authenticated"}', true);
    BEGIN
        PERFORM public.staff_override_complaint_priority(v_complaint_id, 'critical', 'KWSC head tampering with KMC');
        RAISE EXCEPTION 'Cross-department head should have raised exception';
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_errcode = RETURNED_SQLSTATE;
        IF v_errcode <> '42501' THEN
            RAISE EXCEPTION 'Expected SQLSTATE 42501 for cross-department caller. Got: %', v_errcode;
        END IF;
    END;

    -- Test 6h: Valid authorized priority override succeeds
    PERFORM set_config('request.jwt.claim.sub', v_head_id::text, true);
    PERFORM set_config('request.jwt.claims', '{"sub":"' || v_head_id::text || '","aal":"aal2","role":"authenticated"}', true);
    v_res := public.staff_override_complaint_priority(v_complaint_id, 'critical', 'Critical flood hazard emergency');

    IF (v_res->>'success')::boolean IS NOT TRUE OR (v_res->>'manual_priority') <> 'critical' THEN
        RAISE EXCEPTION 'Expected successful priority override. Got: %', v_res;
    END IF;

    RAISE NOTICE 'CHECK 6 PASSED: All 8 parameter, authorization, cross-department and valid update cases verified.';
END;
$$;

ROLLBACK;
