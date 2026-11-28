CREATE OR REPLACE FUNCTION public.get_guest_complaint_status(p_tracking_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec record;
  v_dept_name text;
  v_display_status text;
  v_updates jsonb;
  v_public_issues jsonb := '[]'::jsonb;
  v_issue record;
BEGIN
  IF p_tracking_hash IS NULL OR trim(p_tracking_hash) !~* '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT c.id, c.status, c.created_at, c.updated_at, c.predicted_department_id,
         c.assigned_department_id, c.assigned_department_ids, c.is_multilabel
  INTO v_rec
  FROM public.complaints c
  WHERE c.guest_tracking_hash = lower(trim(p_tracking_hash))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT name INTO v_dept_name
  FROM public.departments
  WHERE id = coalesce(v_rec.assigned_department_id, v_rec.predicted_department_id);

  v_display_status := CASE
    WHEN v_rec.status = 'submitted' THEN 'Complaint received'
    WHEN v_rec.status = 'under_review' THEN 'Being reviewed'
    WHEN v_rec.status = 'assigned' THEN 'Sent to department'
    WHEN v_rec.status = 'in_progress' THEN 'Work started'
    WHEN v_rec.status = 'resolved' THEN 'Work completed'
    WHEN v_rec.status = 'closed' THEN 'Closed'
    ELSE 'Being processed'
  END;

  v_updates := jsonb_build_array(
    jsonb_build_object(
      'status', 'submitted',
      'at', v_rec.created_at,
      'message', 'We received your complaint.'
    )
  );

  IF v_rec.status IN ('assigned', 'in_progress', 'resolved', 'closed') THEN
    v_updates := v_updates || jsonb_build_object(
      'status', 'assigned',
      'at', v_rec.updated_at,
      'message', 'Sent to the responsible department.'
    );
  END IF;

  IF v_rec.status IN ('in_progress', 'resolved', 'closed') THEN
    v_updates := v_updates || jsonb_build_object(
      'status', 'in_progress',
      'at', v_rec.updated_at,
      'message', 'The department has started work.'
    );
  END IF;

  IF v_rec.status IN ('resolved', 'closed') THEN
    v_updates := v_updates || jsonb_build_object(
      'status', 'resolved',
      'at', v_rec.updated_at,
      'message', 'Work has been completed.'
    );
  END IF;

  -- Build safe public issues overview (no staff notes, no evidence spans with PII)
  FOR v_issue IN (
    SELECT ci.department_id, d.name AS dept_name, ci.status AS issue_status
    FROM public.complaint_issues ci
    JOIN public.departments d ON d.id = ci.department_id
    WHERE ci.complaint_id = v_rec.id
    ORDER BY ci.created_at ASC
  ) LOOP
    v_public_issues := v_public_issues || jsonb_build_object(
      'department_id', v_issue.department_id,
      'department_name', v_issue.dept_name,
      'status', v_issue.issue_status,
      'display_status', CASE
        WHEN v_issue.issue_status = 'assigned' THEN 'Sent to department'
        WHEN v_issue.issue_status = 'in_progress' THEN 'Work started'
        WHEN v_issue.issue_status = 'resolved' OR v_issue.issue_status = 'completed' THEN 'Work completed'
        WHEN v_issue.issue_status = 'under_review' THEN 'Being reviewed'
        ELSE 'Under review'
      END
    );
  END LOOP;

  RETURN jsonb_build_object(
    'found', true,
    'public_status', v_rec.status,
    'display_status', v_display_status,
    'public_category', coalesce(v_dept_name, 'Municipal Services'),
    'submitted_at', v_rec.created_at,
    'updated_at', v_rec.updated_at,
    'public_updates', v_updates,
    'is_multilabel', coalesce(v_rec.is_multilabel, false),
    'public_issues', v_public_issues
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_guest_complaint_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_guest_complaint_status(text) TO anon, authenticated, service_role;