import {mobileModules,isMobileModuleAllowed,capabilitySessionPatch,verifyMobileCapabilities} from "./mobile-capabilities.js";
import {createInstallController,installMessages,installResults} from "./device-install.js";
import {consumePairingFragment,restoreMobileLink,validMobileSession,rememberTarget,captureTarget} from "./pairing.js";
import {measureConnection} from "./connection-test.js";
import {openDocumentQueue,listDocuments,enqueueDocument,removeDocument,deliverDocuments} from "./document-queue.js";
import {readHistory,setHistoryEnabled,saveTurn,clearAllHistories,clearHistory,historyContext,turnText,setHistorySync,pendingHistory,syncHistory,removeConfirmed,textDigest,decodeArchivedTurn,restoreArchivedTurn} from "./history.js";
import {localVoices,createLocalSpeech} from "./speech.js";
import {openQueue,queueList,enqueue,updateQueue,deliverPending,retryDelay} from "./queue.js";
const $=id=>document.getElementById(id),max=5*1024*1024,types=["audio/webm","audio/ogg","audio/mp4","audio/wav"];
const deviceInstall=createInstallController(window);
function renderInstall(){
 const state=deviceInstall.state();
 $("installStatus").textContent=installMessages[state];
 $("installDevice").hidden=state!=="prompt"&&state!=="busy";
 $("installDevice").disabled=state==="busy";
 $("installHelp").hidden=["standalone","added","insecure"].includes(state);
}
deviceInstall.subscribe(renderInstall);renderInstall();
$("installDevice").addEventListener("click",async()=>{$("installResult").textContent=installResults[await deviceInstall.install()];});
let latencyController=null,latencySession=null;
let documentBusy=false,documentDb=null,documentRows=[],documentRefresh=0,documentInstance=null;
let db,session=null,audio=null,url=null,recorder=null,stream=null,recordTimer=null,busy=false,syncing=false,requesting=false,connection="unknown",retryTimer=null,failures=0,pairing=false,chatting=false,chatAbort=null,lastAnswer=null,memoryBusy=false,memoryQuery="",memoryArchiveSearch=false,memoryItems=[],selectedMemory=new Set(),voiceBusy=false,voiceAbort=null;
let lastTarget=null,verifiedFor=null,capabilityReport=null,capabilityRenderKey="";
try{({session,lastTarget}=restoreMobileLink(localStorage));}catch{}
let archiveItems=[],archiveDetail=null;
let historyInstance=null,historyState={enabled:false,turns:[]};
const message=(id,s)=>{$(id).textContent=s;};
const synth=window.speechSynthesis, speech=createLocalSpeech({synth,Utterance:window.SpeechSynthesisUtterance,onState:r=>{
 message("speechStatus",r.message+(r.total&&["playing","paused"].includes(r.status)?" · trecho "+r.index+"/"+r.total:""));renderSpeech();
}});
function renderSpeech(){
 const active=["playing","paused"].includes(speech.status);
 $("speechPanel").hidden=!lastAnswer;
 $("playSpeech").disabled=!lastAnswer||!speech.available||!$("speechVoice").value||!!recorder||requesting||voiceBusy||chatting;
 $("pauseSpeech").disabled=!active;$("pauseSpeech").textContent=speech.status==="paused"?"Retomar":"Pausar";
 $("stopSpeech").disabled=!active;$("speechVoice").disabled=active;$("speechRate").disabled=active;
}
function loadSpeechVoices(){
 const old=$("speechVoice").value,voices=localVoices(synth);
 const options=voices.map(v=>{const o=document.createElement("option");o.value=v.voiceURI;o.textContent=v.name+" · "+v.lang;return o;});
 if(!options.length){const o=document.createElement("option");o.value="";o.textContent="Nenhuma voz local disponível";options.push(o);}
 $("speechVoice").replaceChildren(...options);
 if(voices.some(v=>v.voiceURI===old))$("speechVoice").value=old;
 speech.refresh();renderSpeech();
 if(!voices.length)message("speechStatus","O navegador não oferece uma voz local. O texto continua disponível; instale uma voz no dispositivo e reabra a página.");
}
$("playSpeech").addEventListener("click",()=>{if(lastAnswer&&!recorder&&!requesting&&!voiceBusy&&!chatting)speech.play(lastAnswer.text,$("speechVoice").value,Number($("speechRate").value));});
$("pauseSpeech").addEventListener("click",()=>speech.status==="paused"?speech.resume():speech.pause());
$("stopSpeech").addEventListener("click",()=>speech.stop());
synth?.addEventListener?.("voiceschanged",loadSpeechVoices);
window.addEventListener("pagehide",()=>speech.stop(""));
document.addEventListener("visibilitychange",()=>{if(document.hidden&&["playing","paused"].includes(speech.status))speech.stop("Leitura interrompida ao sair da página.");});
let historyRender=0;
async function renderArchiveStatus(){
 const stamp=++historyRender,instance=session?.instance;
 if(!instance){message("archiveStatus","");return;}
 try{const v=await pendingHistory(localStorage,instance);if(stamp!==historyRender||instance!==session?.instance)return;
 message("archiveStatus",(v.rows.length-v.pending.length)+" confirmados no PC · "+v.pending.length+" pendentes");
 $("removeConfirmed").disabled=syncing||chatting||v.rows.length===v.pending.length;
 }catch(e){if(stamp===historyRender)message("archiveStatus","Confirmações indisponíveis: "+e.message);}
}
$("syncChatHistory").addEventListener("change",()=>{if(!session||syncing||chatting)return;try{setHistorySync(localStorage,session.instance,$("syncChatHistory").checked);refreshHistory();void sync();}catch(e){refreshHistory();message("historyStatus",e.message);}});
$("removeConfirmed").addEventListener("click",async()=>{if(!session||syncing||chatting||!confirm("Remover apenas diálogos já confirmados no PC? A cópia do PC será mantida."))return;try{await removeConfirmed(localStorage,session.instance);refreshHistory();}catch(e){message("historyStatus",e.message);}});
function refreshHistory(){
 const instance=session?.instance??null;if(instance!==historyInstance){historyInstance=instance;$("useChatHistory").checked=false;}
 try{historyState=instance?readHistory(localStorage,instance):{enabled:false,turns:[]};message("historyStatus",historyState.turns.length+" de 30 diálogos salvos neste aparelho.");}
 catch(e){historyState={enabled:false,turns:[]};message("historyStatus","Histórico indisponível: "+e.message);}
 $("keepChatHistory").checked=historyState.enabled;$("syncChatHistory").checked=!!historyState.syncEnabled;void renderArchiveStatus();
 $("chatHistoryPanel").hidden=!session?.chatModel;
 $("useChatHistory").disabled=!historyState.enabled||!historyContext(historyState.turns,session?.chatModel).length||chatting;
 if(!historyState.enabled)$("useChatHistory").checked=false;
 $("syncChatHistory").disabled=syncing||chatting;$("removeConfirmed").disabled=syncing||chatting||!historyState.receipts?.length;
 $("keepChatHistory").disabled=chatting||syncing;$("clearChatHistory").disabled=chatting||syncing;$("clearAllChatHistory").disabled=chatting||syncing;
 $("exportChatHistory").disabled=!historyState.turns.length||chatting;
 $("chatHistoryList").replaceChildren(...historyState.turns.map((t,i)=>{
  const li=document.createElement("li"),p=document.createElement("p"),b=document.createElement("button");p.textContent=new Date(t.at).toLocaleString("pt-BR")+" · "+t.model+" · "+t.question.slice(0,140);b.textContent="Reabrir diálogo";b.disabled=chatting;b.addEventListener("click",()=>{if(chatting||historyInstance!==session?.instance)return;showAnswer(t);message("chatStatus","Diálogo reaberto do histórico local.");state();});li.append(p,b);return li;
 }).reverse());
}
function showAnswer(t){
 speech.stop("");lastAnswer=t;const sources=t.sources??[];
 $("answerSources").replaceChildren(...sources.map(source=>{const p=document.createElement("p");p.textContent=source;return p;}));$("answerSources").hidden=!sources.length;
 message("answerQuestion","Pergunta: "+t.question);$("answerQuestion").hidden=false;message("answer",t.text);$("answer").hidden=false;loadSpeechVoices();
}
$("keepChatHistory").addEventListener("change",()=>{if(!session||chatting||syncing)return;try{setHistoryEnabled(localStorage,session.instance,$("keepChatHistory").checked);refreshHistory();state();}catch(e){refreshHistory();message("historyStatus",e.message);}});
$("clearChatHistory").addEventListener("click",()=>{if(!session||chatting||syncing||!confirm("Apagar o histórico local deste computador neste aparelho?"))return;try{clearHistory(localStorage,session.instance);clearAnswer();refreshHistory();state();}catch(e){message("historyStatus",e.message);}});
$("clearAllChatHistory").addEventListener("click",()=>{if(chatting||syncing||!confirm("Apagar todos os históricos de chat deste aparelho? Capturas não serão apagadas."))return;try{clearAllHistories(localStorage);clearAnswer();refreshHistory();state();}catch(e){message("historyStatus",e.message);}});
$("exportChatHistory").addEventListener("click",()=>{if(!session||chatting)return;try{const v=readHistory(localStorage,session.instance);if(!v.turns.length)return;const u=URL.createObjectURL(new Blob([v.turns.map(turnText).join("\n\n----------------\n\n")],{type:"text/plain;charset=utf-8"}));const a=document.createElement("a");a.href=u;a.download="Plan-B-Dialogos.txt";a.click();setTimeout(()=>URL.revokeObjectURL(u),3000);message("historyStatus","Arquivo privado exportado. Guarde com cuidado.");}catch(e){message("historyStatus",e.message);}});
window.addEventListener("storage",e=>{if(e.key?.startsWith("pb-mobile-history-v1:")||e.key===null)refreshHistory();});
function closePcArchive(){archiveDetail=null;message("pcArchiveTitle","");message("pcArchiveSource","");message("pcArchiveText","");$("pcArchiveDetail").hidden=true;$("restorePcArchive").hidden=true;}
function clearPcArchives(){archiveItems=[];$("pcArchiveResults").replaceChildren();closePcArchive();}
function archiveUI(){
 const allowed=!!session?.archiveReadAllowed,locked=memoryBusy||chatting||syncing||pairing||voiceBusy||connection!=="connected";
 $("pcArchives").hidden=!allowed;
 if(!allowed||connection!=="connected"){clearPcArchives();message("pcArchiveStatus","Conecte-se ao PC para consultar.");}
 $("searchPcArchives").disabled=!allowed||locked;$("pcArchiveQuery").disabled=locked;
 for(const b of $("pcArchiveResults").querySelectorAll("button"))b.disabled=locked;
 $("restorePcArchive").disabled=locked||!session?.chatModel||!historyState.enabled;
}
let alertBusy=false,alertOffset=0,alertNext=null,alertSession=null,alertGeneration=0;
const alertNames={overdue:"Obrigação atrasada",dueSoon:"Obrigação próxima",pendingTransactions:"Movimento pendente",unpaidWork:"Trabalho a receber",vehiclesExpired:"Prazo de veículo vencido",vehiclesDueSoon:"Prazo de veículo próximo",expiredRates:"Taxa desatualizada"};
function clearAlerts(){alertGeneration++;alertSession=null;alertOffset=0;alertNext=null;$("alertRows").replaceChildren();message("alertsStatus","");}
function alertsUI(){
 const allowed=!!session?.alertsAllowed,connected=connection==="connected";
 $("pilotAlerts").hidden=!allowed;
 if(!allowed||!connected||alertSession&&alertSession!==session)clearAlerts();
 const locked=!allowed||!connected||alertBusy;
 $("loadAlerts").disabled=locked;$("prevAlerts").disabled=locked||alertOffset===0;$("nextAlerts").disabled=locked||alertNext===null;
}
async function loadAlerts(offset){
 if(alertBusy||!session?.alertsAllowed||connection!=="connected")return;
 const current=session,generation=++alertGeneration;alertBusy=true;alertsUI();
 try{
  const r=await post("/alerts",{instance:current.instance,offset},current.token);
  if(current!==session||generation!==alertGeneration||connection!=="connected")return;
  if(r.instance!==current.instance||!Array.isArray(r.items)||r.items.length>25)throw Error("Resposta inválida");
  alertSession=current;alertOffset=offset;alertNext=r.nextOffset;
  $("alertRows").replaceChildren(...r.items.map(a=>{const li=document.createElement("li");li.textContent=(alertNames[a.condition]||"Pendência")+" · "+a.title+(a.when?" · "+a.when:"");return li;}));
  message("alertsStatus",(r.total-r.snoozed)+" ativos · "+r.snoozed+" adiados no PC");
 }catch(e){if(current===session&&generation===alertGeneration){clearAlerts();if(e.status===401){session=null;verifiedFor=null;capabilityReport=null;connection="unknown";try{localStorage.removeItem("pb-mobile-session");}catch{}}message("alertsStatus",e.message);}}
 finally{alertBusy=false;state();}
}
$("loadAlerts").addEventListener("click",()=>void loadAlerts(0));
$("prevAlerts").addEventListener("click",()=>void loadAlerts(Math.max(0,alertOffset-25)));
$("nextAlerts").addEventListener("click",()=>{if(alertNext!==null)void loadAlerts(alertNext);});
$("clearAlerts").addEventListener("click",()=>{clearAlerts();alertsUI();});
window.addEventListener("pagehide",clearAlerts);
function latencyUI(){
 if(latencySession!==session){latencyController?.abort();latencySession=session;message("connectionTestStatus","");}
 $("testConnection").disabled=!session||!!latencyController||syncing||pairing||chatting||memoryBusy||voiceBusy||documentBusy||alertBusy;
 $("cancelConnectionTest").hidden=!latencyController;
}
function renderCapabilities(){
 const active=connection==="connected"&&verifiedFor===session&&!!session;
 const verified=active&&capabilityReport?.kind==="verified",legacy=active&&capabilityReport?.kind==="legacy";
 const c=verified?capabilityReport.capabilities:null;
 const status=verified?"Permissões confirmadas pelo PC vinculado.":legacy?"Servidor anterior: somente fila de captura e documentos; atualize o PC para confirmar os demais recursos.":session?"Aguardando confirmação das permissões pelo PC.":"Vincule um computador para consultar suas permissões.";
 const rows=mobileModules.map(m=>{
  const allowed=isMobileModuleAllowed(c,m.key),local=m.key==="capture"?!!db:m.key==="documents"?!!documentDb&&!!captureTarget(session,lastTarget):false;
  const available=m.local?local:allowed;
  const text=m.local?(local?(verified||legacy?"Fila local · envio ao PC":"Fila local"):"Armazenamento ou vínculo necessário"):(verified?(allowed?"Autorizado":"Não autorizado"):"Não verificado");
  return {m,available,text};
 });
 const key=JSON.stringify([status,rows.map(({available,text})=>[available,text])]);
 if(key===capabilityRenderKey)return;capabilityRenderKey=key;message("capabilityStatus",status);
 $("capabilityModules").replaceChildren(...rows.map(({m,available,text})=>{
  const b=document.createElement("button"),title=document.createElement("strong"),label=document.createElement("span");b.type="button";b.disabled=!available;b.dataset.capability=m.key;
  title.textContent=m.label;label.textContent=text;b.append(title,label);
  b.addEventListener("click",()=>{const dest=$(m.target);if(!dest||dest.closest("[hidden]"))return;dest.scrollIntoView({block:"center"});if(dest.matches("textarea,input,button,select")&&!dest.disabled)dest.focus({preventScroll:true});});
  return b;
 }));
}
function acceptCapabilities(current,report){
 if(current!==session)throw Error("Vínculo alterado. Fila preservada.");
 const patch=capabilitySessionPatch(report.capabilities);
 if(current.chatModel!==patch.chatModel){clearAnswer();clearMemory();clearVoice();$("useChatHistory").checked=false;}
 if(!patch.memoryAllowed||!patch.archiveReadAllowed&&current.archiveReadAllowed)clearMemory();
 if(!patch.voiceAllowed)clearVoice();
 if(!patch.archiveReadAllowed)clearPcArchives();
 if(!patch.alertsAllowed)clearAlerts();
 // Only update transient permission fields; never persist a server response or replace the token/identity.
 Object.assign(current,patch);verifiedFor=current;capabilityReport=report;
}
function state(){renderCapabilities();latencyUI();archiveUI();alertsUI();documentUI();if(historyInstance!==(session?.instance??null)){const status=$("chatStatus").textContent;clearAnswer();message("chatStatus",status);refreshHistory();}message("connection",session?({unknown:"Vínculo salvo · verificando",connected:"PC conectado",retry:"PC indisponível · fila local"}[connection]):lastTarget?"Sem vínculo · fila do último PC":"Sem vínculo");$("save").disabled=!db||busy||!!recorder||requesting||voiceBusy;$("record").disabled=busy||requesting||voiceBusy;$("attachment").disabled=!!recorder||busy||requesting||voiceBusy;$("discard").disabled=!!recorder||busy||voiceBusy;$("sync").disabled=!db||!session||syncing||chatting||memoryBusy||voiceBusy;$("pair").disabled=syncing||pairing||chatting||memoryBusy||voiceBusy||documentBusy||busy;$("forget").disabled=syncing||pairing||chatting||memoryBusy||voiceBusy||documentBusy||busy;
 const model=session?.chatModel;message("chatPermission",model?(connection==="connected"&&verifiedFor===session&&capabilityReport?.kind==="verified"?"Modelo autorizado no PC: ":"Modelo do último vínculo (não confirmado): ")+model:"Vincule um aparelho com permissão de consulta no Desktop.");
 $("memoryPanel").hidden=!session?.memoryAllowed;$("memoryArchiveOption").hidden=!session?.archiveReadAllowed;$("memoryIncludeArchives").disabled=chatting||memoryBusy||voiceBusy;if(!session?.archiveReadAllowed)$("memoryIncludeArchives").checked=false;$("searchMemory").disabled=!session?.memoryAllowed||chatting||pairing||syncing||memoryBusy||voiceBusy||connection!=="connected";$("memoryQuery").disabled=chatting||memoryBusy||voiceBusy;
 $("clearMemory").hidden=!memoryItems.length;$("clearMemory").disabled=chatting||memoryBusy;
 for(const c of $("memoryResults").querySelectorAll("input"))c.disabled=chatting||memoryBusy;
 $("ask").disabled=!model||chatting||pairing||syncing||memoryBusy||voiceBusy||connection!=="connected";$("cancelChat").hidden=!chatting;$("saveAnswer").hidden=!lastAnswer||chatting;
 $("voicePanel").hidden=!session?.voiceAllowed;$("transcribeQuestion").disabled=!session?.voiceAllowed||!audio||busy||!!recorder||requesting||voiceBusy||chatting||syncing||pairing||memoryBusy||connection!=="connected";
 $("syncChatHistory").disabled=syncing||chatting;$("removeConfirmed").disabled=syncing||chatting||!historyState.receipts?.length;
 $("keepChatHistory").disabled=chatting||syncing;$("clearChatHistory").disabled=chatting||syncing;$("clearAllChatHistory").disabled=chatting||syncing;$("exportChatHistory").disabled=chatting||!historyState.turns.length;$("useChatHistory").disabled=chatting||!historyState.enabled||!historyContext(historyState.turns,session?.chatModel).length;for(const b of $("chatHistoryList").querySelectorAll("button"))b.disabled=chatting;
 $("cancelVoice").hidden=!voiceBusy;$("voiceLanguage").disabled=voiceBusy;$("useVoiceQuestion").disabled=voiceBusy||!$("voiceTranscript").value.trim();renderSpeech();}
const base64=b=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(",")[1]);r.onerror=reject;r.readAsDataURL(b);});
function clearVoice(){message("voiceStatus","");$("voiceTranscript").value="";$("voiceTranscript").hidden=true;$("useVoiceQuestion").hidden=true;}
function setAudio(b){clearVoice();if(url)URL.revokeObjectURL(url);audio=b;url=b?URL.createObjectURL(b):null;const p=$("preview");if(url)p.src=url;else p.removeAttribute("src");p.hidden=!b;$("discard").hidden=!b;state();}
async function post(path,payload,key,timeout=35000,signal){
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeout);
 try{const r=await fetch(path,{method:"POST",headers:{"content-type":"application/json",...(key?{authorization:"Bearer "+key}:{})},body:JSON.stringify(payload),signal:signal?AbortSignal.any([ctl.signal,signal]):ctl.signal,cache:"no-store"});let b;try{b=await r.json();}catch{throw Error("Resposta indisponível");}if(!r.ok)throw Object.assign(Error(b.error||"Pedido recusado"),{status:r.status});return b;}
 finally{clearTimeout(timer);}
}
$("testConnection").addEventListener("click",async()=>{
 if(!session||latencyController||syncing||pairing||chatting||memoryBusy||voiceBusy||documentBusy||alertBusy)return;
 const current=session,ctl=new AbortController();latencyController=ctl;latencySession=current;
 const available=()=>session===current&&!document.hidden&&!syncing&&!pairing&&!chatting&&!memoryBusy&&!voiceBusy&&!documentBusy&&!alertBusy;
 message("connectionTestStatus","Medindo até três respostas do PC…");latencyUI();
 try{
  const r=await measureConnection({session:current,send:(p,k,signal)=>post("/check",p,k,5000,signal),signal:ctl.signal,isCurrent:available});
  if(session!==current)return;
  if(["revoked","invalid-instance","unreachable"].includes(r.state)){
   verifiedFor=null;capabilityReport=null;connection="retry";
   if(r.state==="revoked"){session=null;connection="unknown";speech.stop("");clearMemory();clearVoice();try{localStorage.removeItem("pb-mobile-session");}catch{}}
   state();
  }
  const timing=r.received?" · menor "+r.minMs+" ms · mediana "+r.medianMs+" ms · maior "+r.maxMs+" ms":"";
  const detail={complete:"Conexão confirmada",partial:"Conexão intermitente",unreachable:"PC não respondeu",cancelled:"Teste interrompido",revoked:"Vínculo vencido ou revogado; gere novo código no PC", "invalid-instance":"Computador diferente ou confirmação inválida","rate-limit":"Limite temporário; aguarde um minuto","invalid-clock":"Medição indisponível"}[r.state];
  message("connectionTestStatus",detail+" · "+r.received+"/3 confirmações"+timing+" · "+new Date().toLocaleTimeString("pt-BR"));
 }catch{if(session===current)message("connectionTestStatus","Não foi possível medir a conexão.");}
 finally{if(latencyController===ctl){latencyController=null;latencyUI();}}
});
$("cancelConnectionTest").addEventListener("click",()=>latencyController?.abort());
document.addEventListener("visibilitychange",()=>{if(document.hidden)latencyController?.abort();});
window.addEventListener("pagehide",()=>latencyController?.abort());
async function render(){if(!db)return;const rows=await queueList(db);message("pending",String(rows.filter(r=>r.state==="pending").length));message("sent",String(rows.filter(r=>r.state==="sent").length));$("history").replaceChildren(...rows.slice(0,15).map(r=>{const item=document.createElement("li");item.textContent=(r.state==="sent"?"✓ Confirmada":"⏳ Pendente")+" · "+r.category+" · "+new Date(r.createdAt).toLocaleString("pt-BR");return item;}));state();}
function cancelRetry(){clearTimeout(retryTimer);retryTimer=null;}
function scheduleRetry(delay){cancelRetry();if(session&&!document.hidden)retryTimer=setTimeout(()=>void sync(),delay);}
function documentUI(){
 const locked=documentBusy||!documentDb||pairing;
 if(documentInstance!==session?.instance){documentInstance=session?.instance;if(documentDb)void refreshDocuments();}
 $("saveDocument").disabled=locked||!captureTarget(session,lastTarget)||!$("documentFile").files?.length;
 $("sendDocument").disabled=locked||!session||connection!=="connected"||!documentRows.some(r=>r.target===session?.instance);
 $("documentFile").disabled=documentBusy;$("documentNote").disabled=documentBusy;
 $("documentCount").textContent=documentRows.length+" documento(s) pendente(s) no telefone";
 for(const b of $("documentRows").querySelectorAll("button"))b.disabled=documentBusy;renderCapabilities();
}
async function refreshDocuments(){
 if(!documentDb)return;
 const generation=++documentRefresh;
 try{const rows=await listDocuments(documentDb);if(generation!==documentRefresh)return;documentRows=rows;
  $("documentRows").replaceChildren(...rows.map(row=>{
   const li=document.createElement("li"),label=document.createElement("span"),button=document.createElement("button");
   label.textContent=row.document.name+" · "+(row.target===session?.instance?"PC vinculado":!session&&row.target===lastTarget?"Último PC · vincule novamente":"Outra instalação");button.textContent="Remover pendência";button.disabled=documentBusy;
   button.addEventListener("click",async()=>{if(documentBusy||!confirm("Remover a cópia pendente deste documento do telefone? Mantenha o original."))return;documentBusy=true;documentUI();try{await removeDocument(documentDb,row.id);await refreshDocuments();}catch(e){message("documentStatus",e.message);}finally{documentBusy=false;documentUI();}});
   li.append(label,button);return li;
  }));documentUI();
 }catch(e){message("documentStatus",e.message||"Fila indisponível");}
}
$("documentFile").addEventListener("change",()=>{message("documentStatus","");documentUI();});
$("saveDocument").addEventListener("click",async()=>{
 const target=captureTarget(session,lastTarget);if(documentBusy||pairing||!target||!documentDb)return;
 const file=$("documentFile").files?.[0];if(!file||file.size<1||file.size>5*1024*1024||!/\.(pdf|png|jpe?g|txt|md)$/i.test(file.name)||file.name.length>200){message("documentStatus","Escolha PDF, PNG, JPEG, TXT ou MD de até 5 MiB.");return;}
 if(!confirm("Guardar o documento neste telefone para envio ao último computador vinculado?"))return;
 documentBusy=true;state();
 try{
  const document={name:file.name,category:$("category").value,note:$("documentNote").value,base64:await base64(file),confirmed:true};
  await enqueueDocument(documentDb,{id:crypto.randomUUID(),createdAt:new Date().toISOString(),target,document});
  $("documentFile").value="";$("documentNote").value="";message("documentStatus","Guardado na fila do telefone. Envie quando o PC estiver conectado.");await refreshDocuments();
 }catch(e){message("documentStatus",e.message||"Não foi possível guardar o arquivo.");}
 finally{documentBusy=false;state();}
});
$("sendDocument").addEventListener("click",async()=>{
 if(documentBusy||!session||!documentDb||connection!=="connected")return;
 if(!confirm("Enviar documentos pendentes somente ao computador vinculado?"))return;
 const current=session;documentBusy=true;state();message("documentStatus","Enviando ao PC…");
 try{
  const rows=await listDocuments(documentDb),result=await deliverDocuments({rows,session:current,send:(data,key)=>post("/document",data,key),remove:id=>removeDocument(documentDb,id),isCurrent:()=>session===current});
  message("documentStatus",result.sent+" confirmado(s) no PC. "+(result.blocked?"Há pendências de outra instalação; não foram enviadas.":""));
 }catch(e){
  if(e.status===401&&session===current){session=null;verifiedFor=null;capabilityReport=null;connection="unknown";try{localStorage.removeItem("pb-mobile-session");}catch{}}
  message("documentStatus",(e.message||"Envio não confirmado")+". As pendências sem recibo continuam no telefone.");
 }finally{await refreshDocuments();documentBusy=false;state();}
});
async function sync(){if(!db||!session||syncing||pairing||chatting||memoryBusy||voiceBusy)return;cancelRetry();syncing=true;state();const current=session;
 try{const report=await verifyMobileCapabilities(current,(p,k)=>post("/check",p,k));if(navigator.onLine===false)throw Error("Conexão interrompida; permissões não confirmadas.");acceptCapabilities(current,report);connection="connected";state();const r=await deliverPending({rows:await queueList(db),session:current,send:(p,k)=>post("/capture",p,k),update:r=>updateQueue(db,r)});
 if(current.chatModel&&historyState.syncEnabled){try{const n=await syncHistory({storage:localStorage,session:current,send:(p,k)=>post("/archive-chat",p,k)});refreshHistory();if(n)message("historyStatus",n+" diálogo(s) confirmados no PC. Você pode consultar na Memória central.");}catch(e){if(e.status===401)throw e;refreshHistory();message("historyStatus","Envio incompleto; diálogos mantidos no aparelho: "+e.message);}}
 failures=0;message("syncStatus",r.sent+" enviadas. "+(r.blocked?"Há capturas ligadas a outra instalação; exporte-as para recuperar.":"As pendências restantes ficam no aparelho."));}
 catch(e){message("syncStatus",e.status===401?"Sessão vencida. Gere um novo link ou código no PC; as capturas continuam no aparelho.":"Envio não concluído. Os dados continuam na fila. "+e.message);connection="retry";verifiedFor=null;capabilityReport=null;failures++;if(e.status===401){session=null;verifiedFor=null;capabilityReport=null;speech.stop("");clearMemory();clearVoice();connection="unknown";try{localStorage.removeItem("pb-mobile-session");}catch{}}}
 finally{syncing=false;state();scheduleRetry(failures?retryDelay(failures):60000);try{await render();}catch(e){message("syncStatus","Fila indisponível: "+e.message);}}
}
function readPairingLink(){
 try{
  const link=consumePairingFragment(window.location,window.history);
  if(!link)return;
  if(!link.code){$("code").value="";message("pairStatus","Link de pareamento inválido. Gere outro no PC.");return;}
  $("code").value=link.code;
  message("pairStatus","Código preenchido pelo link. Confira o nome e toque em Vincular.");
  $("pairForm").scrollIntoView({block:"center"});$("name").focus({preventScroll:true});
 }catch{message("pairStatus","Não foi possível abrir o link com segurança. Use o código manual do PC.");}
}
window.addEventListener("hashchange",readPairingLink);
readPairingLink();
$("pairForm").addEventListener("submit",async e=>{e.preventDefault();if(syncing||pairing||chatting||memoryBusy||voiceBusy||documentBusy||busy)return;pairing=true;cancelRetry();state();try{const r=await post("/pair",{name:$("name").value,code:$("code").value.trim()});if(!validMobileSession(r))throw Error("Resposta de vínculo inválida");const changed=lastTarget&&lastTarget!==r.instance;session=r;verifiedFor=null;capabilityReport=null;lastTarget=r.instance;try{rememberTarget(localStorage,lastTarget);}catch{}clearAnswer();clearMemory();clearVoice();clearPcArchives();refreshHistory();connection="unknown";failures=0;try{localStorage.setItem("pb-mobile-session",JSON.stringify(r));}catch{}$("code").value="";message("pairStatus",changed?"Outro PC vinculado. Pendências com destino anterior não serão enviadas a ele.":r.persistent===true?"Vínculo de captura válido até "+new Date(r.expiresAt).toLocaleString("pt-BR")+". Após reiniciar o PC, o proprietário precisa retomar os vínculos na ponte privada.":"Aparelho vinculado. A sessão termina quando a ponte for desligada; o destino da fila permanece.");state();}catch(e){message("pairStatus",e.message);}finally{pairing=false;state();void sync();}});
$("forget").addEventListener("click",()=>{if(syncing||pairing||chatting||memoryBusy||voiceBusy||documentBusy||busy)return;session=null;verifiedFor=null;capabilityReport=null;clearAnswer();clearMemory();clearVoice();connection="unknown";cancelRetry();try{localStorage.removeItem("pb-mobile-session");}catch{}message("pairStatus","Vínculo removido do telefone. Revogue também no Desktop. Pendências e destino do último PC mantidos.");state();});
function clearMemory(){memoryQuery="";memoryArchiveSearch=false;memoryItems=[];selectedMemory.clear();$("memoryResults").replaceChildren();message("memoryStatus","");}
function renderMemory(){
 const nodes=memoryItems.map((item,i)=>{
  const card=document.createElement("div");card.className="memory-result";
  const label=document.createElement("label"),c=document.createElement("input");c.type="checkbox";c.checked=selectedMemory.has(i);
  c.addEventListener("change",()=>{if(c.checked&&selectedMemory.size>=5){c.checked=false;message("memoryStatus","Selecione até cinco fontes.");return;}if(c.checked)selectedMemory.add(i);else selectedMemory.delete(i);message("memoryStatus",selectedMemory.size+" fontes selecionadas.");});
  const title=document.createElement("strong");title.textContent=item.title||"Registro";label.append(c,title);
  const excerpt=document.createElement("p");excerpt.textContent=item.excerpt;const info=document.createElement("p");info.textContent=item.source+" · "+item.createdAt;
  card.append(label,excerpt,info);return card;});
 $("memoryResults").replaceChildren(...nodes);state();
}
$("memoryIncludeArchives").addEventListener("change",()=>{clearMemory();state();});
$("memoryQuery").addEventListener("input",()=>{clearMemory();state();});
$("clearMemory").addEventListener("click",()=>{clearMemory();state();});
$("searchMemory").addEventListener("click",async()=>{
 if(!session?.memoryAllowed||memoryBusy||chatting||syncing||pairing||voiceBusy||connection!=="connected")return;
 const query=$("memoryQuery").value.trim();if(query.length<2){message("memoryStatus","Digite pelo menos dois caracteres.");return;}
 const current=session;clearMemory();memoryBusy=true;cancelRetry();state();message("memoryStatus","Pesquisando no computador…");
 try{const includeArchives=!!current.archiveReadAllowed&&$("memoryIncludeArchives").checked;const r=await post("/memory-search",{query,instance:current.instance,...(includeArchives?{includeArchives:true}:{})},current.token);if(r.instance!==current.instance||!Array.isArray(r.items)||r.items.length>10)throw Error("Resposta inválida");memoryQuery=query;memoryArchiveSearch=includeArchives;memoryItems=r.items;renderMemory();message("memoryStatus",memoryItems.length?memoryItems.length+" fontes encontradas. Marque as desejadas.":"Nenhuma fonte encontrada.");}
 catch(e){if(e.status===401){session=null;verifiedFor=null;capabilityReport=null;connection="unknown";try{localStorage.removeItem("pb-mobile-session");}catch{}}message("memoryStatus",e.message);}
 finally{memoryBusy=false;state();void sync();}
});
async function readPcArchive(item){
 if(!session?.archiveReadAllowed||connection!=="connected"||memoryBusy||chatting||syncing||pairing||voiceBusy)return;
 const current=session;closePcArchive();memoryBusy=true;cancelRetry();state();
 try{
  const r=await post("/archive-read",{instance:current.instance,id:item.id,digest:item.digest},current.token);
  if(r.instance!==current.instance||r.id!==item.id||r.digest!==item.digest||typeof r.text!=="string"||new TextEncoder().encode(r.text).length>1024*1024||await textDigest(r.text)!==r.digest)throw Error("Arquivo não corresponde à pesquisa.");
  if(session!==current)throw Error("Vínculo mudou");
  archiveDetail=r;message("pcArchiveTitle",r.title);message("pcArchiveSource",r.source+" · "+r.createdAt);
  const turn=decodeArchivedTurn(r);message("pcArchiveText",turn?turnText(turn):r.text);
  $("pcArchiveDetail").hidden=false;$("restorePcArchive").hidden=!turn||!current.chatModel;message("pcArchiveStatus","Conversa aberta. Para recuperar no histórico, ative o histórico local.");
 }catch(e){if(e.status===401){session=null;verifiedFor=null;capabilityReport=null;connection="unknown";try{localStorage.removeItem("pb-mobile-session");}catch{}}message("pcArchiveStatus",e.message);}
 finally{memoryBusy=false;state();void sync();}
}
$("searchPcArchives").addEventListener("click",async()=>{
 if(!session?.archiveReadAllowed||connection!=="connected"||memoryBusy||chatting||syncing||pairing||voiceBusy)return;
 const current=session,query=$("pcArchiveQuery").value.trim();if(query.length===1){message("pcArchiveStatus","Digite dois caracteres ou deixe vazio.");return;}
 clearPcArchives();memoryBusy=true;cancelRetry();state();message("pcArchiveStatus","Pesquisando no PC…");
 try{
  const r=await post("/archive-search",{instance:current.instance,query},current.token);
  if(r.instance!==current.instance||!Array.isArray(r.items)||r.items.length>10||r.items.some(x=>!Number.isSafeInteger(x.id)||typeof x.title!=="string"||typeof x.preview!=="string"||!(/^[a-f0-9]{64}$/).test(x.digest)))throw Error("Pesquisa inválida");
  archiveItems=r.items;
  $("pcArchiveResults").replaceChildren(...archiveItems.map(item=>{const li=document.createElement("li"),p=document.createElement("p"),preview=document.createElement("p"),b=document.createElement("button");p.textContent=item.title+" · "+item.source;preview.textContent=item.preview;b.textContent="Abrir conversa";b.addEventListener("click",()=>void readPcArchive(item));li.append(p,preview,b);return li;}));
  message("pcArchiveStatus",archiveItems.length?archiveItems.length+" resultado(s), até dez por pesquisa.":"Nenhuma conversa encontrada.");
 }catch(e){if(e.status===401){session=null;verifiedFor=null;capabilityReport=null;connection="unknown";try{localStorage.removeItem("pb-mobile-session");}catch{}}message("pcArchiveStatus",e.message);}
 finally{memoryBusy=false;state();void sync();}
});
$("closePcArchive").addEventListener("click",closePcArchive);
$("restorePcArchive").addEventListener("click",async()=>{
 if(!archiveDetail||!session?.chatModel||!session.archiveReadAllowed||memoryBusy||syncing||chatting||pairing||voiceBusy||connection!=="connected")return;
 const current=session,record=archiveDetail;memoryBusy=true;state();
 try{await restoreArchivedTurn(localStorage,current.instance,record);refreshHistory();message("pcArchiveStatus","Diálogo recuperado no histórico local, sem reenviar ao PC.");}
 catch(e){message("pcArchiveStatus",e.message);}
 finally{memoryBusy=false;state();void sync();}
});
$("pcArchiveQuery").addEventListener("input",()=>{clearPcArchives();message("pcArchiveStatus","Pesquise para atualizar.");});
function clearAnswer(){speech.stop("");lastAnswer=null;renderSpeech();message("answer","");message("answerQuestion","");$("answerQuestion").hidden=true;$("answer").hidden=true;$("answerSources").replaceChildren();$("answerSources").hidden=true;message("chatStatus","");}
$("ask").addEventListener("click",async()=>{
 if(!session?.chatModel||chatting||pairing||syncing||memoryBusy||voiceBusy||connection!=="connected")return;
 const question=$("question").value.trim();if(!question){message("chatStatus","Escreva sua pergunta.");return;}
 const current=session;clearAnswer();chatting=true;cancelRetry();chatAbort=new AbortController();state();message("chatStatus","O PC está processando sua pergunta…");
 try{
  const refs=[...selectedMemory].map(i=>{const {archiveId,cardId,fileId,digest}=memoryItems[i];return archiveId!=null?{archiveId,digest}:{cardId,fileId,digest};});
  const withMemory=!!current.memoryAllowed&&refs.length>0;
  const stored=$("useChatHistory").checked?readHistory(localStorage,current.instance):null;
  const history=stored?.enabled?historyContext(stored.turns,current.chatModel):[];
  $("useChatHistory").checked=false;
  const r=await post(withMemory?"/memory-chat":"/chat",{prompt:question,instance:current.instance,...(history.length?{history}:{}),...(withMemory?{query:memoryQuery,refs,...(memoryArchiveSearch?{includeArchives:true}:{})}:{})},current.token,200000,chatAbort.signal);
  if(r?.instance!==current.instance||r?.model!==current.chatModel||typeof r.text!=="string")throw Error("Resposta de outro computador ou modelo");
  if(withMemory&&(!Array.isArray(r.sources)||r.sources.length!==refs.length))throw Error("Fontes não confirmadas pelo PC");
  const sources=withMemory?r.sources.map(s=>s.id+" · "+s.title+" · "+s.source):[];
  const turn={question,text:r.text,sources,model:r.model,at:new Date().toISOString()};
  showAnswer(turn);
  let saved="Não foi salva automaticamente.";
  if(historyState.enabled){try{const v=saveTurn(localStorage,current.instance,turn);saved=v.enabled?"Salva no histórico local.":"Histórico desativado.";refreshHistory();}catch(e){saved="Não foi salva: "+e.message;}}
  message("chatStatus",(r.truncated?"Resposta atingiu o limite do modelo. ":"Resposta recebida. ")+saved);
 }catch(e){
  if(e.status===401){session=null;verifiedFor=null;capabilityReport=null;speech.stop("");clearMemory();clearVoice();connection="unknown";try{localStorage.removeItem("pb-mobile-session");}catch{}}
  message("chatStatus",chatAbort.signal.aborted?"Consulta cancelada.":e.status===401?"Sessão vencida. Pareie novamente.":"Consulta não concluída. "+e.message);
 }finally{chatAbort=null;chatting=false;state();void sync();}
});
$("transcribeQuestion").addEventListener("click",async()=>{
 if(!session?.voiceAllowed||!audio||busy||recorder||requesting||voiceBusy||chatting||syncing||pairing||memoryBusy||connection!=="connected")return;
 const current=session,recorded=audio;speech.stop("");voiceBusy=true;cancelRetry();voiceAbort=new AbortController();clearVoice();state();message("voiceStatus","Transcrevendo no computador. O áudio original permanece nesta tela…");
 try{
  const encoded=await base64(recorded);voiceAbort.signal.throwIfAborted();
  const r=await post("/transcribe",{instance:current.instance,audio:{mime:recorded.type,base64:encoded},language:$("voiceLanguage").value},current.token,680000,voiceAbort.signal);
  if(r.instance!==current.instance||typeof r.text!=="string"||!r.text.trim()||r.text.length>40000)throw Error("Transcrição inválida");
  $("voiceTranscript").value=r.text;$("voiceTranscript").hidden=false;$("useVoiceQuestion").hidden=false;message("voiceStatus","Revise a transcrição. A pergunta ainda não foi enviada à IA nem salva.");
 }catch(e){
  if(e.status===401){session=null;verifiedFor=null;capabilityReport=null;clearMemory();connection="unknown";try{localStorage.removeItem("pb-mobile-session");}catch{}}
  message("voiceStatus",voiceAbort.signal.aborted?"Transcrição cancelada. Áudio mantido.":e.message+" Áudio mantido.");
 }finally{voiceAbort=null;voiceBusy=false;state();void sync();}
});
$("cancelVoice").addEventListener("click",()=>voiceAbort?.abort());
$("voiceTranscript").addEventListener("input",state);
$("useVoiceQuestion").addEventListener("click",()=>{
 const text=$("voiceTranscript").value.trim(),question=$("question");
 if(!text||voiceBusy)return;
 if(question.value.trim()||text.length>4000){message("voiceStatus","A pergunta já tem texto ou a transcrição excede 4.000 caracteres. Copie e ajuste o trecho desejado.");return;}
 question.value=text;question.focus();message("voiceStatus","Texto levado à pergunta. Revise e toque Consultar IA local quando desejar.");
});
$("cancelChat").addEventListener("click",()=>chatAbort?.abort());
$("saveAnswer").addEventListener("click",()=>{
 if(!lastAnswer)return;const target=$("text"),value=turnText(lastAnswer);
 if(target.value.trim()||value.length>8000){message("chatStatus","A captura contém texto ou a resposta excede 8.000 caracteres. Copie o trecho que deseja guardar.");return;}
 target.value=value;target.focus();message("chatStatus","Texto levado para captura. Toque em Guardar no aparelho para salvar.");
});
$("sync").addEventListener("click",()=>void sync());
$("save").addEventListener("click",async()=>{if(!db||busy||recorder||voiceBusy)return;const text=$("text").value.trim(),category=$("category").value;if(!text&&!audio){message("captureStatus","Escreva ou grave algo.");return;}const target=captureTarget(session,lastTarget);busy=true;state();
 try{const id=crypto.randomUUID(),payload={captureId:id,category,text,audio:audio?{mime:audio.type,base64:await base64(audio)}:null};await enqueue(db,{id,createdAt:new Date().toISOString(),category,state:"pending",target,payload});$("text").value="";setAudio(null);message("captureStatus","Guardado no aparelho. Aguardando confirmação do PC.");await render();void sync();}
 catch(e){message("captureStatus","Não foi possível guardar; a captura continua nesta tela. "+e.message);}finally{busy=false;state();}
});
$("attachment").addEventListener("change",()=>{const f=$("attachment").files[0];if(f){const t=f.type.split(";")[0];if(f.size>max||!types.includes(t))message("captureStatus","Formato incompatível ou maior que 5 MiB.");else setAudio(new Blob([f],{type:t}));}$("attachment").value="";});
$("discard").addEventListener("click",()=>setAudio(null));
$("record").addEventListener("click",async()=>{
 if(recorder){if(recorder.state!=="inactive")recorder.stop();return;}
 if(requesting||busy||voiceBusy)return;speech.stop("");requesting=true;state();
 try{if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error("Microfone indisponível. Anexe um arquivo de áudio.");stream=await navigator.mediaDevices.getUserMedia({audio:true});
 const preferred=["audio/webm;codecs=opus","audio/ogg;codecs=opus","audio/mp4","audio/webm"].find(t=>MediaRecorder.isTypeSupported(t));const r=new MediaRecorder(stream,{...(preferred?{mimeType:preferred}:{}),audioBitsPerSecond:64000});recorder=r;
 let size=0,chunks=[],start=Date.now(),failed=false;
 r.ondataavailable=e=>{if(e.data.size){size+=e.data.size;if(size<=max)chunks.push(e.data);else if(r.state!=="inactive")r.stop();}};
 r.onerror=()=>{failed=true;if(r.state!=="inactive")r.stop();};
 r.onstop=()=>{clearInterval(recordTimer);stream?.getTracks().forEach(t=>t.stop());stream=null;recorder=null;const type=(r.mimeType||chunks[0]?.type||"").split(";")[0];$("record").textContent="● Gravar áudio";if(!failed&&size&&size<=max&&types.includes(type)){setAudio(new Blob(chunks,{type}));message("captureStatus","Áudio pronto. Guarde no aparelho.");}else message("captureStatus","Gravação inválida ou grande demais. Tente novamente.");state();};
 r.start(1000);$("record").textContent="■ Parar gravação";recordTimer=setInterval(()=>{const seconds=Math.floor((Date.now()-start)/1000);$("record").textContent="■ Parar · "+seconds+"s";if(seconds>=180&&r.state!=="inactive")r.stop();},500);
 }catch(e){stream?.getTracks().forEach(t=>t.stop());stream=null;recorder=null;message("captureStatus",e.message);}finally{requesting=false;state();}
});
$("export").addEventListener("click",async()=>{if(!db)return;try{const rows=(await queueList(db)).filter(r=>r.state==="pending");if(!rows.length){message("syncStatus","Não há pendências para exportar.");return;}const u=URL.createObjectURL(new Blob([JSON.stringify({format:"planb-mobile-pending-v1",rows})],{type:"application/json"}));const a=document.createElement("a");a.href=u;a.download="Plan-B-Capturas-Pendentes.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),3000);message("syncStatus","Arquivo contém texto e áudio privados; guarde em local seguro. A fila continua intacta.");}catch(e){message("syncStatus",e.message);}});
$("persist").addEventListener("click",async()=>{try{if(!navigator.storage?.persist)throw Error("Navegador não oferece esta opção");const ok=await navigator.storage.persist();message("storageStatus",ok?"Armazenamento persistente autorizado pelo navegador. Preserve backups das pendências.":"O navegador não garantiu persistência; exporte pendências importantes.");}catch(e){message("storageStatus",e.message);}});
window.addEventListener("offline",()=>{if(session){connection="retry";state();}});window.addEventListener("online",()=>void sync());document.addEventListener("visibilitychange",()=>{if(document.hidden)cancelRetry();else void sync();});window.addEventListener("pagehide",()=>{if(recorder&&recorder.state!=="inactive")recorder.stop();stream?.getTracks().forEach(t=>t.stop());});
refreshHistory();
try{documentDb=await openDocumentQueue();await refreshDocuments();}catch(e){message("documentStatus","Fila de documentos indisponível. Mantenha o arquivo original.");}
try{db=await openQueue();await render();void sync();}catch(e){message("captureStatus","Armazenamento indisponível. Ative os dados do navegador. "+e.message);}state();
if("serviceWorker" in navigator){try{await navigator.serviceWorker.register("/sw.js");await navigator.serviceWorker.ready;message("storageStatus","Interface offline preparada. Os dados locais podem ser removidos pelo navegador ou sistema; exporte pendências importantes.");}catch{message("storageStatus","Interface offline ainda não disponível; mantenha esta aba aberta.");}}
