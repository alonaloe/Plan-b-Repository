export type TriageTarget={id:number;digest:string};
export type TriageResult<T>=TriageTarget&({status:"done";answer:T}|{status:"error";message:string});
export const MAX_TRIAGE_ITEMS=20;
// Run one request at a time; preserve completed results and never submit the next
// item after cancellation. No implicit writes or retries.
export async function runHubTriage<T>(targets:readonly TriageTarget[],request:(target:TriageTarget,signal:AbortSignal)=>Promise<T>,signal:AbortSignal,onResult:(result:TriageResult<T>)=>void){
 if(!targets.length||targets.length>MAX_TRIAGE_ITEMS||new Set(targets.map(t=>t.id)).size!==targets.length)throw Error("Selecione de 1 a 20 capturas distintas.");
 for(const target of targets){
  if(signal.aborted)break;
  let result:TriageResult<T>;
  try{const answer=await request(target,signal);result={...target,status:"done",answer};}
  catch(e){result={...target,status:"error",message:e instanceof Error?e.message:"Análise não concluída"};}
  if(signal.aborted)break;
  onResult(result);
 }
}
