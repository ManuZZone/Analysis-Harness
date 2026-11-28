import {requireUser} from '../../../../lib/auth';
import {viewAsMembers} from '../../../../lib/view-as';
export async function GET(){const user=await requireUser();return Response.json({user:user.canViewAs||user.operator?{...user,members:await viewAsMembers(user.operator||user)}:user},{headers:{'Cache-Control':'private, no-store'}});}
