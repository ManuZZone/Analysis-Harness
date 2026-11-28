import {analytics} from './analytics-store';
export async function managedRefreshStatus(){
 const {rows:[row]}=await analytics.query('SELECT running,requested,enabled AS "autoRefresh",left(daily_time::text,5) AS "dailyTime",time_zone AS "timeZone",next_at AS "nextRefreshAt",message FROM source_import_schedule WHERE singleton');
 return row?{...row,available:true,running:row.running||row.requested}:null;
}
export async function sourceRefreshStatus(){
 if(!process.env.SOURCE_REFRESH_URL)return await managedRefreshStatus()||{available:false,running:false,message:''};
 const response=await fetch(process.env.SOURCE_REFRESH_URL+'/status',{headers:{'X-Demo-Key':process.env.DEMO_SHARED_KEY},cache:'no-store'});
 if(!response.ok)throw Error('Source refresh service unavailable.');
 return response.json();
}
export async function requireStableSource(){
 if((await sourceRefreshStatus()).running)throw Error('The source snapshot is being updated. Wait for Sync to finish before starting new work.');
}
