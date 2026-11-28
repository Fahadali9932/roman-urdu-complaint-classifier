CREATE OR REPLACE FUNCTION public.claim_guest_complaint(p_reference_number text, p_claim_code_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_complaint public.complaints%ROWTYPE;
  v_rate_check jsonb;
  v_reference text := upper(trim(p_reference_number));
  v_digest text := lower(trim(p_claim_code_hash));
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required to claim complaints.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user_id AND role = 'citizen') THEN
    RAISE EXCEPTION 'Only citizen accounts can claim complaints.';
  END IF;
  IF coalesce(length(v_reference), 0) = 0 OR v_digest IS NULL OR v_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid reference number or claim code.';
  END IF;

  v_rate_check := public.check_auth_rate_limit('claim:' || v_user_id::text);
  IF coalesce((v_rate_check->>'allowed')::boolean, true) = false THEN
    RAISE EXCEPTION 'Too many failed claim attempts. Please wait % seconds before trying again.', coalesce((v_rate_check->>'retry_after_seconds')::int, 60);
  END IF;

  SELECT * INTO v_complaint FROM public.complaints WHERE reference_number = v_reference FOR UPDATE;
  IF NOT FOUND OR v_complaint.citizen_id IS NOT NULL OR v_complaint.claim_code_hash IS NULL OR v_digest IS DISTINCT FROM lower(v_complaint.claim_code_hash) THEN
    PERFORM public.record_auth_attempt('claim:' || v_user_id::text, false);
    RAISE EXCEPTION 'Invalid reference number or claim code.';
  END IF;

  UPDATE public.complaints
  SET citizen_id = v_user_id, claim_code_hash = NULL, claimed_at = now(), updated_at = now()
  WHERE id = v_complaint.id;
  PERFORM public.record_auth_attempt('claim:' || v_user_id::text, true);

  INSERT INTO public.complaint_timeline_events (complaint_id, status, title, title_urdu, description, description_urdu, actor_role, actor_id)
  VALUES (v_complaint.id, v_complaint.status, 'Complaint Claimed', 'شکایت اکاؤنٹ سے منسلک ہو گئی', 'Complaint was securely claimed and linked to citizen account.', 'شکایت کامیابی سے شہری کے تصدیق شدہ اکاؤنٹ سے منسلک کر دی گئی ہے۔', 'citizen', v_user_id);

  RETURN jsonb_build_object('success', true, 'complaint_id', v_complaint.id, 'reference_number', v_reference);
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.claim_guest_complaint(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_guest_complaint(text,text) TO authenticated, service_role;
