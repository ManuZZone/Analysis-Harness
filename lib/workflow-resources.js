import {analytics} from './analytics-store';
import {requireUser} from './auth';
import {requireOwnership} from './ownership';

export async function workflowResources(conversationId){
 await requireOwnership(await requireUser(),'conversations',conversationId);
 const {rows}=await analytics.query(
  `WITH published AS (
   SELECT r.id,r.finished_at,r.snapshot,r.blueprint,p.definition FROM analysis_publication pub
   JOIN analysis_runs r ON r.id=pub.run_id AND r.status='succeeded'
   JOIN analysis_packages p ON p.id=r.package_id AND p.conversation_id=pub.conversation_id
   JOIN conversations c ON c.id=pub.conversation_id AND c.deleted_at IS NULL AND c.deleting_at IS NULL
   WHERE pub.conversation_id=$1
  ), resources AS (
   SELECT x.key AS name,x.value AS relation,CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(p.definition->'extracts') e WHERE e->>'id'=x.key) THEN 'Extract' ELSE 'Mart' END AS kind
   FROM published p CROSS JOIN LATERAL jsonb_each_text(p.blueprint->'tables') x
   UNION ALL SELECT 'Published output',blueprint->>'outputTable','Result' FROM published
  ) SELECT p.id,p.finished_at,p.snapshot->>'snapshot_at' AS snapshot_at,items.name,items.relation,items.kind
    FROM published p LEFT JOIN (
     SELECT r.* FROM resources r JOIN pg_catalog.pg_class c ON c.relname=r.relation AND c.relnamespace=to_regnamespace('agent_marts') AND c.relkind='r'
    ) items ON true ORDER BY CASE items.kind WHEN 'Extract' THEN 0 WHEN 'Mart' THEN 1 ELSE 2 END,items.name`,[conversationId]);
 return {publishedAt:rows[0]?.finished_at??null,snapshotAt:rows[0]?.snapshot_at??null,tables:rows.filter(r=>r.relation).map(({name,relation,kind})=>({name,relation,kind}))};
}
