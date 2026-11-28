export async function register(){
 if(process.env.NEXT_RUNTIME==='nodejs'&&process.env.WORKSPACE_SEPARATE_WORKER!=='true'){
  const {startAnalysisRunMonitor}=await import('./lib/analysis-run-monitor');
  startAnalysisRunMonitor();
 }
}
