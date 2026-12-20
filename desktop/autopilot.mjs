// Local, read-only monitoring. No network, commands or writes to user records.
const intervals=[5,15,60];
const defaults={enabled:false,intervalMinutes:15};
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const day=(v)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const localDay=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
export function summarize(list,at){
 const now=new Date(at),end=new Date(at+7*86400000),today=localDay(now),week=localDay(end);
 const cards=list("cards").filter(c=>c.status==="aberta"&&["tarefa","evento"].includes(c.type));
 const due=cards.filter(c=>typeof c.dueAt==="string"&&Number.isFinite(Date.parse(c.dueAt)));
 const vehicles=list("vehicleRecords").filter(v=>["ativo","pendente"].includes(v.status)&&day(v.dueDate));
 const rates=list("rateObservations").filter(r=>day(r.validUntil));
 return {overdue:due.filter(c=>Date.parse(c.dueAt)<at).length,dueSoon:due.filter(c=>Date.parse(c.dueAt)>=at&&Date.parse(c.dueAt)<=end.getTime()).length,
 pendingTransactions:list("transactions").filter(t=>t.status==="pendente").length,
 unpaidWork:list("work").filter(w=>w.paid===false).length,
 vehiclesExpired:vehicles.filter(v=>v.dueDate<today).length,vehiclesDueSoon:vehicles.filter(v=>v.dueDate>=today&&v.dueDate<=week).length,
 expiredRates:rates.filter(r=>r.validUntil<today).length};
}
export function createAutopilot({store,clock=Date.now,pressure=()=>[]}){
 let config={...defaults,...store.meta("autopilotConfig")};
 if(typeof config.enabled!=="boolean"||!intervals.includes(config.intervalMinutes))config={...defaults};
 let history=store.meta("autopilotHistory")??[];
 if(!Array.isArray(history))history=[];
 let next=config.enabled?clock():null,lastError=null,deferred=null;
 function status(){return {enabled:config.enabled,intervalMinutes:config.intervalMinutes,nextAt:next===null?null:new Date(next).toISOString(),history:history.slice(0,30),lastError,deferred};}
 function run(trigger="manual"){
  const at=clock(),report={at:new Date(at).toISOString(),trigger,counts:summarize(store.list,at)};
  const updated=[report,...history].slice(0,30);
  store.setMeta("autopilotHistory",updated);history=updated;lastError=null;deferred=null;
  next=config.enabled?at+config.intervalMinutes*60000:null;
  return status();
 }
 function configure(input){
  if(!input||typeof input.enabled!=="boolean"||!intervals.includes(input.intervalMinutes)||input.confirmed!==true||Object.keys(input).some(k=>!["enabled","intervalMinutes","confirmed"].includes(k)))fail(400,"Confirme a configuração do Autopilot");
  const newConfig={enabled:input.enabled,intervalMinutes:input.intervalMinutes};
  store.setMeta("autopilotConfig",newConfig);config=newConfig;deferred=null;next=config.enabled?clock():null;
  return status();
 }
 function tick(){if(next!==null&&clock()>=next){try{const reasons=pressure();if(reasons.length){deferred={at:new Date(clock()).toISOString(),reasons};next=clock()+60000;return;}run("scheduled");}catch{lastError="Última verificação programada falhou.";next=clock()+config.intervalMinutes*60000;}}}
 return {status,run,configure,tick};
}
