import {useState} from "react";
import {api} from "../api";
import {useApp} from "../store";
type DocumentOrigin={method:string;page:number|null;state:"available"|"missing";cardId?:number;spaceId?:number;fileId?:number;name?:string};
type ArchiveDetail={title:string;text:string;documentOrigin?:DocumentOrigin};
export default function RecallSource({archiveId,cardId,spaceId}:{archiveId?:number;cardId:number|null;spaceId:number|null}){
 const {go}=useApp(),[opened,setOpened]=useState<ArchiveDetail|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 if(archiveId==null)return cardId!=null&&spaceId!=null?<button className="btn" onClick={()=>go({module:"mapas",spaceId,cardId})}>Abrir cartão #{cardId}</button>:null;
 async function open(){setBusy(true);setError("");try{setOpened(await api.get<ArchiveDetail>("/api/conversationArchives/"+archiveId));}catch(e){setError(e instanceof Error?e.message:"Arquivo indisponível");}finally{setBusy(false);}}
 return <><button className="btn" disabled={busy} onClick={()=>opened?setOpened(null):void open()}>{opened?"Fechar arquivo":busy?"Abrindo…":"Abrir arquivo #"+archiveId}</button>{error&&<p role="alert">{error}</p>}{opened&&<div style={{maxHeight:360,overflow:"auto",whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}><strong>{opened.title}</strong>{opened.documentOrigin&&<div className="small" style={{display:"grid",gap:6,marginTop:8}}><span>{opened.documentOrigin.method==="ocr"?"OCR revisado":"Texto extraído"} · {opened.documentOrigin.page===null?"Imagem original":"Página "+opened.documentOrigin.page}</span>{opened.documentOrigin.state==="available"?<><a href={"/api/files/"+opened.documentOrigin.fileId} download={opened.documentOrigin.name}>Baixar documento original</a>{opened.documentOrigin.cardId!=null&&opened.documentOrigin.spaceId!=null&&<button className="btn" onClick={()=>go({module:"mapas",spaceId:opened.documentOrigin!.spaceId!,cardId:opened.documentOrigin!.cardId!})}>Abrir cartão do documento</button>}</>:<p>Original não disponível nesta instalação. O texto permanece guardado.</p>}</div>}<p>{opened.text}</p></div>}</>;
}
