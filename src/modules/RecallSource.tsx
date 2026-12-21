import {useState} from "react";
import {api} from "../api";
import {useApp} from "../store";
export default function RecallSource({archiveId,cardId,spaceId}:{archiveId?:number;cardId:number|null;spaceId:number|null}){
 const {go}=useApp(),[opened,setOpened]=useState<{title:string;text:string}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 if(archiveId==null)return cardId!=null&&spaceId!=null?<button className="btn" onClick={()=>go({module:"mapas",spaceId,cardId})}>Abrir cartão #{cardId}</button>:null;
 async function open(){setBusy(true);setError("");try{setOpened(await api.get<{title:string;text:string}>("/api/conversationArchives/"+archiveId));}catch(e){setError(e instanceof Error?e.message:"Arquivo indisponível");}finally{setBusy(false);}}
 return <><button className="btn" disabled={busy} onClick={()=>opened?setOpened(null):void open()}>{opened?"Fechar arquivo":busy?"Abrindo…":"Abrir arquivo #"+archiveId}</button>{error&&<p role="alert">{error}</p>}{opened&&<div style={{maxHeight:360,overflow:"auto",whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}><strong>{opened.title}</strong><p>{opened.text}</p></div>}</>;
}
