import {execFile,spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {Duplex} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {promisify} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
import copy from 'pg-copy-streams';
import {parse} from 'libpg-query';

const docker=promisify(execFile);
// Transport PostgreSQL protocol over a Unix socket. No TCP listener, mounts, host
// credentials or Docker socket exist in the SQL container. SQL is never shell input.
const relay=`use strict; use warnings; use IO::Socket::UNIX; use IO::Select;
my $s=IO::Socket::UNIX->new(Type=>SOCK_STREAM,Peer=>'/var/run/postgresql/.s.PGSQL.5432') or die 'socket unavailable';
binmode STDIN; binmode STDOUT; my $sel=IO::Select->new(\\*STDIN,$s);
while(my @ready=$sel->can_read){for my $src (@ready){my $buf='';my $n=sysread($src,$buf,65536);exit unless $n;my $dst=fileno($src)==fileno(STDIN)?$s:\\*STDOUT;my $i=0;while($i<$n){my $k=syswrite($dst,$buf,$n-$i,$i);exit unless $k;$i+=$k;}}}`;
const roles={postgres:'postgres',stage_builder:'daemon',analyst:'nobody'};
async function client(name,role){
 const proc=spawn('docker',['exec','-i','--user',roles[role],name,'perl','-e',relay],{stdio:['pipe','pipe','ignore']});
 const stream=Duplex.from({writable:proc.stdin,readable:proc.stdout});stream.setNoDelay=stream.setKeepAlive=()=>stream;
 stream.connect=()=>{queueMicrotask(()=>stream.emit('connect'));return stream;};
 proc.once('error',error=>stream.destroy(error));
 const c=new pg.Client({user:role,database:'workspace',password:'',ssl:false,host:'localhost',stream,connectionTimeoutMillis:5000});
 try{await c.connect();return c;}catch(e){stream.destroy();proc.kill();throw e;}
}
const ident=value=>{if(typeof value!=='string'||!value||Buffer.byteLength(value)>63||value.includes('\0'))throw Error('Invalid column or relation name.');return '"'+value.replaceAll('"','""')+'"';};
const table=id=>'agent_marts.'+ident(id);
// Only input DDL comes from the loader; never interpolate an authored SQL type into privileged SQL.
const inputTypes=new Set('uuid text smallint integer bigint boolean numeric real date timestamp timestamptz time timetz interval json jsonb'.split(' ').concat(['double precision','timestamp with time zone','timestamp without time zone','time with time zone','time without time zone']));
async function select(sql){const ast=await parse(sql);if(ast.stmts?.length!==1||!ast.stmts[0].stmt.SelectStmt)throw Error('One PostgreSQL SELECT is required.');return sql;}
async function using(name,role,work){const c=await client(name,role);try{return await work(c);}finally{await c.end();}}

/** Trusted controller only. image is an operator-supplied immutable local image ID, not a model argument. */
export async function withIsolatedPostgres(image,work){
 if(!/^sha256:[0-9a-f]{64}$/.test(image))throw Error('Expected a pinned PostgreSQL image ID.');
 const name='workspace-sql-'+randomUUID(),boot=await readFile(new URL('./bootstrap.sh',import.meta.url),'utf8');
 try{
  await docker('docker',['run','--rm','--pull','never','-d','--name',name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--user','postgres','--pids-limit','64','--cpus','1','--memory','512m','--tmpfs','/var/lib/postgresql/data:rw,nosuid,nodev,noexec,size=320m,uid=999,gid=999,mode=0700','--tmpfs','/var/run/postgresql:rw,nosuid,nodev,noexec,size=1m,uid=999,gid=999,mode=0755','--entrypoint','sh',image,'-c',boot]);
  let ready=false;for(let i=0;i<80;i++){try{await docker('docker',['exec',name,'test','-f','/var/lib/postgresql/data/ready']);ready=true;break;}catch{await sleep(150);}}
  if(!ready)throw Error('Isolated PostgreSQL did not initialize.');
  return await work({
   async load(id,columns,copyStream){const defs=columns.map(({name,type})=>{if(!inputTypes.has(type)&&!(type.endsWith('[]')&&inputTypes.has(type.slice(0,-2))))throw Error('Unsupported transport type.');return ident(name)+' '+type;});
    await using(name,'postgres',async c=>{await c.query('BEGIN');await c.query('CREATE TABLE '+table(id)+' ('+defs.join(',')+')');await pipeline(copyStream,c.query(copy.from('COPY '+table(id)+' FROM STDIN')));await c.query('ANALYZE '+table(id));await c.query('COMMIT');});},
   async stage(id,sql,values=[]){await select(sql);await using(name,'stage_builder',c=>c.query({text:'CREATE TABLE '+table(id)+' AS '+sql,values,queryMode:'extended'}));},
   async read(sql,values=[]){await select(sql);return using(name,'analyst',async c=>{await c.query('BEGIN READ ONLY');const result=await c.query({text:sql,values,queryMode:'extended'});await c.query('COMMIT');return result.rows;});}
  });
 }finally{await docker('docker',['rm','-f',name]).catch(async error=>{if(!/No such container/i.test(error.stderr||''))throw error;});}
}
