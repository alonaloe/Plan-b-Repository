import {useState} from "react";
import {Cpu} from "lucide-react";
import {api} from "../api";
type Report={platform:string;arch:string;cores:number;ramTotalMiB:number;ramFreeMiB:number;diskFreeMiB:number|null;ollama:{status:string;models:{name:string;size:number}[]};voice:{ready:boolean;files:{name:string;found:boolean}[]};advisories:string[]};
export default function AISetupPanel(){
 const [r,setR]=useState<Report|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function check(){setBusy(true);setError("");setR(null);try{setR(await api.get<Report>("/api/ai-setup"));}catch(e){setError(e instanceof Error?e.message:"Não foi possível verificar.");}finally{setBusy(false);}}
 return <details className="net-strip" style={{display:"block"}}>
  <summary style={{cursor:"pointer"}}><Cpu size={14}/> <strong>Preparação de IA e voz</strong></summary>
  <div style={{display:"grid",gap:10,marginTop:10}}>
   <p className="small muted">Verifique o computador e os componentes locais. Não instala, executa binários nem altera configurações.</p>
   <button className="btn" disabled={busy} onClick={()=>void check()}>{busy?"Verificando…":"Verificar preparação"}</button>
   {error&&<p role="alert">{error}</p>}
   {r&&<>
    <div className="panel" style={{display:"grid",padding:10,gap:5}}>
     <strong>Recursos do computador</strong><span>{r.platform} · {r.arch} · {r.cores} núcleos lógicos</span><span>RAM livre: {(r.ramFreeMiB/1024).toFixed(1)} de {(r.ramTotalMiB/1024).toFixed(1)} GiB</span><span>Disco livre na unidade Plan-B: {r.diskFreeMiB===null?"indisponível":(r.diskFreeMiB/1024).toFixed(1)+" GiB"}</span>
     {r.advisories.map(a=><span className="small muted" key={a}>{a}</span>)}
    </div>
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
    <p className="small muted">O diagnóstico não prova autenticidade, compatibilidade de GPU, funcionamento dos motores ou isolamento de nuvem. Feche o servidor Desktop antes dos testes de inferência no Launcher.</p>
   </>}
  </div>
 </details>;
}
