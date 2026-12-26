import {useEffect,useRef,useState,type PointerEvent} from "react";
import {elementRegion,imagePoint,regionFromPoints,validRegion,type ScreenRegion,type Point} from "./screen-region";
import {ScanText} from "lucide-react";
import {useApp} from "../store";

type Capture={width:number;height:number;screenWidth:number;screenHeight:number;x:number;y:number;png:string;at:string;captureKind?:"window"};
type Status={captureAvailable:boolean;windowCaptureAvailable:boolean;windowElementsAvailable:boolean;windowVisualAvailable:boolean;ocrAvailable:boolean;languages:string[]};
type WindowChoice={ticket:string;name:string;title:string};
type WindowElement={role:string;name:string;enabled:boolean;depth:number;bounds:{x:number;y:number;width:number;height:number}};
type ElementSnapshot={items:WindowElement[];scanned:number;truncated:boolean;at:string};
type VisionPreview={ticket:string;model:string;text:string;truncated:boolean;elementCount:number;partial:boolean};
type Preview={ticket:string;text:string;language:string;region?:ScreenRegion};
async function request<T>(action:string,signal:AbortSignal,body?:unknown):Promise<T>{
 const r=await fetch("/api/autocontrol/"+action,{method:body===undefined?"GET":"POST",credentials:"same-origin",headers:body===undefined?undefined:{"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),signal});
 const data=await r.json();if(!r.ok)throw Error(data.error||"AutoControl indisponível");return data as T;
}
export default function CentralScreenOcr(){
 const {bump}=useApp(),[status,setStatus]=useState<Status|null>(null),[image,setImage]=useState<Capture|null>(null),[preview,setPreview]=useState<Preview|null>(null),[text,setText]=useState(""),[title,setTitle]=useState(""),[language,setLanguage]=useState("por+eng"),[busy,setBusy]=useState(""),[note,setNote]=useState("");
 const op=useRef<AbortController|null>(null),live=useRef(false),imgRef=useRef<HTMLImageElement|null>(null),drag=useRef<{id:number;start:Point}|null>(null);
 const [windows,setWindows]=useState<WindowChoice[]>([]),[selectedWindow,setSelectedWindow]=useState(""),[windowExpiry,setWindowExpiry]=useState("");
 const [elements,setElements]=useState<ElementSnapshot|null>(null),[elementFilter,setElementFilter]=useState(""),[aligned,setAligned]=useState(false);
 const [visionTicket,setVisionTicket]=useState<string|null>(null),[visionModels,setVisionModels]=useState<{name:string}[]>([]),[visionModel,setVisionModel]=useState(""),[visionPrompt,setVisionPrompt]=useState("O que está acontecendo nesta janela e quais controles estão disponíveis?"),[vision,setVision]=useState<VisionPreview|null>(null),[visionText,setVisionText]=useState(""),[visionTitle,setVisionTitle]=useState("Análise visual da janela");
 const [region,setRegion]=useState<ScreenRegion|null>(null),[selecting,setSelecting]=useState(false);
 function invalidatePreview(){void discard(preview);setPreview(null);setText("");setTitle("");}
 function chooseRegion(r:ScreenRegion|null){invalidatePreview();setRegion(r);}
 function selectMode(){if(!image)return;chooseRegion({x:0,y:0,width:image.width,height:image.height,sourceWidth:image.width,sourceHeight:image.height});setSelecting(true);setNote("Arraste sobre a captura ou ajuste os valores em pixels.");}
 function pointerDown(e:PointerEvent<HTMLDivElement>){if(!selecting||busy||!image||!imgRef.current||drag.current||e.button!==0)return;e.preventDefault();const start=imagePoint(e.clientX,e.clientY,imgRef.current.getBoundingClientRect(),image.width,image.height);invalidatePreview();drag.current={id:e.pointerId,start};e.currentTarget.setPointerCapture(e.pointerId);}
 function pointerMove(e:PointerEvent<HTMLDivElement>){if(!drag.current||drag.current.id!==e.pointerId||!image||!imgRef.current)return;const point=imagePoint(e.clientX,e.clientY,imgRef.current.getBoundingClientRect(),image.width,image.height);setRegion(regionFromPoints(drag.current.start,point,image.width,image.height));}
 function pointerUp(e:PointerEvent<HTMLDivElement>){if(!drag.current||drag.current.id!==e.pointerId)return;pointerMove(e);drag.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}
 function pointerCancel(){drag.current=null;setRegion(null);setNote("Seleção cancelada; arraste novamente ou volte à captura inteira.");}
 function editRegion(key:"x"|"y"|"width"|"height",v:string){if(!region||v.trim()==="")return;const n=Number(v);if(!Number.isSafeInteger(n))return;const r={...region,[key]:n};if(validRegion(r))chooseRegion(r);}
 function cropCapture(source:Capture,r:ScreenRegion):Capture{
  const img=imgRef.current;if(!img||!img.complete||img.naturalWidth!==source.width||img.naturalHeight!==source.height||!validRegion(r)||r.sourceWidth!==source.width||r.sourceHeight!==source.height)throw Error("Imagem ou região inválida");
  const cv=document.createElement("canvas");cv.width=r.width;cv.height=r.height;const ctx=cv.getContext("2d");if(!ctx)throw Error("Recorte indisponível");
  try{ctx.drawImage(img,r.x,r.y,r.width,r.height,0,0,r.width,r.height);const data=cv.toDataURL("image/png");if(!data.startsWith("data:image/png;base64,"))throw Error("Recorte inválido");return {width:r.width,height:r.height,screenWidth:r.width,screenHeight:r.height,x:0,y:0,png:data.slice(22),at:source.at};}finally{cv.width=0;cv.height=0;}
 }
 useEffect(()=>{live.current=true;const c=new AbortController();request<Status>("screen-ocr-status",c.signal).then(s=>{if(!c.signal.aborted)setStatus(s);}).catch(()=>{if(!c.signal.aborted)setNote("Status do OCR indisponível.");});return()=>{live.current=false;c.abort();op.current?.abort();};},[]);
 async function discard(p:Preview|null){if(p)try{await request("screen-ocr-discard",AbortSignal.timeout(5000),{ticket:p.ticket});}catch{/* expires automatically */}}
 async function run(action:string,fn:(c:AbortController)=>Promise<void>){
  if(op.current)return;const c=new AbortController();op.current=c;setBusy(action);setNote("");
  try{await fn(c);}catch(e){if(live.current&&!c.signal.aborted)setNote(e instanceof Error?e.message:"Operação não concluída.");}
  finally{if(op.current===c){op.current=null;if(live.current){setBusy("");if(c.signal.aborted)setNote("Operação cancelada.");}}}
 }
 async function discardVision(ticket:string|null){if(ticket)try{await request("screen-vision-discard",AbortSignal.timeout(5000),{ticket});}catch{/* expires */}}
 function resetVision(){void discardVision(visionTicket);void discardVision(vision?.ticket||null);setVisionTicket(null);setVision(null);setVisionText("");}
 function clear(){resetVision();setAligned(false);setElements(null);setElementFilter("");void discard(preview);setImage(null);setPreview(null);setText("");setTitle("");setRegion(null);setSelecting(false);drag.current=null;}
 async function capture(){
  if(!window.confirm("Capturar uma vez o monitor principal? Feche dados pessoais e senhas. Você tem 3 segundos para trocar de janela; F12 cancela."))return;
  clear();await run("Capturando…",async c=>{const r=await request<Capture>("capture",c.signal,{confirmed:true});if(!c.signal.aborted&&live.current){setImage(r);setNote("Confira a imagem antes de reconhecer o texto.");}});
 }
 async function listWindows(){
  if(!window.confirm("Listar nomes e títulos de janelas locais? Eles podem conter informações pessoais. Não serão arquivados."))return;
  resetVision();setWindows([]);setSelectedWindow("");setWindowExpiry("");setElements(null);setElementFilter("");setAligned(false);
  await run("Consultando janelas…",async c=>{const r=await request<{items:WindowChoice[];expiresAt:string}>("window-list",c.signal,{confirmed:true});if(live.current&&!c.signal.aborted){setWindows(r.items);setSelectedWindow(r.items[0]?.ticket||"");setWindowExpiry(r.expiresAt);setNote(r.items.length?"Selecione a janela. A lista vale por dois minutos.":"Nenhuma janela principal disponível.");}});
 }
 async function inspectChosenWindow(){
  const chosen=windows.find(w=>w.ticket===selectedWindow);if(!chosen)return;
  if(Date.parse(windowExpiry)<=Date.now()){setWindows([]);setSelectedWindow("");setWindowExpiry("");setNote("Lista expirada; consulte novamente.");return;}
  if(!window.confirm("Identificar controles acessíveis desta janela? Nomes de botões e rótulos podem conter dados pessoais. Troque para a janela em 3 segundos; F12 cancela. Não serão executadas ações nem gravados os resultados."))return;
  clear();setWindows(w=>w.filter(x=>x.ticket!==chosen.ticket));setSelectedWindow("");
  await run("Identificando elementos…",async c=>{const r=await request<ElementSnapshot>("window-elements",c.signal,{ticket:chosen.ticket,confirmed:true});if(live.current&&!c.signal.aborted){setElements(r);setNote(r.items.length?"Leitura de elementos concluída. Os resultados são descritivos e podem mudar.":"Nenhum elemento acessível visível encontrado.");}});
 }
 async function inspectVisualWindow(){
  const chosen=windows.find(w=>w.ticket===selectedWindow);if(!chosen)return;
  if(Date.parse(windowExpiry)<=Date.now()){setWindows([]);setSelectedWindow("");setWindowExpiry("");setNote("Lista expirada; consulte novamente.");return;}
  if(!window.confirm("Capturar imagem e elementos da mesma janela? Feche senhas e dados privados. Alterne para a janela em 3 segundos; F12 cancela. Nada será arquivado automaticamente."))return;
  clear();setWindows(w=>w.filter(x=>x.ticket!==chosen.ticket));setSelectedWindow("");
  await run("Relacionando imagem e elementos…",async c=>{const r=await request<{image:Capture;elements:ElementSnapshot;visionTicket:string|null}>("window-visual",c.signal,{ticket:chosen.ticket,confirmed:true});if(live.current&&!c.signal.aborted){setImage(r.image);setElements(r.elements);setAligned(true);setVisionTicket(r.visionTicket);setNote("Selecione um elemento para destacar sua região e, se desejar, reconhecer o texto. Confira a correspondência visual.");}});
 }
 function chooseElement(x:WindowElement){
  if(!aligned||!image)return;
  const r=elementRegion(x.bounds,image.screenWidth,image.screenHeight,image.width,image.height);
  if(!r){setNote("Região incompatível com a imagem.");return;}
  chooseRegion(r);setSelecting(true);setNote("Região selecionada. Confira a imagem antes de reconhecer o texto.");
 }
 async function captureChosenWindow(){
  const chosen=windows.find(w=>w.ticket===selectedWindow);if(!chosen)return;
  if(Date.parse(windowExpiry)<=Date.now()){setWindows([]);setSelectedWindow("");setWindowExpiry("");setNote("Lista expirada; consulte novamente.");return;}
  if(!window.confirm("Capturar somente a janela selecionada? Troque para ela durante os 3 segundos. F12 cancela. Feche senhas e informações privadas."))return;
  clear();setElements(null);setElementFilter("");setWindows(w=>w.filter(x=>x.ticket!==chosen.ticket));setSelectedWindow("");
  await run("Capturando janela…",async c=>{const r=await request<Capture>("capture-window",c.signal,{ticket:chosen.ticket,confirmed:true});if(live.current&&!c.signal.aborted){setImage(r);setNote("Confira a imagem da janela; alguns aplicativos podem retornar imagem vazia ou incompleta.");}});
 }
 async function detectVisionModels(){
  await run("Consultando modelos locais…",async c=>{
   const r=await fetch("/api/local-ai/models",{credentials:"same-origin",signal:c.signal});const data=await r.json();if(!r.ok)throw Error(data.error||"Ollama indisponível");
   if(live.current&&!c.signal.aborted){setVisionModels(data.models);setVisionModel(data.models[0]?.name||"");setNote(data.models.length?"Escolha um modelo instalado com capacidade visual.":"Nenhum modelo GGUF local instalado.");}
  });
 }
 async function analyzeVision(){
  if(!image||!visionTicket||!visionModel||!visionPrompt.trim()||!window.confirm("Enviar a imagem inteira e até 40 elementos observados somente ao Ollama deste computador? Revise a captura: pode conter dados privados. Sem ação automática ou arquivo."))return;
  void discardVision(vision?.ticket||null);setVision(null);setVisionText("");
  await run("Analisando janela com IA local…",async c=>{
   const r=await request<VisionPreview>("screen-vision-analyze",c.signal,{ticket:visionTicket,image,model:visionModel,prompt:visionPrompt,confirmed:true,localOnlyConfirmed:true});
   if(!live.current||c.signal.aborted){void discardVision(r.ticket);return;}setVision(r);setVisionText(r.text);setVisionTitle("Análise visual da janela");setNote("Revise as conclusões do modelo; podem conter erros ou inferências.");
  });
 }
 async function saveVision(){
  if(!vision||!visionTitle.trim()||!visionText.trim()||!window.confirm("Guardar somente a análise revisada e a identificação técnica da observação na memória local? A imagem e a lista original não serão arquivadas."))return;
  await run("Arquivando análise…",async c=>{const r=await request<{id:number;duplicate:boolean}>("screen-vision-save",c.signal,{ticket:vision.ticket,title:visionTitle,text:visionText,confirmed:true});if(live.current&&!c.signal.aborted){setVision(null);setVisionText("");setNote(r.duplicate?"Análise já arquivada.":"Análise arquivada na memória local (#"+r.id+").");bump();}});
 }
 async function extract(){
  if(!image||selecting&&!region||drag.current||!window.confirm(selecting?"Reconhecer somente a região selecionada neste computador? Nenhuma informação será salva automaticamente.":"Executar OCR local sobre a captura inteira? Nenhuma informação será salva automaticamente."))return;
  void discard(preview);setPreview(null);setText("");setTitle("");
  await run("Reconhecendo…",async c=>{const chosen=selecting?region:null;const input=chosen?cropCapture(image,chosen):image;const r=await request<Preview>("screen-ocr",c.signal,{image:input,language,confirmed:true,localOnlyConfirmed:true,...(chosen?{region:chosen}:{})});if(!live.current||c.signal.aborted){void discard(r);return;}setPreview(r);setText(r.text);setTitle(chosen?"Leitura de região da captura":image.captureKind==="window"?"Leitura de janela":"Leitura da tela");setNote(r.text?"Revise o texto antes de arquivar.":"Nenhum texto reconhecido.");});
 }
 async function save(){
  if(!preview||!title.trim()||!text.trim()||!window.confirm("Arquivar somente o título e o texto revisado na memória local? A imagem não será armazenada."))return;
  await run("Arquivando…",async c=>{const r=await request<{id:number;duplicate:boolean}>("screen-ocr-save",c.signal,{ticket:preview.ticket,title,text,confirmed:true});if(live.current&&!c.signal.aborted){clear();setNote(r.duplicate?"Texto já arquivado.":"Texto arquivado na memória local (#"+r.id+").");bump();}});
 }
 return <section className="panel">
  <header className="panel-head"><h3><ScanText size={16}/> AutoControl · leitura visual da tela</h3></header>
  <div style={{padding:12,display:"grid",gap:10}}>
   <p className="small muted">Captura pontual do monitor principal ou janela selecionada, OCR local e revisão. Sem captura contínua, envio à nuvem ou execução de comandos reconhecidos.</p>
   {status&&!status.captureAvailable&&<p className="muted small">A captura de tela está disponível no Windows.</p>}
   {status&&!status.ocrAvailable&&<p className="muted small">Prepare o Tesseract no Launcher, opção 14, e reinicie o servidor.</p>}
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <button className="btn" disabled={!!busy||!status?.captureAvailable} onClick={()=>void capture()}>Capturar tela</button>
    <button className="btn" disabled={!!busy||!status?.windowCaptureAvailable} onClick={()=>void listWindows()}>Listar janelas</button>
    <button className="btn" disabled={!!busy||!image} onClick={clear}>Descartar</button>
    {busy&&<button className="btn" onClick={()=>op.current?.abort()}>Cancelar espera</button>}
   </div>
   {windows.length>0&&<div style={{display:"grid",gap:8}}>
    <label>Janela <select className="input" style={{maxWidth:"100%"}} disabled={!!busy} value={selectedWindow} onChange={e=>setSelectedWindow(e.target.value)}><option value="">Escolha uma janela</option>{windows.map(w=><option key={w.ticket} value={w.ticket}>{w.name} — {w.title||"Sem título"}</option>)}</select></label>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn btn-accent" disabled={!!busy||!selectedWindow} onClick={()=>void captureChosenWindow()}>Capturar janela escolhida</button><button className="btn" disabled={!!busy||!selectedWindow||!status?.windowElementsAvailable} onClick={()=>void inspectChosenWindow()}>Identificar elementos</button><button className="btn" disabled={!!busy||!selectedWindow||!status?.windowVisualAvailable} onClick={()=>void inspectVisualWindow()}>Imagem + elementos</button><button className="btn" disabled={!!busy} onClick={()=>{resetVision();setWindows([]);setSelectedWindow("");setWindowExpiry("");setElements(null);setElementFilter("");setAligned(false);}}>Limpar lista</button></div>
    <p className="small muted">Mantenha a janela em primeiro plano após confirmar. A captura pode falhar em aplicativos incompatíveis; não há substituição por captura de monitor.</p>
   </div>}
   {elements&&<div style={{display:"grid",gap:8,border:"1px solid var(--line, #46534e)",padding:10,borderRadius:6}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><strong>Elementos da interface · somente leitura</strong><button className="btn" disabled={!!busy} onClick={()=>{resetVision();setElements(null);setElementFilter("");setAligned(false);}}>Descartar elementos</button></div>
    <p className="small muted">{elements.items.length} controles visíveis identificados · {elements.scanned} examinados{elements.truncated?" · lista parcial":""}. Posições relativas à janela, não são coordenadas para clicar. Campos editáveis não exibem seus valores na lista. {aligned?"Imagem e elementos obtidos em sequência na mesma janela; a interface pode mudar. O OCR pode ler texto visível.":""}</p>
    <input className="input" placeholder="Filtrar nome ou tipo" aria-label="Filtrar elementos" value={elementFilter} onChange={e=>setElementFilter(e.target.value)}/>
    <div style={{maxHeight:300,overflow:"auto"}}>{elements.items.map((x,i)=>({x,i})).filter(({x})=>(x.role+" "+x.name).toLocaleLowerCase().includes(elementFilter.toLocaleLowerCase())).map(({x,i})=><div key={i} style={{padding:"7px 0",borderBottom:"1px solid var(--line, #46534e)"}}><strong>{aligned&&i<40?"E"+(i+1)+" · ":""}{x.name||"Sem rótulo"}</strong> <span className="small muted">{x.role} · {x.enabled?"habilitado":"desabilitado"}</span><div className="small muted">x {x.bounds.x}, y {x.bounds.y} · {x.bounds.width} × {x.bounds.height} px</div>{aligned&&image&&<button className="btn" disabled={!!busy} onClick={()=>chooseElement(x)}>Destacar região</button>}</div>)}</div>
   </div>}
   {image&&<>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
     <button className="btn" disabled={!!busy||selecting} onClick={selectMode}>Selecionar região</button>
     <button className="btn" disabled={!!busy||!selecting} onClick={()=>{chooseRegion(null);setSelecting(false);}}>Usar captura inteira</button>
    </div>
    <div onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel} style={{position:"relative",width:"fit-content",maxWidth:"100%",touchAction:selecting&&!busy?"none":"auto",cursor:selecting&&!busy?"crosshair":"default",overflow:"hidden",borderRadius:6}}>
     <img ref={imgRef} draggable={false} src={"data:image/png;base64,"+image.png} alt="Captura local para revisão" style={{display:"block",maxWidth:"100%",maxHeight:420,width:"auto",height:"auto"}}/>
     {selecting&&region&&<div aria-hidden="true" style={{position:"absolute",pointerEvents:"none",left:(region.x/image.width*100)+"%",top:(region.y/image.height*100)+"%",width:(region.width/image.width*100)+"%",height:(region.height/image.height*100)+"%",border:"2px solid #49d4a3",boxSizing:"border-box",boxShadow:"0 0 0 2000px rgba(0,0,0,.55)"}}/>}
    </div>
    {selecting&&<><p className="small muted">Arraste para delimitar a área. Os valores referem-se à imagem capturada, não às coordenadas do mouse.</p>
     {!region&&<button className="btn" disabled={!!busy} onClick={selectMode}>Redefinir região</button>}
     {region&&<div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{(["x","y","width","height"] as const).map(key=><label key={key} className="small">{({x:"X",y:"Y",width:"Largura",height:"Altura"})[key]} <input className="input" type="number" min={key==="x"||key==="y"?0:1} max={key==="x"?region.sourceWidth-region.width:key==="y"?region.sourceHeight-region.height:key==="width"?region.sourceWidth-region.x:region.sourceHeight-region.y} value={region[key]} disabled={!!busy} onChange={e=>editRegion(key,e.target.value)} style={{width:84}}/></label>)}</div>}
    </>}
    <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
     <label>Idioma <select className="input" value={language} disabled={!!busy} onChange={e=>setLanguage(e.target.value)}><option value="por+eng">Português + inglês</option><option value="por">Português</option><option value="eng">Inglês</option></select></label>
     <button className="btn btn-accent" disabled={!!busy||!status?.ocrAvailable||selecting&&!region} onClick={()=>void extract()}>Reconhecer texto</button>
    </div>
   </>}
   {aligned&&image&&<div style={{display:"grid",gap:8,border:"1px solid var(--line, #46534e)",padding:10,borderRadius:6}}>
    <strong>Entender janela com IA local</strong>
    <p className="small muted">Analisa a imagem inteira e até 40 elementos, independentemente do recorte OCR. O modelo pode interpretar incorretamente; nenhuma ação é executada.</p>
    {!visionTicket?<p className="small muted">Observação indisponível para IA visual. Capture uma janela menor ou novamente.</p>:<>
     <button className="btn" disabled={!!busy} onClick={()=>void detectVisionModels()}>Detectar modelos Ollama</button>
     {visionModels.length>0&&<label>Modelo visual instalado <select className="input" value={visionModel} disabled={!!busy} onChange={e=>setVisionModel(e.target.value)}>{visionModels.map(m=><option key={m.name} value={m.name}>{m.name}</option>)}</select></label>}
     <label>Pergunta <textarea className="input" style={{width:"100%"}} maxLength={2000} value={visionPrompt} disabled={!!busy} onChange={e=>setVisionPrompt(e.target.value)}/></label>
     <button className="btn btn-accent" disabled={!!busy||!visionModel||!visionPrompt.trim()} onClick={()=>void analyzeVision()}>Analisar com IA local</button>
     {vision&&<>
      <p className="small muted">{vision.model} · {vision.elementCount} elementos fornecidos{vision.partial?" · inventário parcial":""}{vision.truncated?" · resposta truncada":""}. Revise antes de guardar.</p>
      <label>Título <input className="input" value={visionTitle} maxLength={200} disabled={!!busy} onChange={e=>setVisionTitle(e.target.value)}/></label>
      <label>Análise revisada <textarea className="input" style={{width:"100%",minHeight:160}} maxLength={20000} value={visionText} disabled={!!busy} onChange={e=>setVisionText(e.target.value)}/></label>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn btn-accent" disabled={!!busy||!visionTitle.trim()||!visionText.trim()} onClick={()=>void saveVision()}>Arquivar análise revisada</button><button className="btn" disabled={!!busy} onClick={()=>{void discardVision(vision.ticket);setVision(null);setVisionText("");}}>Descartar análise</button></div>
     </>}
    </>}
   </div>}
   {preview&&<><label>Título <input className="input" value={title} maxLength={200} disabled={!!busy} onChange={e=>setTitle(e.target.value)}/></label>
    <label>Texto revisado<textarea className="input" style={{width:"100%",minHeight:160}} value={text} disabled={!!busy} onChange={e=>setText(e.target.value)}/></label>
    <button className="btn btn-accent" disabled={!!busy||!text.trim()||!title.trim()||new TextEncoder().encode(text).length>128*1024} onClick={()=>void save()}>Arquivar somente o texto</button></>}
   {(busy||note)&&<p className="small" role="status">{busy||note}</p>}
  </div>
 </section>;
}
