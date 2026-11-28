'use client';
import {useEffect,useState} from 'react';

export default function SchedulePanel({title,schedule,onSave,loadError}){
 const [enabled,setEnabled]=useState(false),[hours,setHours]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const [mode,setMode]=useState('interval'),[clock,setClock]=useState('');
 const zone=schedule?.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone;
 useEffect(()=>{if(schedule){setEnabled(Boolean(schedule.intervalHours));setHours(schedule.dailyTime?'':schedule.intervalHours??'');setMode(schedule.dailyTime?'daily':'interval');setClock(schedule.dailyTime??'');}},[schedule?.intervalHours,schedule?.dailyTime,schedule?.timeZone]);
 if(!schedule)return <section className="inspector-section"><h2>Scheduling</h2><p role={loadError?'alert':'status'}>{loadError||'Loading schedule…'}</p></section>;
 const interval=enabled?Number(hours):null;
 const daily=enabled&&mode==='daily';
 const canSave=!enabled?schedule.intervalHours!==null:schedule.eligible&&(daily?Boolean(clock)&&(clock!==schedule.dailyTime||schedule.needsApproval):Number.isInteger(interval)&&interval>0&&(Boolean(schedule.dailyTime)||interval!==schedule.intervalHours||schedule.needsApproval));
 async function submit(event){
  event.preventDefault();if(!canSave||saving)return;
  setSaving(true);setError('');
  try{await onSave(daily?{dailyTime:clock,timeZone:zone}:{intervalHours:interval});}catch(error){setError(error.message);}finally{setSaving(false);}
 }
 return <section className="inspector-section scheduling-panel">
  <h2>{title}</h2>
  <p>Automatic runs reuse the approved calculation on the installed snapshot. Successful runs update the Builder dashboard and its shared link if it is already pinned.</p>
  <form onSubmit={submit}>
   <label className="schedule-switch">
    <input type="checkbox" role="switch" checked={enabled} onChange={e=>setEnabled(e.target.checked)} disabled={saving||(!schedule.eligible&&!schedule.intervalHours)}/>
    Scheduled runs <span aria-hidden="true">{enabled?'On':'Off'}</span>
   </label>
   {enabled&&<label>Frequency<select value={mode} onChange={e=>setMode(e.target.value)} disabled={saving||!schedule.eligible}><option value="interval">Every N hours</option><option value="daily">Daily at a set time</option></select></label>}
   {daily&&<label>Time ({zone})<input type="time" step="60" required value={clock} onChange={e=>setClock(e.target.value)} disabled={saving||!schedule.eligible}/></label>}
   {enabled&&!daily&&<label>Interval (hours)<input type="number" required min="1" step="1" value={hours} onChange={e=>setHours(e.target.value)} disabled={saving||!schedule.eligible}/></label>}
   <button type="submit" className="chat-primary" disabled={!canSave||saving}>{saving?'Saving…':'Save schedule'}</button>
  </form>
  <div aria-live="polite">
   {!schedule.eligible&&!schedule.paused&&<p>Complete an approved run of this calculation before scheduling it.</p>}
   {schedule.paused?<p>Paused while this chat is archived.</p>:schedule.needsApproval?<p>The published calculation changed. Save the schedule for the new approved calculation.</p>:schedule.nextRunAt?<p>Next run: <time dateTime={schedule.nextRunAt}>{new Date(schedule.nextRunAt).toLocaleString(undefined,{timeZone:zone,timeZoneName:'short'})}</time></p>:<p>No automatic runs scheduled.</p>}
   {schedule.lastStatus&&<p>Last scheduled run: {schedule.lastStatus}{schedule.lastFinishedAt&&<> · <time dateTime={schedule.lastFinishedAt}>{new Date(schedule.lastFinishedAt).toLocaleString()}</time></>}</p>}
   {schedule.lastError&&<p>{schedule.lastError}</p>}
  </div>
  {(error||loadError)&&<p role="alert">{error||loadError}</p>}
 </section>;
}
