-- Actual staging-only migration; reconcile with canonical local migration directory.
CREATE OR REPLACE FUNCTION public.submit_citizen_complaint(p_citizen_id uuid DEFAULT NULL::uuid, p_title text DEFAULT NULL::text, p_description text DEFAULT ''::text, p_sanitized_description text DEFAULT ''::text, p_generated_heading text DEFAULT NULL::text, p_factual_summary text DEFAULT NULL::text, p_redaction_flags jsonb DEFAULT '{}'::jsonb, p_redaction_needs_review boolean DEFAULT false, p_incident_district text DEFAULT ''::text, p_incident_locality text DEFAULT ''::text, p_incident_public_location text DEFAULT ''::text, p_citizen_name text DEFAULT ''::text, p_citizen_phone text DEFAULT ''::text, p_citizen_email text DEFAULT NULL::text, p_residential_address text DEFAULT ''::text, p_predicted_department_id text DEFAULT NULL::text, p_prediction_confidence numeric DEFAULT 0, p_needs_review boolean DEFAULT true, p_is_demonstration boolean DEFAULT false, p_claim_code_hash text DEFAULT NULL::text, p_guest_tracking_hash text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_complaint_id uuid;
    v_reference text;
    v_words integer;
    v_assigned_department text;
    v_assigned_department_ids text[] := '{}';
    v_status text;
    v_clean_sanitized text;
    v_final_heading text;
    v_final_summary text;
    v_routing jsonb;
    v_is_multilabel boolean := false;
    v_has_hazard boolean := false;
    v_issues jsonb;
    v_issue_item jsonb;
    v_issue_dept text;
    v_dept_elem text;
    v_detected_deps text[] := '{}';
    v_issue_deps text[] := '{}';
    v_valid_issues jsonb := '[]'::jsonb;
    v_routing_invalid boolean := false;
    v_raw_dept jsonb;
    v_raw_confidence numeric;
BEGIN
    -- 1. Validate guest digests if unauthenticated
    IF p_citizen_id IS NULL THEN
        IF coalesce(trim(p_claim_code_hash), '') !~ '^[0-9a-f]{64}$' THEN
            RAISE EXCEPTION 'A valid claim-code digest is required for a guest complaint.';
        END IF;
        IF p_guest_tracking_hash IS NOT NULL AND coalesce(trim(p_guest_tracking_hash), '') !~ '^[0-9a-f]{64}$' THEN
            RAISE EXCEPTION 'A valid guest tracking digest is required for a guest complaint.';
        END IF;
    END IF;

    -- 2. Validate raw description presence and length limit
    IF coalesce(length(trim(p_description)), 0) = 0 THEN
        RAISE EXCEPTION 'Complaint description is required.';
    END IF;

    v_words := cardinality(regexp_split_to_array(trim(p_description), '[[:space:]]+'));
    IF v_words > 200 THEN
        RAISE EXCEPTION 'Complaint must contain 200 words or fewer.';
    END IF;

    -- 3. Validate required incident location fields
    IF coalesce(length(trim(p_incident_district)), 0) = 0
       OR coalesce(length(trim(p_incident_locality)), 0) = 0
       OR coalesce(length(trim(p_incident_public_location)), 0) = 0 THEN
        RAISE EXCEPTION 'Public incident location is required.';
    END IF;

    -- 4. Validate required private contact details
    IF coalesce(length(trim(p_citizen_name)), 0) = 0
       OR coalesce(length(trim(p_citizen_phone)), 0) = 0
       OR coalesce(length(trim(p_residential_address)), 0) = 0 THEN
        RAISE EXCEPTION 'Required private contact details are missing.';
    END IF;

    -- 5. Validate prediction confidence range
    IF p_prediction_confidence IS NULL OR p_prediction_confidence < 0 OR p_prediction_confidence > 1 THEN
        RAISE EXCEPTION 'Invalid classifier confidence.';
    END IF;

    -- 6. Validate routing metadata independently of every upstream service.
    p_needs_review := coalesce(p_needs_review,true);
    p_redaction_needs_review := coalesce(p_redaction_needs_review,true);
    IF jsonb_typeof(p_redaction_flags) IS DISTINCT FROM 'object' THEN
        p_redaction_flags := '{}'::jsonb;
        v_routing_invalid := true;
    END IF;
    IF p_predicted_department_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.departments WHERE id=p_predicted_department_id AND is_active
    ) THEN
        p_predicted_department_id := NULL;
        v_routing_invalid := true;
    END IF;
    v_routing := p_redaction_flags->'multi_department_routing';
    IF v_routing IS NOT NULL THEN
        IF jsonb_typeof(v_routing) IS DISTINCT FROM 'object' THEN
            v_routing := '{}'::jsonb;
            v_routing_invalid := true;
        END IF;
        IF v_routing ? 'has_hazard' AND jsonb_typeof(v_routing->'has_hazard') IS DISTINCT FROM 'boolean' THEN
            v_routing_invalid := true;
        END IF;
        v_has_hazard := coalesce(v_routing->'has_hazard'='true'::jsonb,false);
        IF jsonb_typeof(v_routing->'departments') IS DISTINCT FROM 'array' THEN
            v_routing_invalid := true;
        ELSE
            FOR v_raw_dept IN SELECT value FROM jsonb_array_elements(v_routing->'departments')
            LOOP
                IF jsonb_typeof(v_raw_dept) IS DISTINCT FROM 'string' THEN
                    v_routing_invalid := true;
                    CONTINUE;
                END IF;
                v_dept_elem := v_raw_dept #>> '{}';
                IF NOT EXISTS (SELECT 1 FROM public.departments WHERE id=v_dept_elem AND is_active)
                   OR v_dept_elem=ANY(v_detected_deps) THEN
                    v_routing_invalid := true;
                    CONTINUE;
                END IF;
                v_detected_deps := array_append(v_detected_deps,v_dept_elem);
            END LOOP;
        END IF;
        IF jsonb_typeof(v_routing->'issues') IS DISTINCT FROM 'array' THEN
            v_routing_invalid := true;
        ELSE
            FOR v_issue_item IN SELECT value FROM jsonb_array_elements(v_routing->'issues')
            LOOP
                IF jsonb_typeof(v_issue_item) IS DISTINCT FROM 'object' OR
                   jsonb_typeof(v_issue_item->'departmentId') IS DISTINCT FROM 'string' THEN
                    v_routing_invalid := true;
                    CONTINUE;
                END IF;
                v_issue_dept := v_issue_item->>'departmentId';
                IF NOT EXISTS (SELECT 1 FROM public.departments WHERE id=v_issue_dept AND is_active)
                   OR v_issue_dept=ANY(v_issue_deps) THEN
                    v_routing_invalid := true;
                    CONTINUE;
                END IF;
                v_raw_confidence := p_prediction_confidence;
                IF v_issue_item ? 'confidence' THEN
                    IF jsonb_typeof(v_issue_item->'confidence') IS DISTINCT FROM 'number' THEN
                        v_routing_invalid := true;
                    ELSE
                        v_raw_confidence := (v_issue_item->>'confidence')::numeric;
                        IF v_raw_confidence NOT BETWEEN 0 AND 1 THEN
                            v_routing_invalid := true;
                            v_raw_confidence := p_prediction_confidence;
                        END IF;
                    END IF;
                END IF;
                v_issue_deps := array_append(v_issue_deps,v_issue_dept);
                v_valid_issues := v_valid_issues||jsonb_build_array(jsonb_build_object(
                    'departmentId',v_issue_dept,
                    'issueType',CASE WHEN coalesce(v_issue_item->>'issueType','') ~ '^[a-zA-Z0-9_.-]{1,80}$' THEN v_issue_item->>'issueType' ELSE v_issue_dept||'_issue' END,
                    'confidence',v_raw_confidence
                ));
            END LOOP;
        END IF;
        IF NOT (v_detected_deps <@ v_issue_deps AND v_issue_deps <@ v_detected_deps) THEN
            v_routing_invalid := true;
        END IF;
        IF cardinality(v_detected_deps)>2 OR cardinality(v_detected_deps)=0
           OR p_predicted_department_id IS NULL
           OR (p_predicted_department_id=ANY(v_detected_deps)) IS NOT TRUE THEN
            v_routing_invalid := true;
        END IF;
    ELSE
        -- Existing single-department service callers without routing metadata remain supported.
        IF p_predicted_department_id IS NOT NULL THEN
            v_detected_deps := ARRAY[p_predicted_department_id];
        ELSE
            v_routing_invalid := true;
        END IF;
    END IF;
    IF v_routing_invalid THEN
        p_needs_review := true;
        p_redaction_flags := p_redaction_flags||jsonb_build_object('multi_department_routing',
            coalesce(v_routing,'{}'::jsonb)||jsonb_build_object('review_reason',
                CASE WHEN cardinality(v_detected_deps)>2 THEN 'EXCEEDS_TWO_DEPARTMENTS_HUMAN_TRIAGE_REQUIRED'
                     ELSE 'ROUTING_METADATA_REVIEW_REQUIRED' END));
    END IF;
    v_is_multilabel := cardinality(v_detected_deps)>1;
    -- Keep valid distinct issue candidates for manual review, never assign them on hold.
    v_issues := v_valid_issues;

    -- 7. ZERO-LEAKAGE PRIVACY ENFORCEMENT AT DATABASE BOUNDARY
    -- If sanitized text is empty, missing, or redaction is uncertain:
    -- MUST NOT FALL BACK TO RAW DESCRIPTION!
    -- Use safe public placeholder and force case to under_review.
    IF p_redaction_needs_review IS TRUE
       OR coalesce(length(trim(p_sanitized_description)), 0) = 0
       OR trim(p_sanitized_description) = '' THEN
        v_clean_sanitized := 'Complaint pending privacy review.';
        v_final_heading := 'Complaint pending privacy review';
        v_final_summary := 'Complaint pending privacy review.';
        p_needs_review := true;
    ELSE
        v_clean_sanitized := trim(p_sanitized_description);
        v_final_heading := coalesce(nullif(trim(p_generated_heading), ''), nullif(trim(p_title), ''), 'Municipal Complaint');
        v_final_summary := coalesce(nullif(trim(p_factual_summary), ''), v_clean_sanitized);
    END IF;

    -- 8. Fail closed: auto-assignment must have exactly 1-2 consistent active departments.
    IF p_needs_review THEN
        v_assigned_department := NULL;
        v_assigned_department_ids := '{}';
        v_status := 'under_review';
    ELSE
        IF cardinality(v_detected_deps) NOT BETWEEN 1 AND 2 OR
           p_predicted_department_id IS NULL OR
           (p_predicted_department_id=ANY(v_detected_deps)) IS NOT TRUE THEN
            RAISE EXCEPTION 'Invalid automatic routing metadata' USING ERRCODE='22023';
        END IF;
        v_assigned_department := p_predicted_department_id;
        v_assigned_department_ids := v_detected_deps;
        v_status := 'assigned';
    END IF;

    v_reference := 'KHI-' || to_char(now(), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

    -- 9. Insert into public.complaints (contains ONLY sanitized text, ZERO PII)
    INSERT INTO public.complaints (
        reference_number,
        citizen_id,
        title,
        description,
        sanitized_description,
        generated_heading,
        factual_summary,
        redaction_flags,
        redaction_needs_review,
        incident_district,
        incident_locality,
        incident_public_location,
        status,
        assigned_department_id,
        assigned_department_ids,
        predicted_department_id,
        prediction_confidence,
        is_multilabel,
        has_hazard,
        hazard_details,
        is_reviewed_by_admin,
        is_demonstration,
        claim_code_hash,
        guest_tracking_hash
    ) VALUES (
        v_reference,
        p_citizen_id,
        v_final_heading,
        v_clean_sanitized,
        v_clean_sanitized,
        v_final_heading,
        v_final_summary,
        coalesce(p_redaction_flags, '{}'::jsonb),
        p_needs_review,
        trim(p_incident_district),
        trim(p_incident_locality),
        trim(p_incident_public_location),
        v_status,
        v_assigned_department,
        v_assigned_department_ids,
        p_predicted_department_id,
        p_prediction_confidence,
        v_is_multilabel,
        v_has_hazard,
        CASE WHEN v_has_hazard THEN jsonb_build_object('has_hazard', true) ELSE NULL END,
        false,
        coalesce(p_is_demonstration, false),
        nullif(lower(trim(p_claim_code_hash)), ''),
        nullif(lower(trim(p_guest_tracking_hash)), '')
    ) RETURNING id INTO v_complaint_id;

    -- 10. Insert into public.complaint_citizen_private (PHYSICALLY ISOLATED TABLE)
    -- Contains raw narrative and contact details, accessible only by citizen owner / main admin
    INSERT INTO public.complaint_citizen_private (
        complaint_id,
        citizen_name,
        citizen_phone,
        citizen_email,
        residential_address,
        raw_description
    ) VALUES (
        v_complaint_id,
        trim(p_citizen_name),
        trim(p_citizen_phone),
        nullif(trim(p_citizen_email), ''),
        trim(p_residential_address),
        trim(p_description)
    );

    -- 11. Multi-Department atomic issue creation
    IF v_issues IS NOT NULL AND jsonb_typeof(v_issues) = 'array' AND jsonb_array_length(v_issues) > 0 THEN
        FOR v_issue_item IN SELECT * FROM jsonb_array_elements(v_issues)
        LOOP
            v_issue_dept := v_issue_item->>'departmentId';
            IF EXISTS (SELECT 1 FROM public.departments WHERE id = v_issue_dept AND is_active) THEN
                INSERT INTO public.complaint_issues (
                    complaint_id,
                    department_id,
                    issue_type,
                    evidence_span,
                    confidence,
                    status,
                    created_at,
                    updated_at
                ) VALUES (
                    v_complaint_id,
                    v_issue_dept,
                    coalesce(v_issue_item->>'issueType', v_issue_dept || '_issue'),
                    v_clean_sanitized, -- Sanitized text only, never raw PII
                    coalesce((v_issue_item->>'confidence')::numeric, p_prediction_confidence),
                    CASE WHEN p_needs_review THEN 'under_review' ELSE 'assigned' END,
                    now(),
                    now()
                );
            END IF;
        END LOOP;
    ELSIF v_assigned_department IS NOT NULL THEN
        -- Fallback single-department issue record
        INSERT INTO public.complaint_issues (
            complaint_id,
            department_id,
            issue_type,
            evidence_span,
            confidence,
            status,
            created_at,
            updated_at
        ) VALUES (
            v_complaint_id,
            v_assigned_department,
            v_assigned_department || '_issue',
            v_clean_sanitized,
            p_prediction_confidence,
            v_status,
            now(),
            now()
        );
    END IF;

    -- 12. Record initial timeline events
    INSERT INTO public.complaint_timeline_events (
        complaint_id,
        status,
        title,
        title_urdu,
        description,
        description_urdu,
        actor_role,
        actor_id
    ) VALUES
        (v_complaint_id, 'submitted', 'Complaint registered', 'شکایت درج ہو گئی',
         'Your complaint was securely received and sanitized.',
         'آپ کی شکایت محفوظ طریقے سے موصول اور محفوظ بنا دی گئی۔',
         'citizen', p_citizen_id),
        (v_complaint_id, v_status,
         CASE WHEN p_needs_review THEN 'Routing needs review' ELSE 'Department assigned' END,
         CASE WHEN p_needs_review THEN 'روٹنگ کا جائزہ درکار ہے' ELSE 'محکمہ تفویض کر دیا گیا' END,
         CASE WHEN p_needs_review
              THEN 'The complaint is queued for classification clearinghouse review.'
              ELSE 'Assigned to municipal authority for action.'
         END,
         CASE WHEN p_needs_review
              THEN 'شکایت محکمہ جاتی تصدیق کے لیے کلیئرنگ ہاؤس میں بھیج دی گئی۔'
              ELSE 'متعلقہ محکمے کے سپرد کر دی گئی۔'
         END,
         'system', NULL);

    RETURN jsonb_build_object(
        'success', true,
        'complaint_id', v_complaint_id,
        'reference_number', v_reference,
        'status', v_status,
        'assigned_department_id', v_assigned_department,
        'assigned_department_ids', v_assigned_department_ids,
        'predicted_department_id', p_predicted_department_id,
        'prediction_confidence', p_prediction_confidence,
        'needs_review', p_needs_review,
        'title', v_final_heading,
        'sanitized_description', v_clean_sanitized,
        'factual_summary', v_final_summary
    );
END;
$function$;

