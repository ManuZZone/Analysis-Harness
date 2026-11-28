import {analytics} from './lib/analytics-store';
import {finishAgent} from './lib/harness';
import {startAnalysisRunMonitor} from './lib/analysis-run-monitor';
import {startCopyWorker} from './lib/copy-worker';
startCopyWorker();
startAnalysisRunMonitor();
async function poll(){
 try{
  const jobs=(await analytics.query('SELECT id FROM harness_jobs WHERE handled_at IS NULL')).rows;
  for(const job of jobs){try{await finishAgent(job.id);}catch{console.error('Agent completion will be checked again.',job.id);}}
 }catch{console.error('Worker cannot read pending jobs.');}
 setTimeout(poll,2000);
}
void poll();
