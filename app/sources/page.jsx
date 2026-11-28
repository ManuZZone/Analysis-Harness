import {installedSnapshotAt} from '../../lib/analytics-store';
import {listSources} from '../../lib/personal-sources';
import {requireUser} from '../../lib/auth';
import SourcesPage from './SourcesPage';
export default async function Page(){
 const user=await requireUser();
 return <SourcesPage snapshotAt={await installedSnapshotAt().catch(()=>null)} initialSources={await listSources()} canRefresh={user.is_admin}/>;
}
