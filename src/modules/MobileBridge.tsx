import {useEffect,useRef,useState} from "react";
import {api} from "../api";
import {mobileModules,mobileCapabilities,isMobileModuleAllowed} from "../../desktop/mobile-capabilities.mjs";
type Device={id:string;name:string;createdAt:string;lastSeen:string|null;lastContact:string|null;chatModel?:string|null;memoryAllowed?:boolean;voiceAllowed?:boolean;archiveReadAllowed?:boolean;alertsAllowed?:boolean};
type Probe={state:string;origin?:string;command?:string};
const diagnosticLabels:Record<string,string>={"ready":"Rota Serve privada detectada","not-installed":"Tailscale não encontrado no PC","not-connected":"Tailscale desconectado ou sem nome DNS","not-configured":"Tailscale conectado; falta configurar Serve","conflict":"Configuração existente não corresponde à ponte dedicada","public-funnel":"Funnel público detectado: não ative a ponte","unverified":"Não foi possível verificar a configuração","changed":"Endereço privado mudou","invalid-port":"Porta da ponte inválida","setup-failed":"Serve não configurado; confira o Tailscale"};
type Status={verification?:"verified"|"manual"|null;verifyFailure?:string|null;enabled:boolean;networkMode?:"offline"|"online";localUrl:string|null;phoneUrl:string|null;privateNetwork:boolean;pairExpiresAt:string|null;devices:Device[]};
type Pair={code:string;pairingUrl?:string;expiresAt:string;chatModel?:string|null;memoryAllowed?:boolean;voiceAllowed?:boolean;archiveReadAllowed?:boolean;alertsAllowed?:boolean};
const panel={padding:16,display:"grid",gap:12,minWidth:0} as const;
function permissionSummary(value:Pick<Device,"chatModel"|"memoryAllowed"|"voiceAllowed"|"archiveReadAllowed"|"alertsAllowed">){const c=mobileCapabilities(value);return mobileModules.filter(m=>isMobileModuleAllowed(c,m.key)).map(m=>m.key==="chat"?m.label+" ("+c.chatModel+")":m.label).join(" · ");}
export default function MobileBridge({onImport}:{onImport:()=>void}){
 const [status,setStatus]=useState<Status|null>(null),[origin,setOrigin]=useState(()=>{try{return localStorage.getItem("pb-private-bridge-origin")??"";}catch{return "";}}),[pair,setPair]=useState<Pair|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[backup,setBackup]=useState<File|null>(null);
 const [models,setModels]=useState<{name:string;size:number}[]>([]),[chatModel,setChatModel]=useState(""),[memoryAllowed,setMemoryAllowed]=useState(false),[voiceAllowed,setVoiceAllowed]=useState(false),[archiveReadAllowed,setArchiveReadAllowed]=useState(false),[alertsAllowed,setAlertsAllowed]=useState(false);
 const [probe,setProbe]=useState<Probe|null>(null);
 const lock=useRef(false);
 async function refresh(){const s=await api.get<Status>("/api/mobile-bridge/status");setStatus(s);setPair(current=>current&&s.pairExpiresAt===current.expiresAt?current:null);}
 useEffect(()=>{void refresh().catch(()=>setMessage("Ponte indisponível"));const timer=window.setInterval(()=>{if(!lock.current)void refresh().catch(()=>{});},5000);return()=>clearInterval(timer);},[]);
 async function act(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMessage("");try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"Não foi possível concluir");}finally{lock.current=false;setBusy(false);}}
 const call=(action:string,data:Record<string,unknown>={})=>api.post<Status>("/api/mobile-bridge/"+action,{...data,confirmed:true});
 async function importBackup(){
  if(!backup)return;
  if(backup.size>45*1024*1024)throw Error("Arquivo muito grande");
  const b=JSON.parse(await backup.text());
  if(b?.format!=="planb-mobile-pending-v1"||!Array.isArray(b.rows)||b.rows.length>50)throw Error("Arquivo de pendências inválido");
  let saved=0,failed=0;
  for(const row of b.rows){if(row?.state!=="pending"||!row.payload||row.payload.captureId!==row.id){failed++;continue;}try{await api.post("/api/quick-capture",row.payload);saved++;}catch{failed++;}}
  setMessage(saved+" capturas confirmadas (incluindo duplicatas); "+failed+" não importadas. Preserve o arquivo original até conferir.");onImport();
 }
 return <section className="panel" style={panel}>
 <h2>Ponte celular</h2><strong>{status?.enabled?"Ponte ativa — captura e consulta opcional":status?"Ponte desligada":"Verificando…"}</strong>
 <p className="small">Modo do computador: <strong>{status?.networkMode==="online"?"Online":status?.networkMode==="offline"?"Offline":"Verificando"}</strong> · {status?.privateNetwork?(status.verification==="verified"?"Serve verificado no PC (alcance externo não testado)":"Endereço informado manualmente (privacidade não verificada)"):status?.enabled?"Teste local":"Ponte precisa ser ativada"}</p>
 <p className="small muted">O telefone usa uma página separada, com fila offline. O servidor recebe novas capturas autorizadas. Opcionalmente, um vínculo pode consultar um modelo local, com acesso opcional apenas à busca e seleção de trechos de memória. A leitura integral de conversas arquivadas exige autorização separada. Não libera arquivos do sistema, AutoControl ou outras APIs do PC. Sessões e códigos terminam quando a ponte fecha. Com a página do celular aberta, o envio é retomado após falha temporária; após reiniciar o PC, reative a ponte e gere um novo link ou código. A fila do mesmo endereço permanece no aparelho.</p>
 {status?.verifyFailure&&<p role="status">Ponte verificada desligada: {diagnosticLabels[status.verifyFailure]??"Configuração mudou"}. Confira novamente antes de reativar.</p>}
 {!status?.enabled?<>
 <h3>Conexão privada guiada</h3>
 <button className="btn" disabled={busy||!status} onClick={()=>void act(async()=>{setProbe(await api.get<Probe>("/api/mobile-bridge/diagnostics"));})}>Verificar Tailscale neste PC</button>
 {probe&&<div className="panel" style={panel}>
 <strong>{diagnosticLabels[probe.state]??"Configuração não verificada"}</strong>
 {probe.origin&&<span className="small">{probe.origin}</span>}
 {probe.state==="not-installed"&&<p className="small">Instale o Tailscale no computador e no celular. Conecte ambos à mesma rede privada e volte para verificar.</p>}
 {probe.state==="not-configured"&&<><p className="small">Configure automaticamente a rota HTTPS privada para a ponte. O Plan-B verifica novamente se Serve está vazio; não usa Funnel nem substitui rotas detectadas. A rota Serve permanece no Tailscale enquanto a ponte fica desligada.</p><button className="btn btn-accent" disabled={busy||status?.networkMode!=="online"} onClick={()=>void act(async()=>{setProbe(await api.post<Probe>("/api/mobile-bridge/configure-private",{confirmed:true}));})}>Configurar Serve privado</button>{status?.networkMode!=="online"&&<span className="small">Ative o modo Online do Desktop primeiro.</span>}</>}
 {probe.command&&<details><summary>Alternativa manual (terminal)</summary><p className="small">Pode ser necessário habilitar HTTPS na conta Tailscale. Não use Funnel. Depois verifique novamente.</p><input className="input" readOnly value={probe.command} style={{width:"100%"}}/><button className="chip" disabled={busy} onClick={()=>void act(async()=>{await navigator.clipboard.writeText(probe.command!);setMessage("Comando copiado. Execute no terminal do PC e verifique novamente.");})}>Copiar comando de configuração</button></details>}
 {probe.state==="ready"&&<button className="btn btn-accent" disabled={busy||status?.networkMode!=="online"} onClick={()=>void act(async()=>{setStatus(await call("start-verified"));setPair(null);setProbe(null);})}>Ativar ponte verificada</button>}
 {probe.state==="ready"&&status?.networkMode!=="online"&&<span className="small">Ative o modo Online do Desktop para conectar o celular.</span>}
 </div>}
 <details><summary>Configuração manual ou teste no PC</summary><label>URL privada Tailscale (opcional para teste local)<input className="input" style={{width:"100%"}} value={origin} onChange={e=>setOrigin(e.target.value)} placeholder="https://seu-pc.sua-rede.ts.net"/></label><button className="btn btn-accent" disabled={busy||!status||!!origin.trim()&&status.networkMode!=="online"} onClick={()=>void act(async()=>{const s=await call("start",{origin:origin.trim()});setStatus(s);if(s.privateNetwork&&s.phoneUrl)try{localStorage.setItem("pb-private-bridge-origin",s.phoneUrl);}catch{}setPair(null);})}>{origin.trim()?"Ativar ponte manual (não verificada)":"Ativar teste no próprio PC"}</button></details></>:<>
 <p className="small">Endereço: <a href={status.phoneUrl??"#"} target="_blank" rel="noreferrer">{status.phoneUrl}</a></p>
 {status.phoneUrl&&<button className="chip" disabled={busy} onClick={()=>void act(async()=>{await navigator.clipboard.writeText(status.phoneUrl!);setMessage("Endereço copiado.");})}>Copiar endereço do celular</button>}
 {status.verification==="verified"&&<p className="small muted">Configuração Serve monitorada a cada 10 segundos. Se a rota mudar ou deixar de ser verificável, o Plan-B fecha a ponte e revoga sessões. O acesso real deve ser testado no telefone.</p>}
 {status.privateNetwork&&status.verification!=="verified"&&<p className="small muted">Configure o Tailscale Serve para HTTPS privado apontando apenas para 127.0.0.1:4190. A configuração do serviço externo não é automática; não use Funnel nem encaminhe a porta principal 4187.</p>}
 <details><summary>Medir a conexão no telefone</summary><p className="small">Abra a página da ponte no aparelho já vinculado e expanda Diagnóstico da conexão com o PC. O teste mede até três confirmações da ponte; o resultado aparece somente no telefone. O último contato do aparelho aparece abaixo. Não mede a inferência da IA nem comprova que o acesso externo é privado.</p></details>
 <h3>Permissão do próximo dispositivo</h3>
 <label>Modelo para consulta (opcional)<select className="input" style={{width:"100%"}} value={chatModel} onChange={e=>{setChatModel(e.target.value);setMemoryAllowed(false);setVoiceAllowed(false);}}><option value="">Somente captura</option>{models.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}</select></label>
 <button className="btn" disabled={busy} onClick={()=>void act(async()=>{const r=await api.get<{models:{name:string;size:number}[]}>("/api/local-ai/models");setModels(r.models);setChatModel("");setMemoryAllowed(false);setVoiceAllowed(false);setMessage(r.models.length?"Selecione um modelo para permitir consultas.":"Nenhum modelo GGUF local encontrado.");})}>Consultar modelos instalados no PC</button>
 <label><input type="checkbox" checked={memoryAllowed} disabled={!chatModel||busy} onChange={e=>setMemoryAllowed(e.target.checked)}/> Permitir que este aparelho pesquise trechos da memória pessoal</label>
 <label><input type="checkbox" checked={voiceAllowed} disabled={!chatModel||busy} onChange={e=>setVoiceAllowed(e.target.checked)}/> Permitir transcrição de perguntas por áudio no PC</label>
 <label><input type="checkbox" checked={archiveReadAllowed} disabled={busy} onChange={e=>setArchiveReadAllowed(e.target.checked)}/> Permitir pesquisar e abrir conversas completas da Memória central (incluindo importadas)</label>
 <p className="small muted">A transcrição requer Whisper e FFmpeg preparados no PC. O áudio de pergunta não é salvo automaticamente. Autorize somente em aparelho de confiança. Sem esta opção, a consulta não acessa a memória. Mesmo quando autorizada, a IA recebe apenas fontes selecionadas no celular; não executa ações.</p>
 <label><input type="checkbox" checked={alertsAllowed} disabled={busy} onChange={e=>setAlertsAllowed(e.target.checked)}/> Permitir consultar títulos e prazos das pendências do Autopilot (somente leitura)</label>
 <button className="btn btn-accent" disabled={busy} onClick={()=>void act(async()=>{setPair(await api.post<Pair>("/api/mobile-bridge/pair",{confirmed:true,chatModel:chatModel||null,memoryAllowed:!!chatModel&&memoryAllowed,voiceAllowed:!!chatModel&&voiceAllowed,archiveReadAllowed,alertsAllowed}));})}>Gerar link e código de pareamento</button>
 {pair&&<div className="panel" style={panel}>{pair.pairingUrl&&<><button className="btn btn-accent" disabled={busy} onClick={()=>void act(async()=>{await navigator.clipboard.writeText(pair.pairingUrl!);setMessage("Link temporário copiado. Abra no telefone de confiança e toque em Vincular.");})}>Copiar link temporário de pareamento</button><p className="small">Transfira o link somente por um meio privado. Ele contém o código de uso único. Cole na barra de endereço do mesmo navegador do telefone para manter a fila; o vínculo exige confirmação no aparelho.</p></>}<label>Código válido por 10 minutos<input className="input" readOnly value={pair.code} style={{width:"100%"}}/></label><button className="chip" onClick={()=>void act(async()=>{await navigator.clipboard.writeText(pair.code);setMessage("Código copiado.");})}>Copiar código</button><span className="small muted">Permissões: {permissionSummary(pair)}. Não compartilhe o código. Expira em {new Date(pair.expiresAt).toLocaleTimeString("pt-BR")} ou após o primeiro vínculo.</span></div>}
 <h3>Dispositivos vinculados ({status.devices.length})</h3>
 {status.devices.map(d=><div key={d.id} style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><span>{d.name} · {permissionSummary(d)} · {d.lastSeen?"Último envio "+new Date(d.lastSeen).toLocaleString("pt-BR"):"Sem envios"} · {d.lastContact?"Último contato "+new Date(d.lastContact).toLocaleString("pt-BR"):"Sem contato verificado"}</span><button className="chip" disabled={busy} onClick={()=>void act(async()=>{setStatus(await call("revoke",{id:d.id}));})}>Revogar</button></div>)}
 <button className="btn" disabled={busy} onClick={()=>void act(async()=>{setStatus(await call("stop"));setPair(null);})}>Desligar ponte e revogar sessões</button>
 </>}
 <h3>Recuperar pendências exportadas</h3>
 <p className="small muted">Se o telefone estiver sem conexão, transfira manualmente seu JSON de pendências por um meio privado. A importação local é idempotente e mantém o arquivo original intacto.</p>
 <input type="file" className="input" accept=".json,application/json" disabled={busy} onChange={e=>setBackup(e.target.files?.[0]??null)}/>
 <button className="btn" disabled={busy||!backup} onClick={()=>void act(importBackup)}>Importar pendências selecionadas</button>
 {message&&<p role="status">{message}</p>}
 </section>;
}
