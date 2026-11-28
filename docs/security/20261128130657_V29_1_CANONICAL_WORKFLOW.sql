-- Actual staging migration. Reconcile into canonical local migrations before deployment.
CREATE OR REPLACE FUNCTION app_private.v291_start_work(p_order uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order public.department_work_orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.department_work_orders WHERE id = p_order FOR UPDATE;
  IF v_order.id IS NULL OR v_order.officer_id IS DISTINCT FROM auth.uid()
    OR public.v16_staff_operational_access(auth.uid(), v_order.department_id, 'officer') IS NOT TRUE THEN
    RAISE EXCEPTION 'Active officer access with updated passphrase required' USING ERRCODE = '42501';
  END IF;
  IF v_order.status NOT IN ('assigned', 'returned') THEN
    RAISE EXCEPTION 'Cannot start an order in this state';
  END IF;
  UPDATE public.department_work_orders
  SET status = 'in_progress', started_at = coalesce(started_at, now()), updated_at = now()
  WHERE id = p_order;
  INSERT INTO public.department_work_events(order_id, actor_id, event_type)
  VALUES (p_order, auth.uid(), 'started');
END;
$function$;

CREATE OR REPLACE FUNCTION app_private.v291_review_proof(p_order uuid, p_approve boolean, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_order public.department_work_orders%ROWTYPE; v_proof public.department_work_evidence%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.department_work_orders WHERE id=p_order FOR UPDATE;
  IF v_order.id IS NULL OR public.v16_staff_operational_access(auth.uid(),v_order.department_id,'head') IS NOT TRUE THEN
    RAISE EXCEPTION 'Head authorization required' USING ERRCODE='42501'; END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'Review decision required' USING ERRCODE='22023'; END IF;
  IF v_order.status<>'pending_review' THEN RAISE EXCEPTION 'No pending evidence'; END IF;
  SELECT * INTO v_proof FROM public.department_work_evidence
    WHERE order_id=p_order AND decision='pending' ORDER BY submitted_at DESC LIMIT 1 FOR UPDATE;
  IF v_proof.id IS NULL THEN RAISE EXCEPTION 'No pending photograph'; END IF;
  IF p_approve AND (v_proof.location_result<>'near' OR v_proof.duplicate_warning)
    AND length(trim(coalesce(p_note,''))) < 20 THEN
    RAISE EXCEPTION 'Review justification required for location or duplicate warnings'; END IF;
  UPDATE public.department_work_evidence SET decision=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    decided_at=now(),decided_by=auth.uid(),decision_note=left(coalesce(p_note,''),1200)
    WHERE id=v_proof.id;
  UPDATE public.department_work_orders SET status=CASE WHEN p_approve THEN 'verified' ELSE 'returned' END,
    citizen_dispute_pending=CASE WHEN p_approve THEN false ELSE citizen_dispute_pending END,
    reviewed_by=auth.uid(),reviewed_at=now(),review_note=left(coalesce(p_note,''),1200),updated_at=now()
    WHERE id=p_order;
  INSERT INTO public.department_work_events(order_id,actor_id,event_type,detail)
    VALUES(p_order,auth.uid(),CASE WHEN p_approve THEN 'evidence_approved' ELSE 'evidence_rejected' END,
      left(coalesce(p_note,''),200));
END;
$function$;

CREATE OR REPLACE FUNCTION app_private.v291_approve_resolution(p_order_id uuid,p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE o public.department_work_orders%ROWTYPE; on_time boolean;
BEGIN
 SELECT * INTO o FROM public.department_work_orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR public.v16_staff_operational_access(auth.uid(),o.department_id,'head') IS NOT TRUE THEN RAISE EXCEPTION 'Authorized department head required' USING ERRCODE='42501'; END IF;
 PERFORM app_private.v291_review_proof(p_order_id,true,coalesce(p_note,''));
 on_time:=coalesce(o.submitted_at<=o.effective_deadline_at,false);
 INSERT INTO public.officer_ranking_events(officer_id,order_id,department_id,event_type,points_delta,notes)
 VALUES(o.officer_id,o.id,o.department_id,CASE WHEN on_time THEN 'on_time_completion' ELSE 'overdue_submission' END,CASE WHEN on_time THEN 10 ELSE -15 END,'Supervisor-approved evidence')
 ON CONFLICT(order_id,event_type) DO NOTHING;
 UPDATE public.complaint_issues i SET status='completed',updated_at=clock_timestamp() FROM public.department_work_order_reports r WHERE r.order_id=o.id AND i.complaint_id=r.complaint_id AND i.department_id=o.department_id AND i.status NOT IN('resolved','rejected','duplicate');
 INSERT INTO public.staff_notifications(user_id,department_id,title,message,notification_type) VALUES(o.officer_id,o.department_id,'Resolution approved','Supervisor approved your work evidence.','verification');
 RETURN jsonb_build_object('success',true,'onTime',on_time,'status','verified');
END; $function$;

CREATE OR REPLACE FUNCTION public.v19_start_work_order(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE o public.department_work_orders%ROWTYPE; deadline timestamptz; started timestamptz; 
BEGIN
 SELECT * INTO o FROM public.department_work_orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR o.officer_id IS DISTINCT FROM auth.uid() OR (public.v16_staff_operational_access(auth.uid(),o.department_id,'officer') IS NOT TRUE) THEN RAISE EXCEPTION 'Assigned active officer required' USING ERRCODE='42501'; END IF;
 IF o.status='in_progress' AND o.started_at IS NOT NULL THEN
  RETURN jsonb_build_object('success',true,'idempotentReplay',true,'status','in_progress','startedAt',o.started_at,'effectiveDeadlineAt',coalesce(o.effective_deadline_at,o.due_at));
 END IF;
 IF o.status NOT IN ('assigned','returned') THEN RAISE EXCEPTION 'Invalid order state' USING ERRCODE='23514'; END IF;
 started:=coalesce(o.started_at,clock_timestamp());
 deadline:=CASE WHEN o.status='returned' THEN coalesce(o.effective_deadline_at,o.due_at) ELSE started+make_interval(hours=>o.assigned_duration_hours) END;
 PERFORM app_private.v291_start_work(p_order_id);
 UPDATE public.department_work_orders SET started_at=started,effective_deadline_at=deadline,due_at=deadline,updated_at=clock_timestamp() WHERE id=p_order_id;
 INSERT INTO public.staff_notifications(user_id,department_id,title,message,notification_type)
 SELECT user_id,o.department_id,'Fieldwork started','An assigned officer has commenced work.','assignment' FROM public.department_memberships
 WHERE department_id=o.department_id AND staff_role='head' AND status='active';
 RETURN jsonb_build_object('success',true,'idempotentReplay',false,'status','in_progress','startedAt',started,'effectiveDeadlineAt',deadline);
END; $function$;

CREATE OR REPLACE FUNCTION public.v19_return_correction(p_order_id uuid, p_reason text, p_correction_hours integer DEFAULT 24)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE o public.department_work_orders%ROWTYPE; deadline timestamptz;
BEGIN
 SELECT * INTO o FROM public.department_work_orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR public.v16_staff_operational_access(auth.uid(),o.department_id,'head') IS NOT TRUE THEN RAISE EXCEPTION 'Authorized department head required' USING ERRCODE='42501'; END IF;
 IF p_correction_hours IS NULL OR p_correction_hours NOT BETWEEN 1 AND 720 OR length(trim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Valid correction reason and duration required' USING ERRCODE='22023'; END IF;
 PERFORM app_private.v291_review_proof(p_order_id,false,trim(p_reason));
 deadline:=clock_timestamp()+make_interval(hours=>p_correction_hours);
 UPDATE public.department_work_orders SET due_at=deadline,effective_deadline_at=deadline,gps_verified=false,gps_exception_review=false,location_verification_id=NULL WHERE id=o.id;
 INSERT INTO public.officer_ranking_events(officer_id,order_id,department_id,event_type,points_delta,notes) VALUES(o.officer_id,o.id,o.department_id,'correction_penalty',-10,trim(p_reason)) ON CONFLICT(order_id,event_type) DO NOTHING;
 INSERT INTO public.staff_notifications(user_id,department_id,title,message,notification_type) VALUES(o.officer_id,o.department_id,'Correction required',trim(p_reason),'warning');
 RETURN jsonb_build_object('success',true,'newDeadline',deadline);
END; $function$;
REVOKE ALL ON FUNCTION app_private.v291_start_work(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION app_private.v291_review_proof(uuid,boolean,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION app_private.v291_approve_resolution(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.v19_approve_resolution(p_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
 RETURN app_private.v291_approve_resolution(p_order_id,'');
END; $function$;
CREATE OR REPLACE FUNCTION public.v1318_start_work(p_order uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
 PERFORM public.v19_start_work_order(p_order);
END; $function$;
CREATE OR REPLACE FUNCTION public.v1318_review_proof(p_order uuid,p_approve boolean,p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
 IF p_approve IS NULL THEN RAISE EXCEPTION 'Review decision required' USING ERRCODE='22023'; END IF;
 IF p_approve THEN
  PERFORM app_private.v291_approve_resolution(p_order,coalesce(p_note,''));
 ELSE
  PERFORM public.v19_return_correction(p_order,p_note,24);
 END IF;
END; $function$;

