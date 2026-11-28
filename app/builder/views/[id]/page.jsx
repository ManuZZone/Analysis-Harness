import StandaloneDashboard from '../StandaloneDashboard';
import {dashboardViewDetails} from '../../../../lib/dashboard-views';
import {requireUser} from '../../../../lib/auth';
import {canReadDashboard,sharedDashboardRevision} from '../../../../lib/ownership';
import {notFound} from 'next/navigation';
export default async function DashboardPage({params}){
 const {id}=await params;
 const user=await requireUser();
 const shared=await sharedDashboardRevision(id);
 const revision=shared?.id||id;
 if(!await canReadDashboard(user,revision))notFound();
 const view=await dashboardViewDetails(revision);
 return <StandaloneDashboard id={revision} pinId={view.pinId} canOpenWorkflow={user.is_admin} canEdit={view.canEdit} initialPinned={view.pinned}/>;
}
