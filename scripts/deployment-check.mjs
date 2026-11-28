import pg from 'pg';
import {readFile} from 'node:fs/promises';
for(const name of ['AUTH_ORIGIN','OIDC_ISSUER','OIDC_CLIENT_ID','OIDC_CLIENT_SECRET','ANALYTICS_DATABASE_URL','RAW_DATABASE_URL','N8N_API_URL','N8N_API_KEY','DEMO_SHARED_KEY','CODEX_BASE_URL','CODEX_API_KEY'])if(!process.env[name])throw Error('Missing configuration: '+name);
if(new URL(process.env.AUTH_ORIGIN).protocol!=='https:')throw Error('Production AUTH_ORIGIN must use HTTPS.');
const raw=new pg.Client({connectionString:process.env.RAW_DATABASE_URL});await raw.connect();
try{
 const {rows:[access]}=await raw.query(`
  WITH accessible_roles AS (
   SELECT oid,rolname,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls
   FROM pg_roles
   WHERE rolname=current_user OR pg_has_role(oid,'USAGE') OR pg_has_role(oid,'SET')
  ), namespaces AS (
   SELECT oid,nspowner FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname<>'information_schema'
  )
  SELECT current_setting('default_transaction_read_only')='on' AS readonly,
   EXISTS(SELECT 1 FROM accessible_roles WHERE rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls
    OR rolname IN ('pg_write_all_data','pg_write_server_files','pg_read_server_files','pg_execute_server_program')) AS elevated,
   EXISTS(SELECT 1 FROM accessible_roles role JOIN pg_database db ON db.datname=current_database()
    WHERE db.datdba=role.oid OR has_database_privilege(role.oid,db.oid,'CREATE')) AS database_write,
   EXISTS(SELECT 1 FROM accessible_roles role CROSS JOIN namespaces ns
    WHERE ns.nspowner=role.oid OR has_schema_privilege(role.oid,ns.oid,'CREATE')) AS schema_write,
   EXISTS(SELECT 1 FROM accessible_roles role CROSS JOIN pg_class rel JOIN namespaces ns ON ns.oid=rel.relnamespace
    WHERE CASE
     WHEN rel.relkind='S' THEN rel.relowner=role.oid OR has_sequence_privilege(role.oid,rel.oid,'USAGE,UPDATE')
     WHEN rel.relkind IN ('r','p','v','m','f') THEN rel.relowner=role.oid
      OR has_table_privilege(role.oid,rel.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,MAINTAIN')
      OR has_any_column_privilege(role.oid,rel.oid,'INSERT,UPDATE')
     ELSE false END) AS relation_write
 `);
 if(!access.readonly)throw Error('Raw connection is not read-only by default.');
 if(access.elevated)throw Error('Raw connection has access to an elevated PostgreSQL role.');
 if(access.database_write||access.schema_write||access.relation_write)throw Error('Raw connection can modify permanent database objects. Use a dedicated reader without ownership or write grants.');
 await raw.query('SELECT snapshot_at FROM _raw_meta.snapshot');
}finally{await raw.end();}
if(!process.env.N8N_MART_ID||!process.env.N8N_RAW_ID||!process.env.N8N_HEADER_ID)throw Error('Missing local workflow credential IDs.');
const response=await fetch(process.env.N8N_API_URL+'/workflows?limit=1',{redirect:'manual',headers:{'X-N8N-API-KEY':process.env.N8N_API_KEY}});
if(!response.ok)throw Error('n8n API is not provisioned: HTTP '+response.status);
const agent=await fetch(process.env.AGENT_URL+'/health');if(!agent.ok)throw Error('Agent service unavailable.');
console.info('Deployment configuration, raw reader privileges and service connectivity checks passed. No calculation executed.');
