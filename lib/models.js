export async function availableModels(){
 if(!process.env.CODEX_BASE_URL||!process.env.CODEX_API_KEY)throw Error('Configure a model provider in the local .env first.');
 const response=await fetch(process.env.CODEX_BASE_URL.replace(/\/$/,'')+'/models',{headers:{Authorization:'Bearer '+process.env.CODEX_API_KEY},cache:'no-store'});
 if(!response.ok)throw new Error('The model catalog is unavailable.');
 const data=await response.json();const models=[...new Set(data.data.map(item=>item.id))].sort();
 const inputs=Object.fromEntries(data.data.map(item=>[item.id,item.metadata?.input_modalities||item.capabilities?.input_modalities||(item.supports_images?['text','image']:['text'])]));
 const runtimeLevels=['off','minimal','low','medium','high','xhigh','max'];
 const efforts=Object.fromEntries(data.data.map(item=>{
  const levels=(item.metadata?.supported_reasoning_levels||[]).map(level=>level.effort).filter(level=>runtimeLevels.includes(level));
  return [item.id,{levels:levels.length?levels:['off'],default:levels.includes(item.metadata?.default_reasoning_level)?item.metadata.default_reasoning_level:levels[0]||'off'}];
 }));
 if(!models.length)throw Error('The provider catalog is empty.');
 const defaultModel=process.env.CODEX_MODEL||models[0];
 if(!efforts[defaultModel])throw Error('The configured model is not in the provider catalog.');
 return {models,inputs,efforts,defaultModel};
}
export async function requireModel(model){const {models}=await availableModels();if(typeof model!=='string'||!models.includes(model))throw new Error('Choose an available model.');return model;}
