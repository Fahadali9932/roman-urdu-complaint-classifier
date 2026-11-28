-- V30.4: fail closed for unassigned/manual-review complaints on every work-order entry point.
CREATE OR REPLACE FUNCTION public.v1318_assign_work(p_department text, p_anchor uuid, p_reports uuid[], p_case_label text, p_officer uuid, p_due timestamp with time zone, p_instructions text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid;
  v_existing public.department_work_orders%ROWTYPE;
  v_now timestamptz := now();
BEGIN
  IF NOT public.v1318_is_department_head(p_department) THEN
    RAISE EXCEPTION 'Assignment restricted to department head' USING ERRCODE = '42501';
  END IF;
  IF p_anchor IS NULL OR p_reports IS NULL OR array_length(p_reports, 1) IS NULL
    OR array_length(p_reports, 1) > 100 OR (p_anchor = ANY(p_reports)) IS NOT TRUE
    OR length(trim(coalesce(p_case_label, ''))) NOT BETWEEN 1 AND 80
    OR length(trim(coalesce(p_instructions, ''))) NOT BETWEEN 8 AND 1200
    OR p_due IS NULL OR p_due <= v_now OR p_due > v_now + interval '90 days' THEN
    RAISE EXCEPTION 'Invalid assignment details';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.department_memberships m
    WHERE m.user_id = p_officer
      AND m.department_id = p_department
      AND m.status = 'active'
      AND m.staff_role = 'officer'
  ) THEN
    RAISE EXCEPTION 'Officer is not active for this department' USING ERRCODE = '42501';
  END IF;
  -- Lock reports in stable order before checking their current routing.
  PERFORM c.id FROM public.complaints c WHERE c.id=ANY(p_reports) ORDER BY c.id FOR UPDATE;
  IF EXISTS (
    SELECT 1 FROM unnest(p_reports) AS rid(id)
    LEFT JOIN public.complaints c ON c.id = rid.id
    WHERE c.id IS NULL OR c.status IN ('under_review','resolved','rejected') OR (
      c.assigned_department_id = p_department
      OR p_department = ANY(coalesce(c.assigned_department_ids, ARRAY[]::text[]))
    ) IS NOT TRUE
  ) THEN
    RAISE EXCEPTION 'One or more reports are outside this department' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing
  FROM public.department_work_orders
  WHERE department_id = p_department AND anchor_complaint_id = p_anchor
  FOR UPDATE;

  IF FOUND THEN
    RAISE EXCEPTION 'Work order % already exists for this anchor report. Use append-only attachment instead of resetting links.', v_existing.id
      USING ERRCODE = '23505';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.department_work_order_reports r
    WHERE r.department_id = p_department
      AND r.complaint_id = ANY(p_reports)
  ) THEN
    RAISE EXCEPTION 'One or more complaints are already linked to an active work order in this department.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.department_work_orders(
    department_id, anchor_complaint_id, case_label, officer_id, assigned_by,
    instructions, assigned_at, original_due_at, due_at
  )
  VALUES (
    p_department, p_anchor, trim(p_case_label), p_officer, auth.uid(),
    trim(p_instructions), v_now, p_due, p_due
  )
  RETURNING id INTO v_id;

  INSERT INTO public.department_work_order_reports(order_id, complaint_id, department_id, attached_by, link_reason)
  SELECT v_id, x, p_department, auth.uid(), 'initial_assignment'
  FROM (SELECT DISTINCT unnest(p_reports) AS x) q;

  INSERT INTO public.department_work_events(order_id, actor_id, event_type, detail)
  VALUES (v_id, auth.uid(), 'assigned', 'Assigned new work order');

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.v16_attach_report_to_work_order(p_department text, p_order_id uuid, p_complaint_id uuid, p_idempotency_key text, p_reason text DEFAULT 'Confirmed same physical incident by department head'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_fingerprint text;
  v_op public.v16_assignment_operations%ROWTYPE;
  v_order public.department_work_orders%ROWTYPE;
  v_complaint public.complaints%ROWTYPE;
  v_result jsonb;
BEGIN
  IF NOT public.v1318_is_department_head(p_department) THEN
    RAISE EXCEPTION 'Department-head authorization required' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) < 8 OR length(p_idempotency_key) > 128 THEN
    RAISE EXCEPTION 'Valid idempotency key required' USING ERRCODE = '22023';
  END IF;

  v_fingerprint := pg_catalog.md5(p_department || ':' || p_order_id::text || ':' || p_complaint_id::text);
  INSERT INTO public.v16_assignment_operations(actor_id, department_id, operation_type, idempotency_key, fingerprint)
  VALUES (v_actor, p_department, 'attach_report', p_idempotency_key, v_fingerprint)
  ON CONFLICT (actor_id, department_id, operation_type, idempotency_key) DO NOTHING;

  SELECT * INTO v_op
  FROM public.v16_assignment_operations
  WHERE actor_id = v_actor AND department_id = p_department
    AND operation_type = 'attach_report' AND idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF v_op.fingerprint IS DISTINCT FROM v_fingerprint THEN
    RAISE EXCEPTION 'Idempotency key belongs to another attachment.' USING ERRCODE = '22023';
  END IF;
  IF v_op.result_json IS NOT NULL THEN
    RETURN v_op.result_json || pg_catalog.jsonb_build_object('idempotentReplay', true);
  END IF;

  SELECT * INTO v_order FROM public.department_work_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.department_id <> p_department THEN
    RAISE EXCEPTION 'Target work order not found in this department.' USING ERRCODE = '42501';
  END IF;

  IF v_order.status IN ('verified', 'pending_review') THEN
    RAISE EXCEPTION 'Cannot attach reports to completed or proof-pending work orders; verify proof or assign separately.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.department_memberships m
    WHERE m.user_id = v_order.officer_id AND m.department_id = p_department
      AND m.status = 'active' AND m.staff_role = 'officer'
  ) THEN
    RAISE EXCEPTION 'Assigned officer on target order is no longer active; reassign before linking.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_complaint FROM public.complaints WHERE id = p_complaint_id FOR UPDATE;
  IF NOT FOUND OR v_complaint.status='under_review' OR (
    v_complaint.assigned_department_id = p_department
    OR p_department = ANY(coalesce(v_complaint.assigned_department_ids, ARRAY[]::text[]))
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'Complaint does not belong to this department.' USING ERRCODE = '42501';
  END IF;
  IF v_complaint.status IN ('resolved', 'rejected') THEN
    RAISE EXCEPTION 'Closed or rejected complaints cannot be attached.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.department_work_order_reports r
    WHERE r.department_id = p_department AND r.complaint_id = p_complaint_id
  ) THEN
    RAISE EXCEPTION 'ALREADY_LINKED: This complaint is already attached to a work order in %.', p_department USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.department_work_order_reports(order_id, complaint_id, department_id, attached_by, link_reason)
  VALUES (
    p_order_id,
    p_complaint_id,
    p_department,
    v_actor,
    left(coalesce(nullif(trim(p_reason), ''), 'Confirmed same physical incident by department head'), 300)
  );

  PERFORM public.v16_sync_complaint_to_work_order(
    p_department,
    p_complaint_id,
    'Linked to Active Work Order',
    'جاری فیلڈ ورک آرڈر سے منسلک کر دیا گیا',
    'Your complaint has been linked to an active field repair team on site.',
    'آپ کی شکایت کو موقع پر موجود جاری فیلڈ مرمت ٹیم کے ساتھ منسلک کر دیا گیا ہے۔'
  );

  INSERT INTO public.department_work_events(order_id, actor_id, event_type, detail)
  VALUES (
    p_order_id,
    v_actor,
    'report_attached',
    left('Attached complaint ' || p_complaint_id::text || ' by human supervisor decision', 200)
  );

  v_result := pg_catalog.jsonb_build_object(
    'success', true,
    'orderId', p_order_id,
    'complaintId', p_complaint_id,
    'mode', 'attached',
    'idempotentReplay', false
  );
  UPDATE public.v16_assignment_operations SET result_json = v_result WHERE id = v_op.id;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.v16_create_work_order_with_advisory(p_department text, p_complaint_id uuid, p_officer uuid, p_due timestamp with time zone, p_instructions text, p_case_label text, p_idempotency_key text, p_expected_candidate_order_ids uuid[] DEFAULT ARRAY[]::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_fingerprint text;
  v_op public.v16_assignment_operations%ROWTYPE;
  v_complaint public.complaints%ROWTYPE;
  v_stale_candidate uuid;
  v_order_id uuid;
  v_result jsonb;
  v_now timestamptz := now();
BEGIN
  IF NOT public.v1318_is_department_head(p_department) THEN
    RAISE EXCEPTION 'Department-head authorization required' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) < 8 OR length(p_idempotency_key) > 128 THEN
    RAISE EXCEPTION 'Valid idempotency key required' USING ERRCODE = '22023';
  END IF;
  IF p_complaint_id IS NULL OR length(trim(coalesce(p_case_label, ''))) NOT BETWEEN 1 AND 80
    OR length(trim(coalesce(p_instructions, ''))) NOT BETWEEN 8 AND 1200
    OR p_due IS NULL OR p_due <= v_now OR p_due > v_now + interval '90 days' THEN
    RAISE EXCEPTION 'Invalid work order parameters' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.department_memberships m
    WHERE m.user_id = p_officer AND m.department_id = p_department
      AND m.status = 'active' AND m.staff_role = 'officer'
  ) THEN
    RAISE EXCEPTION 'Target officer is suspended, revoked, or inactive in this department' USING ERRCODE = '42501';
  END IF;

  v_fingerprint := pg_catalog.md5(p_department || ':' || p_complaint_id::text || ':' || p_officer::text || ':' || p_due::text);
  INSERT INTO public.v16_assignment_operations(actor_id, department_id, operation_type, idempotency_key, fingerprint)
  VALUES (v_actor, p_department, 'create_order', p_idempotency_key, v_fingerprint)
  ON CONFLICT (actor_id, department_id, operation_type, idempotency_key) DO NOTHING;

  SELECT * INTO v_op
  FROM public.v16_assignment_operations
  WHERE actor_id = v_actor AND department_id = p_department
    AND operation_type = 'create_order' AND idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF v_op.fingerprint IS DISTINCT FROM v_fingerprint THEN
    RAISE EXCEPTION 'Idempotency key belongs to another assignment request.' USING ERRCODE = '22023';
  END IF;
  IF v_op.result_json IS NOT NULL THEN
    RETURN v_op.result_json || pg_catalog.jsonb_build_object('idempotentReplay', true);
  END IF;

  SELECT * INTO v_complaint FROM public.complaints WHERE id = p_complaint_id FOR UPDATE;
  IF NOT FOUND OR v_complaint.status='under_review' OR (
    v_complaint.assigned_department_id = p_department
    OR p_department = ANY(coalesce(v_complaint.assigned_department_ids, ARRAY[]::text[]))
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'Complaint does not belong to this department.' USING ERRCODE = '42501';
  END IF;
  IF v_complaint.status IN ('resolved', 'rejected') THEN
    RAISE EXCEPTION 'Resolved or rejected complaints cannot be newly assigned.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.department_work_order_reports r
    WHERE r.department_id = p_department AND r.complaint_id = p_complaint_id
  ) THEN
    RAISE EXCEPTION 'ALREADY_LINKED: This complaint is already assigned to a work order in %.', p_department USING ERRCODE = '23505';
  END IF;

  -- Serialize concurrent candidate creation within same department to prevent stale candidate race
  PERFORM pg_advisory_xact_lock(hashtext('v16_assign_' || p_department));

  SELECT f.order_id INTO v_stale_candidate
  FROM public.v16_find_candidate_orders(p_department, p_complaint_id, 30, false) f
  WHERE NOT (f.order_id = ANY(coalesce(p_expected_candidate_order_ids, ARRAY[]::uuid[])))
  LIMIT 1;

  IF v_stale_candidate IS NOT NULL THEN
    -- Use P0001 (fail-fast user exception) rather than 40001 so PostgREST returns immediately instead of retrying.
    RAISE EXCEPTION 'STALE_CANDIDATES: A new matching nearby work order (%) was created concurrently. Refresh candidates before proceeding.', v_stale_candidate
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.department_work_orders(
    department_id, anchor_complaint_id, case_label, officer_id, assigned_by,
    instructions, assigned_at, original_due_at, due_at
  )
  VALUES (
    p_department, p_complaint_id, trim(p_case_label), p_officer, v_actor,
    trim(p_instructions), v_now, p_due, p_due
  )
  RETURNING id INTO v_order_id;

  INSERT INTO public.department_work_order_reports(order_id, complaint_id, department_id, attached_by, link_reason)
  VALUES (v_order_id, p_complaint_id, p_department, v_actor, 'new_independent_assignment');

  PERFORM public.v16_sync_complaint_to_work_order(
    p_department,
    p_complaint_id,
    'Field Crew Dispatched',
    'فیلڈ عملہ تعینات کر دیا گیا',
    'Assigned to a field officer with an active repair deadline.',
    'شکایت کی جانچ اور مرمت کے لیے فیلڈ افسر مقرر کر دیا گیا ہے۔'
  );

  INSERT INTO public.department_work_events(order_id, actor_id, event_type, detail)
  VALUES (v_order_id, v_actor, 'assigned', 'Created new work order via V16 supervisor assignment');

  v_result := pg_catalog.jsonb_build_object(
    'success', true,
    'orderId', v_order_id,
    'complaintId', p_complaint_id,
    'mode', 'created',
    'idempotentReplay', false
  );
  UPDATE public.v16_assignment_operations SET result_json = v_result WHERE id = v_op.id;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.v16_find_candidate_orders(p_department text, p_complaint_id uuid, p_radius_m numeric DEFAULT 30, p_include_uncertain boolean DEFAULT false)
 RETURNS TABLE(order_id uuid, anchor_complaint_id uuid, anchor_reference text, case_label text, public_location text, officer_id uuid, officer_name text, status text, due_at timestamp with time zone, distance_m numeric, linked_count bigint, issue_types text[], match_confidence text, can_direct_attach boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_pin public.complaint_geo_points%ROWTYPE;
  v_source_types text[];
  v_raw_count integer := 0;
  v_unknown constant text[] := ARRAY['general','unknown','other','uncategorized','unclassified','unspecified'];
BEGIN
  IF NOT public.v1318_is_department_head(p_department) THEN
    RAISE EXCEPTION 'Department-head access required' USING ERRCODE = '42501';
  END IF;

  IF p_radius_m IS NULL OR p_radius_m <= 0 OR p_radius_m > 500 THEN
    p_radius_m := 30;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.complaints c
    WHERE c.id = p_complaint_id
      AND c.status NOT IN ('under_review','resolved','rejected')
      AND (c.assigned_department_id = p_department
        OR p_department = ANY(coalesce(c.assigned_department_ids, ARRAY[]::text[])))
  ) THEN
    RAISE EXCEPTION 'Complaint does not belong to this department' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_pin FROM public.complaint_geo_points g WHERE g.complaint_id = p_complaint_id;
  IF v_pin.complaint_id IS NULL THEN
    RETURN;
  END IF;

  SELECT
    count(*)::integer,
    coalesce(array_agg(DISTINCT lower(trim(ci.issue_type)) ORDER BY lower(trim(ci.issue_type)))
      FILTER (WHERE trim(coalesce(ci.issue_type, '')) <> '' AND NOT (lower(trim(ci.issue_type)) = ANY(v_unknown))), ARRAY[]::text[])
  INTO v_raw_count, v_source_types
  FROM public.complaint_issues ci
  WHERE ci.complaint_id = p_complaint_id AND ci.department_id = p_department;

  -- Reject mixed unknown + known set automatically; allow uncertain discovery only if requested when subtype is unknown
  IF cardinality(v_source_types) = 0 THEN
    IF NOT p_include_uncertain THEN
      RETURN;
    END IF;
  ELSIF v_raw_count > cardinality(v_source_types) THEN
    -- Contains an explicit unknown mixed with known; avoid partial unsafe auto-matching
    RETURN;
  END IF;

  RETURN QUERY
  WITH active_orders AS (
    SELECT
      o.id,
      o.anchor_complaint_id,
      c_anchor.reference_number AS anchor_reference,
      o.case_label,
      coalesce(nullif(trim(c_anchor.incident_public_location), ''), nullif(trim(c_anchor.incident_locality), ''), 'Confirmed location') AS public_location,
      o.officer_id,
      coalesce(p.full_name, 'Field officer')::text AS officer_name,
      o.status,
      o.due_at,
      round((6371000 * 2 * asin(least(1, sqrt(
        power(sin(radians((v_pin.latitude - g.latitude)::double precision) / 2), 2) +
        cos(radians(g.latitude::double precision)) * cos(radians(v_pin.latitude::double precision)) *
        power(sin(radians((v_pin.longitude - g.longitude)::double precision) / 2), 2)
      ))))::numeric, 2) AS distance_m,
      (SELECT count(*) FROM public.department_work_order_reports wr WHERE wr.order_id = o.id) AS linked_count,
      coalesce((
        SELECT array_agg(DISTINCT lower(trim(ci2.issue_type)) ORDER BY lower(trim(ci2.issue_type)))
        FROM public.complaint_issues ci2
        WHERE ci2.complaint_id = o.anchor_complaint_id
          AND ci2.department_id = p_department
          AND trim(coalesce(ci2.issue_type, '')) <> ''
          AND NOT (lower(trim(ci2.issue_type)) = ANY(v_unknown))
      ), ARRAY[]::text[]) AS target_types
    FROM public.department_work_orders o
    JOIN public.complaints c_anchor ON c_anchor.id = o.anchor_complaint_id
    JOIN public.complaint_geo_points g ON g.complaint_id = o.anchor_complaint_id
    LEFT JOIN public.profiles p ON p.id = o.officer_id
    WHERE o.department_id = p_department
      AND o.status IN ('assigned', 'in_progress', 'returned', 'pending_review')
      AND o.anchor_complaint_id <> p_complaint_id
      AND NOT EXISTS (
        SELECT 1 FROM public.department_work_order_reports ex
        WHERE ex.order_id = o.id AND ex.complaint_id = p_complaint_id
      )
  )
  SELECT
    ao.id,
    ao.anchor_complaint_id,
    ao.anchor_reference,
    ao.case_label,
    ao.public_location,
    ao.officer_id,
    ao.officer_name,
    ao.status,
    ao.due_at,
    ao.distance_m,
    ao.linked_count,
    ao.target_types,
    CASE
      WHEN cardinality(v_source_types) = 0 THEN 'uncertain_subtype_pin'::text
      ELSE 'exact_issue_and_pin'::text
    END AS match_confidence,
    (ao.status IN ('assigned', 'in_progress', 'returned')) AS can_direct_attach
  FROM active_orders ao
  WHERE ao.distance_m <= p_radius_m
    AND (
      (cardinality(v_source_types) > 0 AND ao.target_types = v_source_types)
      OR (cardinality(v_source_types) = 0 AND p_include_uncertain)
    )
  ORDER BY ao.distance_m ASC, ao.id ASC;
END;
$function$;
