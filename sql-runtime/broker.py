"""Private PostgreSQL lease factory. Runs as the dedicated rootless Docker user."""
import asyncio
import contextlib
import logging
import os
from pathlib import Path
import re
import uuid

ROOT=Path('/data/workspace/sql-control'); POOL=Path('/data/workspace/sql-pool')
IMAGE=os.environ['SQL_POSTGRES_IMAGE']; BOOT=Path(__file__).with_name('bootstrap.sh').read_text()
ROLES={'postgres':'postgres','stage_builder':'daemon','analyst':'nobody'}
RELAY=r'''use strict;use warnings;use IO::Socket::UNIX;use IO::Select;
my $s=IO::Socket::UNIX->new(Type=>SOCK_STREAM,Peer=>'/var/run/postgresql/.s.PGSQL.5432') or die 'socket unavailable';binmode STDIN;binmode STDOUT;my $f=IO::Select->new(\*STDIN,$s);while(my @r=$f->can_read){for my $a(@r){my $b='';my $n=sysread($a,$b,65536);exit unless $n;my $d=fileno($a)==fileno(STDIN)?$s:\*STDOUT;my $i=0;while($i<$n){my $k=syswrite($d,$b,$n-$i,$i);exit unless $k;$i+=$k;}}}'''

async def docker(*args: str,check: bool=True) -> int:
    p=await asyncio.create_subprocess_exec('docker',*args,stdout=asyncio.subprocess.DEVNULL,stderr=asyncio.subprocess.DEVNULL);rc=await p.wait()
    if check and rc:raise RuntimeError('runtime operation failed: '+args[0]);
    return rc

async def pump(src: asyncio.StreamReader,dst: asyncio.StreamWriter) -> None:
    while data:=await src.read(65536):dst.write(data);await dst.drain()

async def connect(name: str,user: str,reader: asyncio.StreamReader,writer: asyncio.StreamWriter) -> None:
    p=await asyncio.create_subprocess_exec('docker','exec','-i','--user',user,name,'perl','-e',RELAY,stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL)
    tasks=[asyncio.create_task(pump(reader,p.stdin)),asyncio.create_task(pump(p.stdout,writer))]
    try:await asyncio.wait(tasks,return_when=asyncio.FIRST_COMPLETED)
    finally:
        for t in tasks:t.cancel()
        await asyncio.gather(*tasks,return_exceptions=True);writer.close();p.stdin.close()
        if p.returncode is None:
            with contextlib.suppress(ProcessLookupError):p.terminate()
        await p.wait()

async def lease(reader: asyncio.StreamReader,writer: asyncio.StreamWriter,slot: asyncio.Lock) -> None:
    # Clients signal end of lease by closing the control socket (including on crash).
    key=uuid.uuid4().hex; name='workspace-isql-'+key; data=POOL/key; directory=ROOT/key; servers=[]
    try:
        if await asyncio.wait_for(reader.readline(),5)!=b'OPEN\n':return
        async with slot:
            if reader.at_eof():return
            if not POOL.is_mount():raise RuntimeError('Isolated storage is not mounted')
            data.mkdir(mode=0o700);data.chmod(0o777);directory.mkdir(mode=0o755);directory.chmod(0o750)
            mount='type=bind,src='+str(data)+',dst=/var/lib/postgresql/data'
            try:
                await docker('run','--rm','--pull','never','-d','--name',name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--user','postgres','--pids-limit','64','--cpus','1','--memory','768m','--mount',mount,'--tmpfs','/var/run/postgresql:rw,nosuid,nodev,noexec,size=1m,uid=999,gid=999,mode=0755','--entrypoint','sh',IMAGE,'-c',BOOT)
                for _ in range(100):
                    if not await docker('exec',name,'test','-f','/var/lib/postgresql/data/ready',check=False):break
                    await asyncio.sleep(.15)
                else:raise RuntimeError('PostgreSQL did not start')
                for role,user in ROLES.items():
                    sub=directory/role;sub.mkdir();sub.chmod(0o750);sock=sub/'.s.PGSQL.5432'
                    servers.append(await asyncio.start_unix_server(lambda a,b,u=user:connect(name,u,a,b),path=sock));sock.chmod(0o660)
                writer.write((key+'\n').encode());await writer.drain();await asyncio.wait_for(reader.read(1),3600)
            finally:
                for s in servers:s.close();await s.wait_closed()
                await docker('rm','-f',name,check=False)
                # Only this factory-created lease directory is mounted, never the pool root.
                await docker('run','--rm','--pull','never','--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--user','postgres','--mount',mount,'--entrypoint','sh',IMAGE,'-c','rm -rf -- /var/lib/postgresql/data/cluster /var/lib/postgresql/data/server.log /var/lib/postgresql/data/ready');data.rmdir()
                for role in ROLES:
                    sub=directory/role
                    if sub.exists():(sub/'.s.PGSQL.5432').unlink(missing_ok=True);sub.rmdir()
                directory.rmdir()
    except (OSError,TimeoutError,RuntimeError,asyncio.TimeoutError) as exc:logging.error('Lease %s: %s',key,exc)
    finally:writer.close()

async def main() -> None:
    if not re.fullmatch('sha256:[0-9a-f]{64}',IMAGE) or not POOL.is_mount():raise RuntimeError('Missing immutable image or bounded mount')
    slot=asyncio.Lock();sock=ROOT/'control.sock';sock.unlink(missing_ok=True)
    server=await asyncio.start_unix_server(lambda a,b:lease(a,b,slot),path=sock);sock.chmod(0o660)
    async with server:await server.serve_forever()

if __name__=='__main__':
    logging.basicConfig(level=logging.INFO);asyncio.run(main())
