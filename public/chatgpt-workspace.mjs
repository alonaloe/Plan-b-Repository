const el=id=>document.getElementById(id);
const field=el("conversation-url"),save=el("save"),remove=el("remove"),refresh=el("refresh"),open=el("open"),status=el("status"),linked=el("linked-state");
const local=location.protocol==="http:"&&location.hostname==="127.0.0.1"&&document.querySelector('meta[name=planb-desktop]')?.content==="local";
let state=null,busy=false;
// Accept only a server-returned canonical private conversation URL for navigation.
const canonical=/^https:\/\/chatgpt\.com\/(?:g\/g-(?:p-)?[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}\/)?c\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
function controls(){
 field.disabled=!local||!state||busy;save.disabled=field.disabled||!field.value.trim();
 remove.disabled=!local||busy||!state?.url;refresh.disabled=!local||busy;
 open.hidden=!state?.url||busy;
 if(open.hidden)open.removeAttribute("href");else open.href="/api/chatgpt-continuity/open?revision="+encodeURIComponent(state.revision);
}
function show(value){
 if(!value||!(value.url===null||typeof value.url==="string"&&canonical.test(value.url))||!(value.revision===null||typeof value.revision==="string"&&/^[0-9a-f-]{36}$/.test(value.revision))||(value.url&&value.revision===null))throw Error("Resposta de vínculo inválida.");
 state=value;linked.textContent=value.url||"Nenhuma conversa vinculada.";
}
async function request(body){
 const r=await fetch("/api/chatgpt-continuity",{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000),...(body?{headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})});
 if(r.status===401)throw Error("Acesso bloqueado. Desbloqueie o Plan-B neste navegador e atualize.");
 if(r.status===409)throw Error("O vínculo mudou ou está indisponível. Atualize antes de confirmar.");
 if(r.status===400)throw Error("Use o endereço privado de uma conversa em chatgpt.com, não um link de compartilhamento.");
 if(!r.ok)throw Error("Vínculo local indisponível.");
 return r.json();
}
async function load(quiet=false){
 if(!local||busy)return;
 busy=true;controls();
 try{show(await request());if(!quiet)status.textContent="Vínculo consultado. Nenhuma conversa foi aberta.";}
 catch(e){state=null;linked.textContent="Vínculo indisponível.";status.textContent=e.message||"Não foi possível consultar o vínculo.";}
 finally{busy=false;controls();}
}
async function modify(url){
 if(!local||busy||!state)return;
 // Show the full private URL in the input; the user explicitly saves or removes it.
 const revision=state.revision;busy=true;controls();
 try{show(await request({url,revision,confirmed:true}));field.value="";status.textContent=url===null?"Vínculo removido. A conversa no ChatGPT não foi alterada.":"Vínculo salvo. Use Retomar conversa para abrir o ChatGPT.";}
 catch(e){state=null;linked.textContent="Atualize o vínculo antes de tentar novamente.";status.textContent=e.message||"Alteração não confirmada.";}
 finally{busy=false;controls();}
}
field.addEventListener("input",controls);
save.addEventListener("click",()=>{if(!save.disabled)void modify(field.value.trim());});
remove.addEventListener("click",()=>{if(!remove.disabled&&confirm("Remover somente o atalho local? A conversa no ChatGPT não será excluída."))void modify(null);});
refresh.addEventListener("click",()=>void load());
window.addEventListener("focus",()=>void load(true));
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")void load(true);});
window.addEventListener("pagehide",()=>{state=null;linked.textContent="Consultando vínculo local…";controls();});
window.addEventListener("pageshow",e=>{if(e.persisted)void load(true);});
if(!local){linked.textContent="Disponível somente no Plan-B local.";status.textContent="Abra a central no computador que executa o Plan-B.";}else void load();
controls();
