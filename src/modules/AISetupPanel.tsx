import {useRef,useState} from "react";
import {Cpu} from "lucide-react";
import {api} from "../api";
type Folder={id:string;path:string;state:"ready"|"missing"|"blocked"};
type Report={platform:string;arch:string;cores:number;ramTotalMiB:number;ramFreeMiB:number;diskFreeMiB:number|null;ollama:{status:string;models:{name:string;size:number}[]};voice:{ready:boolean;files:{name:string;found:boolean}[]};folders?:Folder[];documents?:{pdfText:boolean;imageOcr:boolean;pdfOcr:boolean};advisories:string[]};
const folderLabels={ready:"Disponível",missing:"Ausente",blocked:"Bloqueada ou redirecionada"};
export default function AISetupPanel(){
 const [r,setR]=useState<Report|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const lock=useRef(false);
 async function check(prepare=false){
  if(lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{
   if(prepare)await api.post("/api/ai-setup/prepare-folders",{confirmed:true});
   setR(await api.get<Report>("/api/ai-setup"));
  }catch(e){setError(e instanceof Error?e.message:"Não foi possível verificar.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <details className="net-strip" style={{display:"block"}} onToggle={e=>{if(e.currentTarget.open&&!r&&!lock.current)void check();}}>
  <summary style={{cursor:"pointer"}}><Cpu size={14}/> <strong>Preparação local · IA, voz e documentos</strong></summary>
  <div style={{display:"grid",gap:10,marginTop:10}}>
   <p className="small muted">Verificação dos componentes locais. Nenhum instalador ou modelo é baixado automaticamente.</p>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <button className="btn" disabled={busy} onClick={()=>void check()}>{busy?"Verificando…":"Atualizar diagnóstico"}</button>
    <button className="btn" disabled={busy} onClick={()=>void check(true)}>Preparar pastas locais</button>
   </div>
   {error&&<p role="alert">{error}</p>}
   {r&&<>
    <div className="panel" style={{display:"grid",padding:10,gap:5}}>
     <strong>Recursos do computador</strong><span>{r.platform} · {r.arch} · {r.cores} núcleos lógicos</span><span>RAM livre: {(r.ramFreeMiB/1024).toFixed(1)} de {(r.ramTotalMiB/1024).toFixed(1)} GiB</span><span>Disco livre na unidade Plan-B: {r.diskFreeMiB===null?"indisponível":(r.diskFreeMiB/1024).toFixed(1)+" GiB"}</span>
     {r.advisories.map(a=><span className="small muted" key={a}>{a}</span>)}
    </div>
    {r.folders&&<div className="panel" style={{display:"grid",padding:10,gap:5}}>
     <strong>Pastas da instalação</strong>
     {r.folders.map(f=><div key={f.id} style={{display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><code className="small">{f.path}</code><span className="small" role="status">{folderLabels[f.state]}</span></div>)}
     {r.folders.some(f=>f.state==="blocked")&&<span className="small" role="alert">Revise a pasta bloqueada no Windows. O Plan-B não segue redirecionamentos nem substitui arquivos existentes.</span>}
    </div>}
    <div className="panel" style={{padding:10,display:"grid",gap:5}}>
     <strong>Ollama</strong><span>{r.ollama.status==="models-found"?"Modelos GGUF detectados":r.ollama.status==="no-local-models"?"Serviço responde, mas não encontrou modelo local compatível":"Serviço indisponível ou resposta inválida"}</span>
     {r.ollama.models.map(m=><span className="small" key={m.name}>{m.name} · {(m.size/1024/1024).toFixed(0)} MiB em disco</span>)}
     <a href="https://ollama.com/download/windows" target="_blank" rel="noreferrer">Instalação oficial do Ollama</a><a href="https://docs.ollama.com/faq" target="_blank" rel="noreferrer">Configurar somente local e reiniciar</a>
    </div>
    <div className="panel" style={{padding:10,display:"grid",gap:5}}>
     <strong>Voz local · {r.voice.ready?"arquivos encontrados":"preparação pendente"}</strong>
     {r.voice.files.map(f=><span key={f.name}>{f.name} — {f.found?"Encontrado":"Ausente ou inválido"}</span>)}
     <p className="small muted">Coloque arquivos oficiais e DLLs em Dados/Voz; use Preparar-Voz.cmd ou a opção 10 do Launcher atualizado.</p>
     <a href="https://github.com/ggml-org/whisper.cpp/releases" target="_blank" rel="noreferrer">Whisper.cpp</a><a href="https://ffmpeg.org/download.html" target="_blank" rel="noreferrer">FFmpeg</a><a href="https://huggingface.co/ggerganov/whisper.cpp/tree/main" target="_blank" rel="noreferrer">Modelo ggml-base.bin multilíngue</a>
    </div>
    {r.documents&&<div className="panel" style={{padding:10,display:"grid",gap:6}}>
     <strong>Motores de documentos</strong>
     {([["PDF — texto",r.documents.pdfText],["OCR — imagem",r.documents.imageOcr],["OCR — PDF",r.documents.pdfOcr]] as const).map(([label,available])=><div key={label} style={{display:"flex",justifyContent:"space-between",gap:8}}><span>{label}</span><span className="small">{available?"Motor encontrado":"Pendente"}</span></div>)}
     <span className="small muted">Coloque o Poppler completo em Dados/Documentos/Poppler/bin e o Tesseract com tessdata em Dados/Documentos/Tesseract. Atualize o diagnóstico após terminar a cópia; não é necessário reiniciar para detectar motores portáteis.</span>
    </div>}
    <p className="small muted">A presença dos arquivos não comprova autenticidade, idiomas instalados, funcionamento dos motores ou isolamento de nuvem. Execute apenas componentes confiáveis. Feche o servidor Desktop antes dos testes de inferência no Launcher.</p>
   </>}
  </div>
 </details>;
}
