// Local monitoring and review metadata. No network, commands or writes to user records.
import {createHash} from "node:crypto";
const intervals=[5,15,60];
const defaults={enabled:false,intervalMinutes:15};
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const day=(v)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const localDay=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
const conditions=["overdue","dueSoon","pendingTransactions","unpaidWork","vehiclesExpired","vehiclesDueSoon","expiredRates"];
const defaultRules=()=>({days:7,enabled:Object.fromEntries(conditions.map(c=>[c,true]))});
const validRules=r=>r&&typeof r==="object"&&!Array.isArray(r)&&Object.keys(r).sort().join(",")==="days,enabled"&&Number.isSafeInteger(r.days)&&r.days>=1&&r.days<=30&&r.enabled&&typeof r.enabled==="object"&&!Array.isArray(r.enabled)&&Object.keys(r.enabled).sort().join(",")===conditions.slice().sort().join(",")&&conditions.every(c=>typeof r.enabled[c]==="boolean");
const rulesDigest=r=>createHash("sha256").update(JSON.stringify([r.days,conditions.map(c=>r.enabled[c])])).digest("hex");
export function summarize(list,at,rules=defaultRules()){
 const counts=Object.fromEntries(conditions.map(c=>[c,0]));
 for(const a of currentAlerts(list,at,rules))counts[a.condition]++;
 return counts;
}
// Alert identity uses only the condition and the current record revision. A changed
// record or changed condition must be reviewed again; no original text is cached.
export function currentAlerts(list,at,rules=defaultRules()){
 const now=new Date(at),today=localDay(now),week=localDay(new Date(at+rules.days*86400000)),out=[];
 const add=(kind,r,condition,title,when=null)=>{
  if(!rules.enabled[condition])return;
  const key=kind+":"+r.id+":"+condition;
  const digest=createHash("sha256").update(JSON.stringify([key,r])).digest("hex");
  out.push({key,digest,kind,id:r.id,condition,title:String(title||"Registro sem título").slice(0,200),when});
 };
 for(const r of list("cards")){
  if(r.status!=="aberta"||!["tarefa","evento"].includes(r.type)||typeof r.dueAt!=="string")continue;
  const due=Date.parse(r.dueAt);
  if(Number.isFinite(due)&&due<=at+rules.days*86400000)add("cards",r,due<at?"overdue":"dueSoon",r.title,r.dueAt);
 }
 for(const r of list("transactions"))if(r.status==="pendente")add("transactions",r,"pendingTransactions",r.description,r.date||null);
 for(const r of list("work"))if(r.paid===false)add("work",r,"unpaidWork",r.client||"Trabalho a receber",r.date||null);
 for(const r of list("vehicleRecords"))if(["ativo","pendente"].includes(r.status)&&day(r.dueDate)&&r.dueDate<=week)add("vehicleRecords",r,r.dueDate<today?"vehiclesExpired":"vehiclesDueSoon",r.title,r.dueDate);
 for(const r of list("rateObservations"))if(day(r.validUntil)&&r.validUntil<today)add("rateObservations",r,"expiredRates",r.name,r.validUntil);
 const priority={overdue:0,vehiclesExpired:1,dueSoon:2,vehiclesDueSoon:3,pendingTransactions:4,unpaidWork:5,expiredRates:6};
 return out.sort((a,b)=>priority[a.condition]-priority[b.condition]||String(a.when??"").localeCompare(String(b.when??""))||a.id-b.id);
}
const durations=[60,1440,10080];
const validDigest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
export function createAutopilot({store,clock=Date.now,pressure=()=>[]}){
 let config={...defaults,...store.meta("autopilotConfig")};
 let rules=store.meta("autopilotRules");if(!validRules(rules))rules=defaultRules();
 if(typeof config.enabled!=="boolean"||!intervals.includes(config.intervalMinutes))config={...defaults};
 let history=store.meta("autopilotHistory")??[];
 if(!Array.isArray(history))history=[];
 let next=config.enabled?clock():null,lastError=null,deferred=null;
 // Snoozes are intentionally bounded and do not hide changed/resolved records.
 function snoozes(alerts,at){
  const active=new Map(alerts.map(a=>[a.key,a.digest])),raw=store.meta("autopilotSnoozes");
  return (Array.isArray(raw)?raw:[]).filter(r=>r&&typeof r.key==="string"&&validDigest(r.digest)&&active.get(r.key)===r.digest&&Number.isSafeInteger(r.until)&&r.until>at).slice(0,500);
 }
 function alerts(input){
  if(!input||Object.keys(input).sort().join(",")!=="offset,showSnoozed"||!Number.isSafeInteger(input.offset)||input.offset<0||input.offset>1000000||typeof input.showSnoozed!=="boolean")fail(400,"Página de alertas inválida");
  const at=clock(),all=currentAlerts(store.list,at,rules),saved=new Map(snoozes(all,at).map(r=>[r.key,r.until]));
  const items=all.map(a=>({...a,snoozedUntil:saved.has(a.key)?new Date(saved.get(a.key)).toISOString():null}));
  const filtered=input.showSnoozed?items:items.filter(a=>!a.snoozedUntil);
  return {total:all.length,snoozed:saved.size,items:filtered.slice(input.offset,input.offset+25),nextOffset:input.offset+25<filtered.length?input.offset+25:null};
 }
 function review(input){
  if(!input||Object.keys(input).sort().join(",")!=="confirmed,digest,key,minutes"||input.confirmed!==true||typeof input.key!=="string"||!validDigest(input.digest)||![0,...durations].includes(input.minutes))fail(400,"Confirme a revisão do alerta");
  const at=clock(),all=currentAlerts(store.list,at,rules),item=all.find(a=>a.key===input.key);
  if(!item||item.digest!==input.digest)fail(409,"Alerta alterado ou resolvido; atualize a lista");
  const saved=snoozes(currentAlerts(store.list,at,{...defaultRules(),days:30}),at).filter(r=>r.key!==item.key);
  if(input.minutes){if(saved.length>=500)fail(409,"Limite de alertas adiados; reative um primeiro");saved.push({key:item.key,digest:item.digest,until:at+input.minutes*60000});}
  store.setMeta("autopilotSnoozes",saved);
  return {key:item.key,snoozedUntil:input.minutes?new Date(at+input.minutes*60000).toISOString():null};
 }
 function getRules(){return {rules,digest:rulesDigest(rules)};}
 function configureRules(b){
  if(!b||Object.keys(b).sort().join(",")!=="confirmed,digest,rules"||b.confirmed!==true||!validDigest(b.digest)||!validRules(b.rules))fail(400,"Confirme as prioridades e a antecedência");
  if(b.digest!==rulesDigest(rules))fail(409,"Prioridades alteradas; recarregue");
  const nextRules={days:b.rules.days,enabled:Object.fromEntries(conditions.map(c=>[c,b.rules.enabled[c]]))};
  store.setMeta("autopilotRules",nextRules);rules=nextRules;
  // Changes affect current results immediately, without inventing a scheduled execution.
  return getRules();
 }
 function status(){return {enabled:config.enabled,intervalMinutes:config.intervalMinutes,nextAt:next===null?null:new Date(next).toISOString(),history:history.slice(0,30),lastError,deferred};}
 function run(trigger="manual"){
  const at=clock(),report={at:new Date(at).toISOString(),trigger,counts:summarize(store.list,at,rules),rulesDigest:rulesDigest(rules)};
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
 return {status,run,configure,tick,alerts,review,getRules,configureRules};
}
