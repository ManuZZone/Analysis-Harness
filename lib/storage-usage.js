import {statfs} from 'node:fs/promises';
import {analytics} from './analytics-store';

export async function storageUsage(ownerId){
 const [disk,{rows}]=await Promise.all([statfs(process.cwd()),analytics.query(
  `WITH names AS (
    SELECT DISTINCT c.id, n.name FROM conversations c
    JOIN analysis_packages p ON p.conversation_id=c.id JOIN analysis_runs r ON r.package_id=p.id
    CROSS JOIN LATERAL (SELECT value AS name FROM jsonb_each_text(r.blueprint->'tables') UNION ALL SELECT r.blueprint->>'outputTable') n
    WHERE c.owner_id=$1 AND c.deleted_at IS NULL
   ) SELECT names.id,sum(pg_total_relation_size(t.oid))::float8 AS bytes FROM names
   JOIN pg_class t ON t.relname=names.name AND t.relnamespace=to_regnamespace('agent_marts') AND t.relkind='r'
   GROUP BY names.id`,[ownerId])]);
 const used=(disk.blocks-disk.bfree)*disk.bsize,free=disk.bavail*disk.bsize;
 return {used,free,chats:Object.fromEntries(rows.map(row=>[row.id,row.bytes]))};
}
