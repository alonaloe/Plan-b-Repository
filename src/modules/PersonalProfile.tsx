import {useState,useRef} from "react";
import {UserRound} from "lucide-react";
import {api} from "../api";
export type Profile={format:"plan-b-profile-v1";language:"pt-BR"|"en-US";style:"concise"|"balanced"|"detailed";preferences:string[]};
type Stored={profile:Profile|null;digest:string|null;updatedAt:string|null};
const blank=():Profile=>({format:"plan-b-profile-v1",language:"pt-BR",style:"balanced",preferences:[]});
function parse(raw:string):Profile{
 const p=JSON.parse(raw);
 if(!p||Object.keys(p).sort().join(",")!=="format,language,preferences,style"||p.format!=="plan-b-profile-v1"||!["pt-BR","en-US"].includes(p.language)||!["concise","balanced","detailed"].includes(p.style)||!Array.isArray(p.preferences)||p.preferences.length>12||p.preferences.some((x:unknown)=>typeof x!=="string"||!x.trim()||x.length>300||/[\u0000-\u001f\u007f]/.test(x)))throw Error("Arquivo de perfil inválido");
 return p as Profile;
}
export function ProfileConsent({digest,onChange,disabled}:{digest:string|null;onChange:(d:string|null)=>void;disabled:boolean}){
 const [stored,setStored]=useState<Stored|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function load(){
  setBusy(true);setError("");onChange(null);
  try{setStored(await api.get<Stored>("/api/personal-profile"));}catch(e){setStored(null);setError(e instanceof Error?e.message:"Perfil indisponível");}finally{setBusy(false);}
 }
 return <div style={{display:"grid",gap:5}}><button className="btn" disabled={disabled||busy} onClick={()=>void load()}>Consultar perfil pessoal salvo</button>
  {stored?.profile&&<><label><input type="checkbox" checked={digest===stored.digest&&digest!==null} disabled={disabled||busy} onChange={e=>onChange(e.target.checked?stored.digest:null)}/> Incluir este perfil nesta consulta local</label>
  <div className="small muted">{stored.profile.language} · {stored.profile.style==="concise"?"Direto":stored.profile.style==="detailed"?"Detalhado":"Equilibrado"}<ul>{stored.profile.preferences.map((p,i)=><li key={i} style={{overflowWrap:"anywhere"}}>{p}</li>)}</ul></div></>}
  {stored&&!stored.profile&&<p className="small muted">Nenhum perfil salvo. Configure em Memória pessoal.</p>}
  {error&&<p role="alert">{error}</p>}
 </div>;
}
export default function PersonalProfile(){
 const [current,setCurrent]=useState<Stored|null>(null),[draft,setDraft]=useState<Profile>(blank),[preferences,setPreferences]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const lock=useRef(false),file=useRef<HTMLInputElement>(null);
 const edit=(p:Profile)=>{setDraft(p);setPreferences(p.preferences.join("\n"));};
 async function work(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMessage("");try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"Operação não concluída");}finally{lock.current=false;setBusy(false);}}
 async function load(){await work(async()=>{const r=await api.get<Stored>("/api/personal-profile");setCurrent(r);edit(r.profile??blank());});}
 async function save(remove=false){if(!current)return;await work(async()=>{
  if(remove&&!confirm("Remover o perfil pessoal do banco local? Outras memórias não serão apagadas."))return;
  const p=remove?null:parse(JSON.stringify({...draft,preferences:preferences.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)}));
  const r=await api.post<Stored>("/api/personal-profile",{profile:p,confirmed:true,expectedDigest:current.digest});
  setCurrent(r);edit(r.profile??blank());setMessage(remove?"Perfil removido.":"Perfil salvo no computador.");
 });}
 async function importFile(f:File){await work(async()=>{
  if(f.size>12*1024*1024)throw Error("Arquivo grande demais");
  const raw=await f.text(),data=JSON.parse(raw);
  if(data?.formato==="plan-b-backup-v2"){
   const section=data.personalProfile;
   if(!section||Object.keys(section).sort().join(",")!=="digest,profile,version"||section.version!==1)throw Error("Backup sem seção de perfil válida");
   const p=parse(JSON.stringify(section.profile));
   const profile:Profile={format:p.format,language:p.language,style:p.style,preferences:p.preferences.map(x=>x.trim())};
   if(new Set(profile.preferences).size!==profile.preferences.length)throw Error("Preferências duplicadas");
   const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(profile)));
   const digest=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
   if(digest!==section.digest)throw Error("Integridade do perfil inválida");
   edit(profile);
  }else{
   if(f.size>20000)throw Error("Arquivo de perfil grande demais");
   edit(parse(raw));
  }
  setMessage("Perfil carregado para revisão; ainda não salvo. Revise antes de substituir o atual.");
 });}
 function exportFile(){if(!current?.profile)return;const url=URL.createObjectURL(new Blob([JSON.stringify(current.profile,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="Plan-B-Perfil-Pessoal.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <details className="panel" style={{padding:12,minWidth:0}}><summary style={{cursor:"pointer"}}><UserRound size={16}/> Perfil pessoal do Núcleo</summary><div style={{display:"grid",gap:8,marginTop:12}}>
  <p className="small muted">Preferências editáveis, guardadas apenas no SQLite deste computador. Não são permissões, credenciais ou instruções para executar ações. Só entram nas consultas locais quando você selecionar o perfil.</p>
  <button className="btn" disabled={busy} onClick={()=>void load()}>{current?"Recarregar perfil salvo":"Carregar perfil"}</button>
  {current&&<>
   <label>Idioma<select className="input" value={draft.language} disabled={busy} onChange={e=>setDraft(v=>({...v,language:e.target.value as Profile["language"]}))}><option value="pt-BR">Português (Brasil)</option><option value="en-US">English (US)</option></select></label>
   <label>Estilo<select className="input" value={draft.style} disabled={busy} onChange={e=>setDraft(v=>({...v,style:e.target.value as Profile["style"]}))}><option value="concise">Direto</option><option value="balanced">Equilibrado</option><option value="detailed">Detalhado</option></select></label>
   <label>Preferências e prioridades (uma por linha, até 12)<textarea className="input" value={preferences} disabled={busy} onChange={e=>setPreferences(e.target.value)} maxLength={3612} rows={8} placeholder="Ex.: priorizar o processamento local; mostrar próximos passos."/></label>
   <input ref={file} type="file" accept=".json,application/json" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void importFile(f);}}/>
   <button className="btn" disabled={busy} onClick={()=>file.current?.click()}>Revisar perfil individual ou backup</button>
   <button className="btn btn-accent" disabled={busy} onClick={()=>void save()}>Salvar perfil revisado</button>
   {current.profile&&<><button className="btn" disabled={busy} onClick={exportFile}>Exportar perfil salvo</button><button className="btn" disabled={busy} onClick={()=>void save(true)}>Remover perfil salvo</button></>}
  </>}
  {message&&<p role="status">{message}</p>}
 </div></details>;
}
