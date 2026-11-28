-- Metadata only; no application rows, credentials or storage objects.
WITH relations AS (
 SELECT n.nspname AS schema,c.relname AS name,c.relkind::text AS kind,c.relrowsecurity AS rls,
 coalesce('security_invoker=true'=ANY(c.reloptions),false) AS security_invoker,
 array(select x from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) x where has_table_privilege('anon',c.oid,x)) AS anon_table_grants,
 array(select x from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) x where has_table_privilege('authenticated',c.oid,x)) AS authenticated_table_grants,
 array(select a.attname||':'||v.privilege_type from pg_attribute a cross join lateral aclexplode(a.attacl) v where a.attrelid=c.oid and v.grantee='authenticated'::regrole and a.attnum>0 and not a.attisdropped order by 1) AS authenticated_column_grants,
 array(select a.attname||':'||v.privilege_type from pg_attribute a cross join lateral aclexplode(a.attacl) v where a.attrelid=c.oid and v.grantee='anon'::regrole and a.attnum>0 and not a.attisdropped order by 1) AS anon_column_grants
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','app_private') AND c.relkind IN ('r','v','m','p')
), routines AS (
 SELECT n.nspname AS schema,p.proname AS name,oidvectortypes(p.proargtypes) AS args,
 p.prosecdef AS definer,has_function_privilege('anon',p.oid,'EXECUTE') AS anon,
 has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated,
 has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','app_private') AND p.prokind='f'
 AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')
), policies AS (
 SELECT schemaname AS schema,tablename AS relation,policyname AS name,cmd,permissive,roles::text AS roles
 FROM pg_policies WHERE schemaname IN ('public','app_private','storage')
)
SELECT jsonb_build_object(
 'relations',(SELECT jsonb_agg(to_jsonb(r) ORDER BY schema,name) FROM relations r),
 'routines',(SELECT jsonb_agg(to_jsonb(r) ORDER BY schema,name,args) FROM routines r),
 'policies',(SELECT jsonb_agg(to_jsonb(r) ORDER BY schema,relation,name) FROM policies r)
) AS catalog;
