-- Metadata hashes only. No application rows, credentials or evidence.
WITH rel AS (
 SELECT c.oid,n.nspname AS schema,c.relname AS relation,c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','app_private') AND c.relkind IN ('r','v','m','p')
), columns AS (
 SELECT r.schema,r.relation,a.attname AS name,a.attnum AS ordinal,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS not_null,
 a.attidentity::text AS identity,a.attgenerated::text AS generated,md5(coalesce(pg_get_expr(d.adbin,d.adrelid),'')) AS default_hash
 FROM rel r JOIN pg_attribute a ON a.attrelid=r.oid LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
 WHERE a.attnum>0 AND NOT a.attisdropped
), constraints AS (
 SELECT r.schema,r.relation,c.conname AS name,c.contype::text AS type,c.convalidated AS validated,md5(pg_get_constraintdef(c.oid,false)) AS definition_hash
 FROM rel r JOIN pg_constraint c ON c.conrelid=r.oid
), indexes AS (
 SELECT r.schema,r.relation,c.relname AS name,i.indisvalid AS valid,md5(pg_get_indexdef(i.indexrelid)) AS definition_hash
 FROM rel r JOIN pg_index i ON i.indrelid=r.oid JOIN pg_class c ON c.oid=i.indexrelid
), triggers AS (
 SELECT r.schema,r.relation,t.tgname AS name,t.tgenabled::text AS enabled,md5(pg_get_triggerdef(t.oid,false)) AS definition_hash
 FROM rel r JOIN pg_trigger t ON t.tgrelid=r.oid WHERE NOT t.tgisinternal
), views AS (
 SELECT r.schema,r.relation,md5(pg_get_viewdef(r.oid,false)) AS definition_hash FROM rel r WHERE r.relkind IN ('v','m')
), routines AS (
 SELECT n.nspname AS schema,p.proname AS name,oidvectortypes(p.proargtypes) AS args,
 md5(replace(replace(pg_get_functiondef(p.oid),chr(13)||chr(10),chr(10)),chr(13),chr(10))) AS definition_hash
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','app_private') AND p.prokind='f'
 AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')
), policies AS (
 SELECT schemaname AS schema,tablename AS relation,policyname AS name,md5(coalesce(qual,'')||chr(10)||coalesce(with_check,'')) AS expression_hash
 FROM pg_policies WHERE schemaname IN ('public','app_private','storage')
)
SELECT jsonb_build_object(
 'columns',(SELECT jsonb_agg(to_jsonb(x) ORDER BY schema,relation,ordinal) FROM columns x),
 'constraints',(SELECT jsonb_agg(to_jsonb(x) ORDER BY schema,relation,name) FROM constraints x),
 'indexes',(SELECT jsonb_agg(to_jsonb(x) ORDER BY schema,relation,name) FROM indexes x),
 'triggers',(SELECT jsonb_agg(to_jsonb(x) ORDER BY schema,relation,name) FROM triggers x),
 'views',(SELECT jsonb_agg(to_jsonb(x) ORDER BY schema,relation) FROM views x),
 'routines',(SELECT jsonb_agg(to_jsonb(x) ORDER BY schema,name,args) FROM routines x),
 'policies',(SELECT jsonb_agg(to_jsonb(x) ORDER BY schema,relation,name) FROM policies x)
) AS catalog;
