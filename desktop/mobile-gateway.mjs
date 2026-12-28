// Capture bridge; workspace access requires a separate, explicit permission and exact route allowlist.
import {workspaceRoute,workspaceAsset,serveWorkspace,proxyWorkspace} from "./mobile-workspace.mjs";
import {createServer} from "node:http";
import {randomBytes,createHash,randomUUID,timingSafeEqual} from "node:crypto";
import {readFileSync,existsSync} from "node:fs";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {join} from "node:path";
import {saveCapture,normalizeCapture,saveDocumentCapture} from "./quick-capture.mjs";
import {mobileCapabilities,MOBILE_CAPABILITY_SCHEMA} from "./mobile-capabilities.mjs";
import {LINK_LIFETIME_MS} from "./mobile-links.mjs";
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const hash=s=>createHash("sha256").update(s).digest("hex");
const token=()=>randomBytes(32).toString("base64url");
const same=(a,b)=>typeof a==="string"&&typeof b==="string"&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const equalHash=(a,b)=>same(hash(a),b);
const mime={html:"text/html; charset=utf-8",js:"text/javascript; charset=utf-8",css:"text/css; charset=utf-8",webmanifest:"application/manifest+json",png:"image/png"};
const files={"/":["mobile/index.html","html"],"/app.js":["mobile/app.js","js"],"/device-install.js":["mobile/device-install.js","js"],"/mobile-capabilities.js":["mobile/mobile-capabilities.js","js"],"/connection-test.js":["mobile/connection-test.js","js"],"/pairing.js":["mobile/pairing.js","js"],"/queue.js":["mobile/queue.js","js"],"/document-queue.js":["mobile/document-queue.js","js"],"/speech.js":["mobile/speech.js","js"],"/history.js":["mobile/history.js","js"],"/sw.js":["mobile/sw.js","js"],"/style.css":["mobile/style.css","css"],"/manifest.webmanifest":["mobile/manifest.webmanifest","webmanifest"],"/icon-192.png":["icon-192.png","png"],"/icon-512.png":["icon-512.png","png"]};
export function validateMobileOrigin(raw){
 if(raw==="")return null;
 if(typeof raw!=="string"||raw.length>250)fail(400,"Informe a URL HTTPS privada do Tailscale");
 let u;try{u=new URL(raw);}catch{fail(400,"URL inválida");}
 if(u.protocol!=="https:"||!u.hostname.endsWith(".ts.net")||u.port||u.username||u.password||u.pathname!=="/"||u.search||u.hash)fail(400,"Use somente a origem HTTPS privada .ts.net, sem caminho");
 return u.origin;
}
// Read-only inspection of the local Tailscale daemon. Unknown configurations fail closed.
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const empty=v=>v==null||(object(v)&&Object.keys(v).length===0);
const result=(state,extra={})=>({state,...extra});
export function classifyPrivateBridge(status,serve,port=4190){
 if(!Number.isSafeInteger(port)||port<1024||port>65535||port===4187)return result("invalid-port");
 if(!object(status)||status.BackendState!=="Running"||!object(status.Self)||status.Self.Online===false)return result("not-connected");
 const host=typeof status.Self.DNSName==="string"?status.Self.DNSName.replace(/\.$/,"").toLowerCase():"";
 if(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+ts\.net$/.test(host)||host.length>240)return result("not-connected");
 const origin="https://"+host,target="http://127.0.0.1:"+port,key=host+":443";
 if(serve!==null&&!object(serve))return result("unverified");
 const c=serve??{};
 if(!empty(c.AllowFunnel)&&(!object(c.AllowFunnel)||Object.values(c.AllowFunnel).some(v=>v!==false)))return result("public-funnel");
 if(Object.keys(c).some(k=>!["TCP","Web","AllowFunnel","Foreground","Services"].includes(k))||!empty(c.Foreground)||!empty(c.Services))return result("unverified");
 if((c.TCP!=null&&!object(c.TCP))||(c.Web!=null&&!object(c.Web)))return result("unverified");
 // Only suggest configuration when there is no existing Serve mapping to disturb.
 if(empty(c.TCP)&&empty(c.Web))return result("not-configured",{origin,command:"tailscale serve --bg --https=443 "+target});
 const tcp=c.TCP?.["443"],web=c.Web?.[key],handler=web?.Handlers?.["/"];
 if(!object(tcp)||tcp.HTTPS!==true||Object.keys(tcp).some(k=>k!=="HTTPS")||
    !object(web)||Object.keys(web).some(k=>k!=="Handlers")||!object(web.Handlers)||
    Object.keys(web.Handlers).length!==1||!object(handler)||handler.Proxy!==target||
    Object.keys(handler).some(k=>k!=="Proxy")||Object.keys(c.TCP).length!==1||Object.keys(c.Web).length!==1)return result("conflict");
 return result("ready",{origin});
}
const runFile=promisify(execFile);
async function runTailscale(args){
 const roots=process.platform==="win32"?[process.env.ProgramFiles,process.env["ProgramFiles(x86)"],"C:\\Program Files"].filter(Boolean).map(p=>join(p,"Tailscale","tailscale.exe")):["/usr/bin/tailscale","/usr/local/bin/tailscale"];
 const exe=roots.find(p=>existsSync(p));
 if(!exe)throw Object.assign(Error("Tailscale ausente"),{code:"ENOENT"});
 const {stdout}=await runFile(exe,args,{encoding:"utf8",windowsHide:true,timeout:args[0]==="serve"&&args[1]==="--bg"?30000:5000,maxBuffer:1024*1024});
 return stdout;
}
export function createTailscaleProbe({run=runTailscale}={}){
 return async port=>{
  try{
   const status=JSON.parse(await run(["status","--json"]));
   if(status?.BackendState!=="Running")return result("not-connected");
   const serve=JSON.parse(await run(["serve","status","--json"]));
   return classifyPrivateBridge(status,serve,port);
  }catch(e){return result(e?.code==="ENOENT"?"not-installed":"unverified");}
 };
}
// Only configure the fixed capture route when the latest inspection finds no mapping.
export function createTailscaleSetup({run=runTailscale}={}){
 const probe=createTailscaleProbe({run});
 return async (port,allowed=()=>true)=>{
  const before=await probe(port);
  if(!allowed())fail(409,"Configuração cancelada");
  if(before.state!=="not-configured")return before;
  const target="http://127.0.0.1:"+port;
  try{await run(["serve","--bg","--https=443",target]);}catch{
   // The CLI may have applied the change before returning an error. Inspect again.
  }
  if(!allowed())fail(409,"Configuração cancelada; verifique Serve antes de reativar");
  const after=await probe(port);
  if(!allowed())fail(409,"Configuração cancelada");
  if(after.state==="ready"&&after.origin!==before.origin)return result("changed");
  return after.state==="not-configured"?{...after,state:"setup-failed"}:after;
 };
}
async function body(req,max){
 if(!String(req.headers["content-type"]).toLowerCase().startsWith("application/json"))fail(415,"JSON obrigatório");
 const declared=Number(req.headers["content-length"]);if(Number.isFinite(declared)&&declared>max)fail(413,"Pedido muito grande");
 let n=0;const parts=[];for await(const c of req){n+=c.length;if(n>max)fail(413,"Pedido muito grande");parts.push(c);}
 try{return JSON.parse(Buffer.concat(parts).toString("utf8"));}catch{fail(400,"JSON inválido");}
}
function json(res,v,status=200){res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});res.end(JSON.stringify(v));}
export function createMobileGateway({store,distDir,port=4190,clock=Date.now,chat,searchMemory,transcribe,alerts,privateProbe=createTailscaleProbe(),privateSetup=createTailscaleSetup(),verifyIntervalMs=10000,linkRegistry,workspaceOrigin,workspaceAuthorized=()=>true}){
 let verification=null,verifyTimer=null,verifyFailure=null,verifyEpoch=0,setupTask=null;
 let server=null,starting=null,localOrigin=null,externalOrigin=null,pair=null,devices=new Map(),failures=[],inflight=0;
 let saved=[],registryError=false;
 if(linkRegistry){try{saved=linkRegistry.read();}catch{registryError=true;}}
 function commitSaved(rows){
  if(!linkRegistry||registryError)fail(503,"Armazenamento de vínculos indisponível");
  try{linkRegistry.write(rows);saved=rows;}catch{registryError=true;fail(503,"Não foi possível gravar os vínculos; confira o armazenamento antes de retomar");}
 }
 const liveSaved=()=>saved.filter(r=>r.createdAt<=clock()&&r.expiresAt>clock());
 const savedView=r=>({id:r.id,name:r.name,createdAt:new Date(r.createdAt).toISOString(),lastSeen:null,lastContact:null,chatModel:null,memoryAllowed:false,voiceAllowed:false,archiveReadAllowed:false,alertsAllowed:false,persistent:true,expiresAt:new Date(r.expiresAt).toISOString(),active:false});
 const status=()=>({enabled:!!localOrigin,localUrl:localOrigin,phoneUrl:externalOrigin??localOrigin,privateNetwork:!!externalOrigin,verification:verification?"verified":externalOrigin?"manual":null,verifyFailure,pairExpiresAt:pair&&pair.until>clock()?new Date(pair.until).toISOString():null,
   persistence:linkRegistry?(registryError?"unavailable":"available"):"unavailable",
   devices:[...[...devices.values()].filter(d=>!d.persistent||d.expiresAt>clock()).map(({id,name,createdAt,lastSeen,lastContact,chatModel,memoryAllowed,voiceAllowed,archiveReadAllowed,alertsAllowed,workspaceAllowed,persistent,expiresAt})=>({id,name,createdAt,lastSeen,lastContact,chatModel,memoryAllowed,voiceAllowed,archiveReadAllowed,alertsAllowed,...(workspaceAllowed?{workspaceAllowed:true}:{}),persistent:!!persistent,expiresAt:persistent?new Date(expiresAt).toISOString():null,active:!persistent||!registryError})),...liveSaved().filter(r=>!devices.has(r.id)).map(savedView)]});
 function liveDevice(r){
  return {...r,createdAt:new Date(r.createdAt).toISOString(),lastSeen:null,lastContact:null,requests:[],chatModel:null,memoryAllowed:false,voiceAllowed:false,archiveReadAllowed:false,alertsAllowed:false,chatRequests:[],chatController:null,archiveRefs:new Map(),archiveUntil:0,persistent:true};
 }
 function pruneDevices(){for(const [id,d] of devices)if(d.persistent&&d.expiresAt<=clock()){devices.delete(id);d.chatController?.abort();}}
 function onVerifiedOrigin(req){return !!verification&&verification.origin===externalOrigin&&req.headers.origin===externalOrigin&&req.headers.host===new URL(externalOrigin).host;}
 function issue(chatModel=null,memoryAllowed=false,voiceAllowed=false,archiveReadAllowed=false,alertsAllowed=false,remember=false,workspaceAllowed=false,workspaceOwnerCookie=""){
  if(typeof workspaceAllowed!=="boolean"||workspaceAllowed&&(!verification||!workspaceOrigin||remember))fail(400,"Painel compartilhado exige ponte HTTPS verificada e vínculo temporário explícito");
  if(typeof remember!=="boolean")fail(400,"Confirme a continuidade do vínculo");
  if(remember&&(!verification||!linkRegistry||registryError||chatModel||memoryAllowed||voiceAllowed||archiveReadAllowed||alertsAllowed))fail(400,"Vínculo de sete dias exige ponte verificada e somente captura/documentos");
  if(typeof alertsAllowed!=="boolean"||alertsAllowed&&!alerts)fail(400,"Permissão de alertas inválida");
  if(typeof archiveReadAllowed!=="boolean")fail(400,"Permissão de arquivo inválida");
  if(typeof voiceAllowed!=="boolean"||voiceAllowed&&(!chatModel||!transcribe))fail(400,"Confirme modelo e transcrição de voz");
  if(typeof memoryAllowed!=="boolean"||memoryAllowed&&(!chatModel||!searchMemory))fail(400,"Confirme modelo e acesso à memória");
  if(chatModel!==null&&(typeof chatModel!=="string"||!chat||!chatModel.length||chatModel.length>128))fail(400,"Modelo local inválido");
  if(!localOrigin)fail(409,"Inicie a ponte primeiro");
  pruneDevices();if(new Set([...devices.keys(),...liveSaved().map(r=>r.id)]).size>=8)fail(409,"Revogue um dispositivo antes de parear outro");
  const code=randomBytes(16).toString("base64url");pair={hash:hash(code),until:clock()+600000,chatModel,memoryAllowed,voiceAllowed,archiveReadAllowed,alertsAllowed,remember,workspaceAllowed,workspaceOwnerCookie};failures=[];
  // Fragment is not transmitted in HTTP requests, and the code stays single-use.
  const pairingUrl=new URL(externalOrigin??localOrigin);pairingUrl.hash="pair="+code;
  return {code,pairingUrl:pairingUrl.href,expiresAt:new Date(pair.until).toISOString(),chatModel,memoryAllowed,voiceAllowed,archiveReadAllowed,alertsAllowed,remember,...(workspaceAllowed?{workspaceAllowed:true}:{})};
 }
 function revoke(id){
  const d=devices.get(id),stored=saved.some(r=>r.id===id);
  if(!d&&!stored)fail(404,"Dispositivo não encontrado");
  // Durable revocation must be saved before reporting success.
  if(stored){try{commitSaved(saved.filter(r=>r.id!==id));}catch(e){devices.delete(id);d?.chatController?.abort();throw e;}}
  devices.delete(id);d?.chatController?.abort();return status();
 }
 function auth(req){
  const h=req.headers.authorization;if(typeof h!=="string"||!/^Bearer [A-Za-z0-9_-]{43}$/.test(h))fail(401,"Pareie novamente");
  pruneDevices();const secret=h.slice(7),device=[...devices.values()].find(d=>equalHash(secret,d.hash));
  if(!device||device.persistent&&(!onVerifiedOrigin(req)||registryError||device.origin!==externalOrigin||device.port!==port))fail(401,"Sessão expirada ou revogada. Pareie novamente.");
  return device;
 }
 async function handle(req,res){
  try{
   res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("X-Frame-Options","DENY");res.setHeader("Referrer-Policy","no-referrer");
   res.setHeader("Content-Security-Policy","default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
   res.setHeader("Permissions-Policy","microphone=(self), camera=(), geolocation=()");
   if(!localOrigin||![new URL(localOrigin).host,externalOrigin&&new URL(externalOrigin).host].includes(req.headers.host))fail(403,"Host não autorizado");
   const u=new URL(req.url,localOrigin);if(u.origin!==localOrigin)fail(404,"Rota inválida");
   if(req.headers["sec-fetch-site"]==="cross-site")fail(403,"Origem não autorizada");
   // Only a verified, private route may carry an authenticated full workspace.
   const verifiedHost=()=>!!verification&&verification.origin===externalOrigin&&req.headers.host===new URL(externalOrigin).host;
   const sessionId=(req.headers.cookie??"").split(";").map(x=>x.trim()).find(x=>x.startsWith("__Host-pbworkspace="))?.slice(19);
   const sessionDevice=()=>verifiedHost()&&sessionId&&/^[A-Za-z0-9_-]{43}$/.test(sessionId)?[...devices.values()].find(d=>d.workspaceAllowed&&workspaceAuthorized(d.workspaceOwnerCookie)&&d.workspaceUntil>clock()&&d.workspaceHash&&equalHash(sessionId,d.workspaceHash)):null;
   if(req.method==="GET"&&u.pathname==="/workspace"&&!u.search){
    if(!verifiedHost())fail(403,"Use a ponte HTTPS privada verificada");
    let d=sessionDevice();
    if(req.headers.authorization){
     d=auth(req);if(!d.workspaceAllowed||!workspaceAuthorized(d.workspaceOwnerCookie))fail(403,"Autorize o painel compartilhado no PC e pareie novamente");
     const secret=token();d.workspaceHash=hash(secret);d.workspaceUntil=clock()+8*3600000;
     res.setHeader("Set-Cookie","__Host-pbworkspace="+secret+"; Path=/; Secure; HttpOnly; SameSite=Strict");
    }
    if(!d)fail(401,"Abra o painel pelo aplicativo Android vinculado");
    return serveWorkspace(distDir,res,u.pathname);
   }
   if(req.method==="GET"&&u.pathname==="/workspace-thread"&&!u.search){
    if(!verifiedHost())fail(403,"Use a ponte HTTPS privada verificada");
    const d=auth(req);
    if(!d.workspaceAllowed||!workspaceAuthorized(d.workspaceOwnerCookie))fail(403,"Vínculo de painel indisponível");
    return await proxyWorkspace(workspaceOrigin(),req,res,new URL("/api/chatgpt-continuity",localOrigin),()=>verifiedHost()&&devices.get(d.id)===d&&workspaceAuthorized(d.workspaceOwnerCookie),d.workspaceOwnerCookie);
   }
   if(req.method==="GET"&&workspaceAsset(u.pathname)&&!u.search){
    if(!sessionDevice())fail(404,"Rota inválida");
    return serveWorkspace(distDir,res,u.pathname);
   }
   if(u.pathname.startsWith("/api/")&&sessionDevice()){
    const d=sessionDevice();
    if(req.headers.origin&&req.headers.origin!==externalOrigin||!["GET","HEAD"].includes(req.method)&&req.headers.origin!==externalOrigin)fail(403,"Origem não autorizada");
    if(!workspaceRoute(req.method,u))fail(403,"Recurso reservado ao PC nesta versão");
    return await proxyWorkspace(workspaceOrigin(),req,res,u,()=>sessionDevice()===d,d.workspaceOwnerCookie);
   }
   if(u.search)fail(404,"Rota inválida");
   if(req.method==="GET"&&Object.hasOwn(files,u.pathname)){
    const [path,type]=files[u.pathname];const bytes=readFileSync(join(distDir,path));
    res.writeHead(200,{"content-type":mime[type],"cache-control":"no-cache"});return res.end(bytes);
   }
   if(req.method!=="POST"||!["/pair","/capture","/document","/check","/chat","/memory-search","/memory-chat","/transcribe","/archive-chat","/archive-search","/archive-read","/alerts"].includes(u.pathname))fail(404,"Somente captura móvel");
   if(![localOrigin,externalOrigin].filter(Boolean).includes(req.headers.origin))fail(403,"Origem não autorizada");
   if(u.pathname==="/pair"){
    const now=clock();failures=failures.filter(t=>t>now-60000);if(failures.length>=8)fail(429,"Aguarde um minuto");
    if(inflight>=3)fail(429,"Tente novamente");inflight++;
    try{
     const b=await body(req,2048);
     // Code consumption is synchronous; concurrent requests cannot reuse it.
     if(!pair||pair.until<=clock()||typeof b?.code!=="string"||!(/^[A-Za-z0-9_-]{22}$/).test(b.code)||!equalHash(b.code,pair.hash)){failures.push(clock());fail(401,"Código inválido ou vencido");}
     pruneDevices();if(typeof b.name!=="string"||!b.name.trim()||b.name.length>60||new Set([...devices.keys(),...liveSaved().map(r=>r.id)]).size>=8)fail(400,"Nome do dispositivo inválido ou limite atingido");
     const {chatModel,memoryAllowed,voiceAllowed,archiveReadAllowed,alertsAllowed,remember,workspaceAllowed,workspaceOwnerCookie}=pair;
     if((remember||workspaceAllowed)&&!onVerifiedOrigin(req))fail(403,"Use o endereço HTTPS privado verificado para vincular por sete dias");
     pair=null;failures=[];const key=token(),id=randomUUID(),created=clock(),createdAt=new Date(created).toISOString();
     if(remember){
      const record={id,name:b.name.trim(),hash:hash(key),createdAt:created,expiresAt:created+LINK_LIFETIME_MS,origin:externalOrigin,port};
      commitSaved([...liveSaved(),record]);devices.set(id,liveDevice(record));
     }else devices.set(id,{id,name:b.name.trim(),hash:hash(key),createdAt,lastSeen:null,lastContact:null,requests:[],chatModel,memoryAllowed,voiceAllowed,archiveReadAllowed,alertsAllowed,workspaceAllowed,workspaceOwnerCookie,chatRequests:[],chatController:null,archiveRefs:new Map(),archiveUntil:0});
     return json(res,{token:key,instance:store.meta("instance"),deviceId:id,...(chatModel?{chatModel}:{ }),...(memoryAllowed?{memoryAllowed:true}:{}),...(voiceAllowed?{voiceAllowed:true}:{}),...(archiveReadAllowed?{archiveReadAllowed:true}:{}),...(alertsAllowed?{alertsAllowed:true}:{}),...(workspaceAllowed?{workspaceAllowed:true}:{}),...(remember?{persistent:true,expiresAt:new Date(created+LINK_LIFETIME_MS).toISOString()}: {})},201);
    }finally{inflight--;}
   }
   const device=auth(req),now=clock();device.requests=device.requests.filter(t=>t>now-60000);
   if(device.requests.length>=30||inflight>=3)fail(429,"Aguarde antes de reenviar");
   device.requests.push(now);inflight++;
   try{
    const b=await body(req,["/check","/archive-search","/archive-read","/alerts"].includes(u.pathname)?2048:u.pathname==="/archive-chat"?2*1024*1024:["/chat","/memory-chat","/memory-search"].includes(u.pathname)?65536:8*1024*1024);
    if(devices.get(device.id)!==device||!localOrigin||device.persistent&&(registryError||device.expiresAt<=clock()||!onVerifiedOrigin(req)))fail(401,"Dispositivo revogado");
    if(u.pathname==="/document"){
     if(!b||typeof b!=="object"||Array.isArray(b)||!["document,instance","document,instance,requestId"].includes(Object.keys(b).sort().join(","))||b.instance!==store.meta("instance")||Object.hasOwn(b,"requestId")&&(typeof b.requestId!=="string"||!/^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(b.requestId)))fail(400,"Computador ou pedido inválido");
     saveDocumentCapture(store,b.document);
     device.lastSeen=new Date(clock()).toISOString();device.lastContact=device.lastSeen;
     // Uniform minimal receipt: do not disclose existing card ids, notes or duplicate status.
     return json(res,{instance:store.meta("instance"),saved:true,...(b.requestId?{requestId:b.requestId}:{})});
    }
    if(u.pathname==="/check"){
     if(!b||typeof b!=="object"||Array.isArray(b))fail(400,"Verificação inválida");
     const keys=Object.keys(b);
     if(keys.length&&(keys.length!==1||keys[0]!=="capabilities"||b.capabilities!==MOBILE_CAPABILITY_SCHEMA))fail(400,"Verificação sem dados ou versão de capacidades inválida");
     device.lastContact=new Date(clock()).toISOString();
     return json(res,{connected:true,instance:store.meta("instance"),...(keys.length?{capabilities:mobileCapabilities(device)}:{})});
    }
    if(u.pathname==="/alerts"){
     if(!device.alertsAllowed||!alerts)fail(403,"Pendências não autorizadas para este dispositivo");
     if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).sort().join(",")!=="instance,offset"||b.instance!==store.meta("instance"))fail(400,"Computador ou pedido inválido");
     const result=alerts({offset:b.offset,showSnoozed:false});
     device.lastContact=new Date(clock()).toISOString();
     return json(res,{instance:store.meta("instance"),total:result.total,snoozed:result.snoozed,nextOffset:result.nextOffset,items:result.items.map(({kind,id,condition,title,when})=>({kind,id,condition,title,when}))});
    }
    if(u.pathname==="/archive-search"||u.pathname==="/archive-read"){
     if(!device.archiveReadAllowed)fail(403,"Leitura de conversas não autorizada");
     if(!b||typeof b!=="object"||Array.isArray(b)||b.instance!==store.meta("instance"))fail(400,"Computador ou pedido inválido");
     if(u.pathname==="/archive-search"){
      if(Object.keys(b).length!==2||typeof b.query!=="string"||b.query.length>200||b.query.trim().length===1)fail(400,"Informe dois caracteres ou deixe vazio");
      const items=store.searchConversations(b.query.trim()).slice(0,10).map(r=>{
       const record=store.get("conversationArchives",r.id);return {...r,digest:hash(record.text)};
      });
      device.archiveRefs=new Map(items.map(r=>[r.id,r.digest]));device.archiveUntil=now+600000;device.lastContact=new Date(clock()).toISOString();
      return json(res,{instance:store.meta("instance"),items});
     }
     if(Object.keys(b).length!==3||!Number.isSafeInteger(b.id)||b.id<1||typeof b.digest!=="string"||!(/^[a-f0-9]{64}$/).test(b.digest))fail(400,"Referência inválida");
     if(device.archiveUntil<=now||device.archiveRefs.get(b.id)!==b.digest)fail(409,"Pesquise novamente antes de abrir");
     const record=store.get("conversationArchives",b.id);
     if(!record||hash(record.text)!==b.digest)fail(409,"Conversa alterada ou apagada; pesquise novamente");
     device.lastContact=new Date(clock()).toISOString();
     return json(res,{instance:store.meta("instance"),id:record.id,title:record.title,source:record.source,createdAt:record.createdAt,text:record.text,digest:b.digest});
    }
    if(u.pathname==="/archive-chat"){
     if(!device.chatModel)fail(403,"Dispositivo sem permissão de conversa");
     if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).length!==2||b.instance!==store.meta("instance")||!Array.isArray(b.turns)||b.turns.length<1||b.turns.length>5)fail(400,"Lote de diálogos inválido");
     const records=b.turns.map(t=>{
      if(!t||typeof t!=="object"||Array.isArray(t)||Object.keys(t).length!==5||typeof t.question!=="string"||!t.question.trim()||t.question.length>4000||typeof t.text!=="string"||!t.text.trim()||t.text.length>20000||typeof t.model!=="string"||!t.model.trim()||t.model.length>160||typeof t.at!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(t.at)||!Number.isFinite(Date.parse(t.at))||!Array.isArray(t.sources)||t.sources.length>5||!t.sources.every(x=>typeof x==="string"&&x.length<=3000))fail(400,"Diálogo inválido");
      const text=JSON.stringify({data:t.at,modelo:t.model,pergunta:t.question,resposta:t.text,fontes:t.sources},null,2);
      return {title:"Diálogo móvel — "+t.question.trim().slice(0,170),source:"Plan-B celular (histórico informado)",text};
     });
     const receipts=store.transaction(()=>records.map(r=>{const result=store.importConversation(r);return {digest:hash(r.text),id:result.id,duplicate:result.duplicate};}));
     device.lastContact=new Date(clock()).toISOString();
     return json(res,{instance:store.meta("instance"),receipts});
    }
    if(u.pathname==="/memory-search"){
     if(!device.memoryAllowed||!searchMemory)fail(403,"Acesso à memória não autorizado");
     if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["query","instance","includeArchives"].includes(k))||b.instance!==store.meta("instance")||typeof b.query!=="string"||b.query.trim().length<2||b.query.length>200)fail(400,"Pesquisa inválida ou computador diferente");
     if(b.includeArchives!==undefined&&typeof b.includeArchives!=="boolean")fail(400,"Filtro de conversas inválido");
     if(b.includeArchives&&!device.archiveReadAllowed)fail(403,"Leitura de conversas não autorizada");
     const items=searchMemory(b.query.trim(),b.includeArchives===true);device.lastContact=new Date(clock()).toISOString();
     return json(res,{instance:store.meta("instance"),items});
    }
    if(u.pathname==="/transcribe"){
     if(!device.voiceAllowed||!transcribe)fail(403,"Transcrição móvel não autorizada");
     if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["instance","audio","language"].includes(k))||b.instance!==store.meta("instance")||!["auto","pt","en"].includes(b.language)||!b.audio||Object.keys(b.audio).some(k=>!["mime","base64"].includes(k)))fail(400,"Áudio, idioma ou computador inválido");
     const {audio}=normalizeCapture({captureId:randomUUID(),category:"Outro",text:"",audio:b.audio});
     device.chatRequests=device.chatRequests.filter(t=>t>now-60000);
     if(device.chatRequests.length>=5||device.chatController)fail(429,"Aguarde antes de consultar novamente");
     device.chatRequests.push(now);
     const ctl=new AbortController();device.chatController=ctl;
     const cancel=()=>{if(!res.writableEnded)ctl.abort();};res.once("close",cancel);
     try{
      const answer=await transcribe({bytes:audio.bytes,mime:audio.mime,language:b.language},ctl.signal);
      if(res.destroyed)return;
      if(ctl.signal.aborted||devices.get(device.id)!==device||!localOrigin)fail(401,"Dispositivo revogado");
      if(typeof answer?.text!=="string"||!answer.text.trim()||answer.text.length>40000||!Number.isFinite(answer.seconds)||answer.seconds<=0||answer.seconds>180||answer.engine!=="whisper.cpp"||answer.model!=="ggml-base.bin")fail(503,"Transcrição local inválida");
      device.lastContact=new Date(clock()).toISOString();
      return json(res,{instance:store.meta("instance"),text:answer.text,seconds:answer.seconds,engine:answer.engine,model:answer.model});
     }catch(e){if(res.destroyed)return;if(ctl.signal.aborted||devices.get(device.id)!==device)fail(401,"Dispositivo revogado");throw e;}finally{res.off("close",cancel);device.chatController=null;}
    }
    if(u.pathname==="/chat"||u.pathname==="/memory-chat"){
     const withMemory=u.pathname==="/memory-chat";
     if(withMemory&&!device.memoryAllowed)fail(403,"Acesso à memória não autorizado");
     if(!device.chatModel||!chat)fail(403,"Este dispositivo tem permissão somente de captura");
     if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!(withMemory?["prompt","instance","query","refs","history","includeArchives"]:["prompt","instance","history"]).includes(k))||b.instance!==store.meta("instance")||typeof b.prompt!=="string"||!b.prompt.trim()||b.prompt.length>4000)fail(400,"Pergunta inválida ou computador diferente");
     if(withMemory&&(typeof b.query!=="string"||b.query.trim().length<2||b.query.length>200||!Array.isArray(b.refs)||b.refs.length<1||b.refs.length>5))fail(400,"Selecione de uma a cinco fontes");
     if(withMemory&&b.includeArchives!==undefined&&typeof b.includeArchives!=="boolean")fail(400,"Filtro de conversas inválido");
     if(withMemory&&(b.includeArchives||b.refs.some(r=>r&&Object.hasOwn(r,"archiveId")))&&!device.archiveReadAllowed)fail(403,"Leitura de conversas não autorizada");
     if(b.history!==undefined&&(!Array.isArray(b.history)||b.history.length>3||b.history.some(t=>!t||typeof t!=="object"||Array.isArray(t)||Object.keys(t).length!==2||typeof t.question!=="string"||typeof t.answer!=="string"||t.question.length>1000||t.answer.length>1000)))fail(400,"Histórico de conversa inválido");
     device.chatRequests=device.chatRequests.filter(t=>t>now-60000);
     if(device.chatRequests.length>=5||device.chatController)fail(429,"Aguarde antes de consultar novamente");
     device.chatRequests.push(now);
     const ctl=new AbortController();device.chatController=ctl;
     const cancel=()=>{if(!res.writableEnded)ctl.abort();};res.once("close",cancel);
     try{
      const answer=await chat({model:device.chatModel,prompt:b.prompt.trim(),...(b.history?.length?{history:b.history}:{}),...(withMemory?{memory:{query:b.query.trim(),refs:b.refs,includeArchives:b.includeArchives===true}}:{})},ctl.signal);
      if(res.destroyed)return;
      if(ctl.signal.aborted||devices.get(device.id)!==device||!localOrigin)fail(401,"Dispositivo revogado");
      if(answer?.model!==device.chatModel||typeof answer.text!=="string"||!answer.text.trim()||answer.text.length>20000)fail(503,"Resposta local inválida");
      device.lastContact=new Date(clock()).toISOString();
      return json(res,{instance:store.meta("instance"),model:device.chatModel,text:answer.text,truncated:answer.truncated===true,...(withMemory?{sources:answer.sources}:{})});
     }catch(e){if(res.destroyed)return;if(ctl.signal.aborted||devices.get(device.id)!==device)fail(401,"Dispositivo revogado");throw e;}finally{res.off("close",cancel);device.chatController=null;}
    }
    const r=saveCapture(store,b);device.lastSeen=new Date(clock()).toISOString();device.lastContact=device.lastSeen;
    return json(res,{captureId:b.captureId.toLowerCase(),instance:store.meta("instance"),saved:true,duplicate:r.duplicate},r.duplicate?200:201);
   }finally{inflight--;}
  }catch(e){if(res.destroyed)return;if(!res.headersSent)json(res,{error:e.status?e.message:"Ponte indisponível"},e.status??500);else res.end();}
 }
 async function diagnostics(){try{return await privateProbe(port);}catch{return result("unverified");}}
 async function configurePrivate(allowed){
  if(server||starting||setupTask)fail(409,"Desligue a ponte e aguarde a configuração anterior");
  if(!allowed())fail(409,"Modo online e sessão local necessários");
  const epoch=++verifyEpoch;
  const current=()=>epoch===verifyEpoch&&allowed();
  const job=Promise.resolve().then(()=>privateSetup(port,current));
  setupTask=job;
  try{
   const checked=await job;
   if(!current())fail(409,"Configuração cancelada");
   return checked;
  }finally{if(setupTask===job)setupTask=null;}
 }
 async function startVerified(resumeSaved=false){
  if(typeof resumeSaved!=="boolean")fail(400,"Confirme a retomada de vínculos");
  if(server||starting||setupTask)fail(409,"Ponte já iniciada ou configuração em andamento");
  const epoch=++verifyEpoch;
  const checked=await diagnostics();
  if(epoch!==verifyEpoch)fail(409,"Ativação cancelada");
  if(checked.state!=="ready")fail(409,"Rota privada não verificada; consulte o diagnóstico");
  const opened=await start(checked.origin);
  if(epoch!==verifyEpoch||!opened.enabled||!server)fail(409,"Ativação cancelada");
  const marker={origin:checked.origin};
  verification=marker;verifyFailure=null;
  if(linkRegistry&&!registryError){
   const matching=liveSaved().filter(r=>r.origin===checked.origin&&r.port===port);
   try{if(matching.length!==saved.length)commitSaved(matching);if(resumeSaved)for(const r of matching)devices.set(r.id,liveDevice(r));}
   catch{ /* Fail closed for durable grants; temporary pairing remains available. */ }
  }
  let checking=false;
  verifyTimer=setInterval(async()=>{
   if(checking||verification!==marker)return;
   checking=true;
   try{
    const check=await diagnostics();
    if(verification===marker&&(check.state!=="ready"||check.origin!==marker.origin)){
     verifyFailure=check.state==="ready"?"changed":check.state;
     try{await stop();}catch{/* closed; persistence fault is reported in status */}
    }
   }finally{checking=false;}
  },verifyIntervalMs);verifyTimer.unref();
  return status();
 }
 async function start(rawOrigin){
  if(server||starting||setupTask)fail(409,"Ponte já iniciada ou configuração em andamento");
  externalOrigin=validateMobileOrigin(rawOrigin);verifyFailure=null;
  server=createServer({requestTimeout:30000,headersTimeout:10000,maxHeaderSize:8192},handle);
  starting=new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,"127.0.0.1",resolve);});
  try{await starting;localOrigin="http://127.0.0.1:"+server.address().port;return status();}
  catch{server=null;externalOrigin=null;fail(503,"Porta da ponte indisponível");}finally{starting=null;}
 }
 async function stop({preserveSaved=false}={}){
  verifyEpoch++;verification=null;clearInterval(verifyTimer);verifyTimer=null;
  if(starting)try{await starting;}catch{}
  const current=server;server=null;localOrigin=null;externalOrigin=null;pair=null;for(const d of devices.values())d.chatController?.abort();devices.clear();failures=[];
  if(current){await new Promise(resolve=>{current.close(resolve);current.closeAllConnections();});}
  if(!preserveSaved&&saved.length)commitSaved([]);
  return status();
 }
 return {start,startVerified,configurePrivate,diagnostics,stop,status,issue,revoke};
}
