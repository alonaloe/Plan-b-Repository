import {randomBytes,createHash,timingSafeEqual} from "node:crypto";

export const SCOPE="https://www.googleapis.com/auth/calendar.events.readonly";
const AUTH="https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN="https://oauth2.googleapis.com/token";
const REVOKE="https://oauth2.googleapis.com/revoke";
const EVENTS="https://www.googleapis.com/calendar/v3/calendars/primary/events";
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const clean=(x,max)=>typeof x==="string"?x.slice(0,max):"";
const random=()=>randomBytes(32).toString("base64url");
const hash=x=>createHash("sha256").update(x).digest("base64url");
const matches=(a,b)=>typeof a==="string"&&a.length===b.length&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function timestamp(x){return typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x));}
function day(x){return typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;}
export function normalizeEvent(e){
 if(!e||typeof e.id!=="string"||!e.id||e.id.length>1024||e.status==="cancelled")return null;
 const allDay=day(e.start?.date),start=allDay?e.start.date:e.start?.dateTime,end=allDay?e.end?.date:e.end?.dateTime;
 if(!(allDay?day(end):timestamp(start)&&timestamp(end))||Date.parse(end)<Date.parse(start))return null;
 return {key:hash(JSON.stringify([e.id,clean(e.iCalUID,1024),clean(e.organizer?.email,500)])),title:clean(e.summary,300).trim()||"Evento sem título",start,end,allDay,location:clean(e.location,500)};
}
async function boundedJson(response){
 if(!response.ok){await response.body?.cancel().catch(()=>{});fail(response.status===401?401:503,"Google recusou a consulta ou está indisponível.");}
 const reader=response.body?.getReader();if(!reader)fail(503,"Resposta Google vazia.");
 let n=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>2*1024*1024){await reader.cancel();fail(503,"Resposta Google muito grande.");}chunks.push(Buffer.from(value));}}
 finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{fail(503,"Resposta Google inválida.");}
}
export function createGoogleCalendar({fetchImpl=fetch,clock=Date.now}={}){
 let pending=null,session=null,events=new Map(),epoch=0,busy=false,hasMore=false,lastRead=null,controller=new AbortController();
 const clear=()=>{controller.abort();controller=new AbortController();epoch++;pending=null;session=null;events.clear();hasMore=false;lastRead=null;};
 const expire=()=>{if(pending&&pending.until<=clock())pending=null;if(session&&session.until<=clock()){session=null;events.clear();lastRead=null;hasMore=false;epoch++;}};
 const status=()=>{expire();return {connected:!!session,pending:!!pending,expiresAt:session?new Date(session.until).toISOString():null,lastRead,hasMore,busy};};
 async function request(url,options){
  try{return await fetchImpl(url,{...options,redirect:"error",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});}catch{fail(503,"Não foi possível conectar ao Google. Confira a internet.");}
 }
 function begin(credentials,origin){
  expire();if(busy||session)fail(409,"Desconecte a sessão atual antes de iniciar outra.");
  const installed=credentials?.installed,id=installed?.client_id,secret=installed?.client_secret;
  if(typeof id!=="string"||id.length>300||!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(id)||typeof secret!=="string"||!secret||secret.length>300||!/^[A-Za-z0-9._-]+$/.test(secret))fail(400,"Use o JSON de credenciais OAuth do tipo Aplicativo para computador.");
  const redirect=origin+"/oauth/google/callback";
  if(!/^http:\/\/127\.0\.0\.1:\d+\/oauth\/google\/callback$/.test(redirect))fail(400,"Retorno local inválido.");
  const state=random(),verifier=random();pending={id,secret,state,verifier,redirect,until:clock()+300000};
  const url=new URL(AUTH);url.search=new URLSearchParams({client_id:id,redirect_uri:redirect,response_type:"code",scope:SCOPE,state,code_challenge:hash(verifier),code_challenge_method:"S256",access_type:"online",prompt:"select_account"});
  return {url:url.href,expiresIn:300};
 }
 async function callback(query){
  expire();if(!pending||query.getAll("state").length!==1||!matches(query.get("state"),pending.state))fail(400,"Autorização inválida ou expirada. Inicie novamente no Plan-B.");
  const p=pending;pending=null;
  if(query.has("error"))fail(400,"Autorização Google cancelada ou recusada.");
  const code=query.get("code");if(query.getAll("code").length!==1||!code||code.length>4096)fail(400,"Código Google inválido.");
  const at=epoch;busy=true;
  try{
   const data=await boundedJson(await request(TOKEN,{method:"POST",body:new URLSearchParams({client_id:p.id,client_secret:p.secret,code,code_verifier:p.verifier,redirect_uri:p.redirect,grant_type:"authorization_code"})}));
   if(at!==epoch)fail(409,"Conexão cancelada.");
   if(typeof data.access_token!=="string"||!data.access_token||data.access_token.length>8192||/[\r\n]/.test(data.access_token)||String(data.token_type).toLowerCase()!=="bearer"||!Number.isFinite(data.expires_in)||data.expires_in<=0||typeof data.scope!=="string"||data.scope.trim()!==SCOPE)fail(503,"Google não retornou uma sessão exclusiva de leitura da agenda.");
   session={token:data.access_token,until:clock()+Math.min(data.expires_in,3600)*1000};
   return true;
  }finally{busy=false;}
 }
 async function list(){
  expire();if(!session)fail(401,"Conecte o Google Agenda novamente.");if(busy)fail(409,"Consulta Google em andamento.");
  const current=session,at=epoch;busy=true;
  try{
   const start=new Date(clock()),end=new Date(start.getTime()+30*86400000);
   const url=new URL(EVENTS);url.search=new URLSearchParams({timeMin:start.toISOString(),timeMax:end.toISOString(),singleEvents:"true",orderBy:"startTime",maxResults:"250",fields:"nextPageToken,items(id,iCalUID,organizer(email),summary,start,end,status,location)"});
   const data=await boundedJson(await request(url,{headers:{Authorization:"Bearer "+current.token}}));
   if(at!==epoch||current.until<=clock())fail(401,"Sessão finalizada. Conecte novamente.");
   if(!Array.isArray(data.items))fail(503,"Lista de eventos Google inválida.");
   events=new Map(data.items.slice(0,250).map(normalizeEvent).filter(Boolean).map(e=>[e.key,e]));hasMore=!!data.nextPageToken||data.items.length>250;lastRead=new Date(clock()).toISOString();
   return {events:[...events.values()],hasMore,lastRead};
  }catch(e){if(e.status===401&&at===epoch)clear();throw e;}finally{busy=false;}
 }
 function selected(key){expire();if(!session)fail(401,"Conecte novamente para importar.");return events.get(key)||fail(404,"Evento não está na última consulta.");}
 async function disconnect(){
  const token=session?.token;clear();if(!token)return {revoked:null};
  try{const r=await request(REVOKE,{method:"POST",body:new URLSearchParams({token})});await r.body?.cancel().catch(()=>{});return {revoked:r.ok};}catch{return {revoked:false};}
 }
 return {status,begin,callback,list,selected,disconnect,clear};
}

// Offline import of a conservative subset of calendar files. No URL, alarm,
// attachment, recurrence expansion or timezone guessing is executed.
export function parseCalendarFile(raw){
 if(typeof raw!=="string"||!raw.trim()||Buffer.byteLength(raw,"utf8")>2*1024*1024)fail(400,"Arquivo de calendário vazio ou maior que 2 MiB");
 const lines=raw.replace(/^\uFEFF/,"").replace(/\r\n/g,"\n").replace(/\r/g,"\n").replace(/\n[ \t]/g,"").split("\n").filter(Boolean);
 if(lines[0]?.toUpperCase()!=="BEGIN:VCALENDAR"||lines.at(-1)?.toUpperCase()!=="END:VCALENDAR")fail(400,"Arquivo VCALENDAR inválido");
 const stack=[],events=[];let current=null,skipped=0,unsupported=0,total=0;
 const unescape=s=>s.replace(/\\([nN,;\\])/g,(_,c)=>/n/i.test(c)?"\n":c);
 function dt(p){
  if(!p)return null;
  const {key,value}=p;
  if(key==="DTSTART;VALUE=DATE"||key==="DTEND;VALUE=DATE"){
   if(!/^\d{8}$/.test(value))return null;
   const v=value.slice(0,4)+"-"+value.slice(4,6)+"-"+value.slice(6);return day(v)?{value:v,allDay:true}:null;
  }
  if(!["DTSTART","DTEND"].includes(key)||!/^\d{8}T\d{6}Z$/.test(value))return null;
  const iso=value.slice(0,4)+"-"+value.slice(4,6)+"-"+value.slice(6,8)+"T"+value.slice(9,11)+":"+value.slice(11,13)+":"+value.slice(13,15)+"Z";
  if(!timestamp(iso)||new Date(iso).toISOString().slice(0,19)!==iso.slice(0,19))return null;
  return {value:iso,allDay:false};
 }
 function finish(){
  total++;if(total>1000)fail(400,"Máximo de 1000 eventos por arquivo");
  if(current.unsupported){unsupported++;return;}
  const p=current.props,start=dt(p.DTSTART),end=dt(p.DTEND),uid=p.UID?.value;
  if(!uid||uid.length>1024||!start||!end||start.allDay!==end.allDay||Date.parse(end.value)<=Date.parse(start.value)||p.STATUS?.value.toUpperCase()==="CANCELLED"){skipped++;return;}
  const title=unescape(p.SUMMARY?.value??"").trim().slice(0,300)||"Evento sem título",location=unescape(p.LOCATION?.value??"").slice(0,500);
  events.push({key:hash(uid),title,location,start:start.value,end:end.value,allDay:start.allDay});
 }
 for(const line of lines){
  if(line.length>65536)fail(400,"Linha de calendário muito longa");
  const match=/^(BEGIN|END):([A-Z0-9-]+)$/i.exec(line);
  if(match){
   const action=match[1].toUpperCase(),kind=match[2].toUpperCase();
   if(action==="BEGIN"){
    if(stack.length>=10||kind==="VCALENDAR"&&stack.length||kind==="VEVENT"&&stack.join("/")!=="VCALENDAR")fail(400,"Estrutura de calendário inválida");
    stack.push(kind);if(kind==="VEVENT")current={props:Object.create(null),unsupported:false};
   }else{
    if(stack.pop()!==kind)fail(400,"Estrutura de calendário inválida");
    if(kind==="VEVENT"){finish();current=null;}
   }continue;
  }
  if(stack.join("/")!=="VCALENDAR/VEVENT"||!current)continue;
  const at=line.indexOf(":");if(at<1){current.unsupported=true;continue;}
  const key=line.slice(0,at).toUpperCase(),name=key.split(";")[0],value=line.slice(at+1);
  if(["RRULE","RDATE","EXDATE","RECURRENCE-ID","DURATION"].includes(name)){current.unsupported=true;continue;}
  if(!["UID","DTSTART","DTEND","SUMMARY","LOCATION","STATUS"].includes(name))continue;
  if(current.props[name]){current.unsupported=true;continue;}
  if((name==="DTSTART"||name==="DTEND")&&!dt({key,value})){current.unsupported=true;continue;}
  current.props[name]={key,value};
 }
 if(stack.length||current)fail(400,"Calendário não encerrado");
 if(!total)fail(400,"Nenhum evento encontrado");
 return {events,total,skipped,unsupported};
}
