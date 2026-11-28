CREATE OR REPLACE FUNCTION public.is_main_admin(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
 SELECT coalesce(p_user_id IS NOT NULL
   AND p_user_id=(SELECT auth.uid())
   AND (SELECT auth.jwt()->>'aal')='aal2'
   AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=p_user_id AND p.role='main_admin'),false);
$function$;