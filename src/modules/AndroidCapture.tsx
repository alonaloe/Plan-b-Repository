import {useState} from "react";
import {api,androidBridge,type Card} from "../api";
import {useApp} from "../store";
import {useToast} from "../ui";

/** The quick capture writes to the same core SQLite API used by the other modules. */
export default function AndroidCapture(){
 const {spaces,bump,go}=useApp(),toast=useToast();
 const [text,setText]=useState(""),[space,setSpace]=useState<number|null>(null),[category,setCategory]=useState("Ideia"),[busy,setBusy]=useState(false),[saved,setSaved]=useState<Card|null>(null);
 async function save(e:React.FormEvent){
  e.preventDefault();const body=text.trim();if(!body||busy)return;
  const spaceId=space??spaces[0]?.id;if(!spaceId){toast("Crie um mapa primeiro","erro");return;}
  setBusy(true);try{
   const record=await api.post<Card>("/api/cards",{spaceId,type:"nota",title:body.replace(/\s+/g," ").slice(0,100),body,data:{category,source:"Captura Android"}});
   setSaved(record);setText("");bump();toast("Nota guardada no SQLite do telefone");
  }catch(e){toast(e instanceof Error?e.message:"Não foi possível salvar","erro");}finally{setBusy(false);}
 }
 return <section className="panel" style={{padding:20,display:"grid",gap:12}}>
  <h2>Captura rápida</h2>
  <p className="small muted">Esta nota entra diretamente no banco central do telefone, mesmo sem internet. Importe o backup do PC antes de começar a cadastrar novos registros se ainda precisar migrá-lo.</p>
  <form onSubmit={save} style={{display:"grid",gap:10}}>
   <label>Nota<textarea className="input" rows={5} maxLength={8000} required value={text} onChange={e=>setText(e.target.value)} placeholder="Escreva ou cole sua ideia…" /></label>
   <label>Categoria<select className="input" value={category} onChange={e=>setCategory(e.target.value)}>{["Ideia","Trabalho","Família","Projeto","Pessoal","Outro"].map(c=><option key={c}>{c}</option>)}</select></label>
   <label>Mapa<select className="input" value={space??spaces[0]?.id??""} onChange={e=>setSpace(Number(e.target.value))}>{spaces.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   <button className="btn btn-accent" disabled={busy||!text.trim()||!spaces.length}>{busy?"Guardando…":"Guardar no banco do telefone"}</button>
  </form>
  {saved&&<div role="status"><p>Registro #{saved.id} guardado.</p><button className="btn" onClick={()=>go({module:"mapas",spaceId:saved.spaceId,cardId:saved.id})}>Abrir nota</button></div>}
  <button className="btn" onClick={()=>androidBridge()?.openCapture()}>Notas antigas e captura legada</button>
 </section>;
}
