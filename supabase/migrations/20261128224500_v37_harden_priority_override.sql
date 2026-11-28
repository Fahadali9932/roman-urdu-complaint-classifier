-- V37: Harden staff_override_complaint_priority security definer
-- 1. Sets empty search_path to eliminate search_path vulnerabilities
-- 2. Enforces explicit fail-closed NULL checks on priority, reason, and complaint_id
-- 3. Explicitly configures SQLSTATE 42501 for authorization failures (auth required, AAL2 required, wrong department)
-- 4. Explicitly configures SQLSTATE 22004/22023 for parameter null/invalid violations

CREATE OR REPLACE FUNCTION public.staff_override_complaint_priority(
    p_complaint_id uuid,
    p_new_priority text,
    p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_caller_id uuid := auth.uid();
    v_complaint public.complaints%ROWTYPE;
    v_is_staff_active boolean;
    v_is_admin boolean;
    v_staff_name text;
    v_clean_priority text;
    v_clean_reason text;
    v_old_priority text;
BEGIN
    -- 1. Explicit authentication and AAL2 enforcement with SQLSTATE 42501
    IF v_caller_id IS NULL OR (auth.jwt()->>'aal') IS DISTINCT FROM 'aal2' THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    -- 2. Explicit complaint_id validation
    IF p_complaint_id IS NULL THEN
        RAISE EXCEPTION 'Complaint ID is required.' USING ERRCODE = '22004';
    END IF;

    -- 3. Explicit priority NULL check and domain validation
    IF p_new_priority IS NULL THEN
        RAISE EXCEPTION 'Priority level cannot be null. Must be critical, high, normal, or low.' USING ERRCODE = '22004';
    END IF;
    v_clean_priority := pg_catalog.lower(pg_catalog.btrim(p_new_priority));
    IF v_clean_priority IS NULL OR v_clean_priority NOT IN ('critical', 'high', 'normal', 'low') THEN
        RAISE EXCEPTION 'Invalid priority level: %. Must be critical, high, normal, or low.', p_new_priority USING ERRCODE = '22023';
    END IF;

    -- 4. Explicit reason NULL check and length validation
    IF p_reason IS NULL THEN
        RAISE EXCEPTION 'A mandatory justification note (at least 3 characters) is required to adjust priority.' USING ERRCODE = '22004';
    END IF;
    v_clean_reason := pg_catalog.btrim(p_reason);
    IF v_clean_reason IS NULL OR pg_catalog.length(v_clean_reason) < 3 THEN
        RAISE EXCEPTION 'A mandatory justification note (at least 3 characters) is required to adjust priority.' USING ERRCODE = '22023';
    END IF;

    -- 5. Lock complaint row
    SELECT * INTO v_complaint
    FROM public.complaints
    WHERE id = p_complaint_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Complaint not found: %', p_complaint_id USING ERRCODE = 'P0002';
    END IF;

    v_is_admin := public.is_main_admin(v_caller_id);

    -- 6. Authorization check: Caller must be active staff for assigned department OR main admin
    IF NOT v_is_admin THEN
        SELECT EXISTS (
            SELECT 1 FROM public.department_memberships m
            WHERE m.user_id = v_caller_id
              AND m.department_id = v_complaint.assigned_department_id
              AND m.status = 'active'
              AND public.v16_staff_operational_access(v_caller_id, m.department_id, 'head')
        ) INTO v_is_staff_active;

        IF NOT v_is_staff_active THEN
            RAISE EXCEPTION 'Unauthorized: You do not have active staff credentials for department %.', v_complaint.assigned_department_id USING ERRCODE = '42501';
        END IF;
    END IF;

    -- 7. Fetch caller name
    SELECT full_name INTO v_staff_name
    FROM public.profiles
    WHERE id = v_caller_id;

    IF v_staff_name IS NULL OR pg_catalog.length(pg_catalog.btrim(v_staff_name)) = 0 THEN
        v_staff_name := 'Authorized Staff Officer';
    END IF;

    v_old_priority := coalesce(v_complaint.manual_priority, 'system_default');

    -- 8. Update complaints table
    UPDATE public.complaints
    SET manual_priority = v_clean_priority,
        manual_priority_reason = v_clean_reason,
        manual_priority_by = v_staff_name,
        manual_priority_at = pg_catalog.now(),
        updated_at = pg_catalog.now()
    WHERE id = p_complaint_id;

    -- 9. Record immutable audit event in timeline
    INSERT INTO public.complaint_timeline_events (
        complaint_id,
        status,
        title,
        title_urdu,
        description,
        description_urdu,
        actor_role,
        actor_id
    ) VALUES (
        p_complaint_id,
        v_complaint.status,
        'Priority Adjusted to ' || pg_catalog.upper(v_clean_priority),
        'ترجیح کو تبدیل کر کے ' || pg_catalog.upper(v_clean_priority) || ' کیا گیا',
        'Priority overridden by ' || v_staff_name || ' (previous: ' || pg_catalog.upper(v_old_priority) || '). Justification: ' || v_clean_reason,
        'محکمانہ افسر (' || v_staff_name || ') کی جانب سے ترجیح تبدیل کی گئی۔ وجہ: ' || v_clean_reason,
        'department_staff',
        v_caller_id
    );

    RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'complaint_id', p_complaint_id,
        'reference_number', v_complaint.reference_number,
        'manual_priority', v_clean_priority,
        'manual_priority_reason', v_clean_reason,
        'manual_priority_by', v_staff_name,
        'manual_priority_at', pg_catalog.now()
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.staff_override_complaint_priority(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.staff_override_complaint_priority(uuid, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.staff_override_complaint_priority(uuid, text, text) TO authenticated;
