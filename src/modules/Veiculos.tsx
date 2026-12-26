import {useEffect,useRef,useState} from "react";
import {Car,Plus,Save,Trash2,ExternalLink,MapPin,Search} from "lucide-react";
import {api,type Card} from "../api";
import {useApp} from "../store";
import {googleMapsUrl,type GeoPlace} from "../geo";

const kinds=[["veiculo","Veículos"],["seguro","Seguros"],["manutencao","Manutenção"],["documento","Documentos"],["anuncio","Marketplace"]] as const;
type Kind=typeof kinds[number][0];
type Entry={id:number;kind:Kind;title:string;vehicleId:number|null;make:string;model:string;year:number|null;vin:string;plate:string;odometer:number|null;unit:"mi"|"km";amountCents:number|null;currency:string;date:string;dueDate:string;provider:string;url:string;status:string;notes:string;cardId:number|null;geoId:number|null;transactionId:number|null};
type ListingPreview={digest:string;total:number;skipped:number;items:{index:number;status:"new"|"existing"|"duplicate";place:Pick<Entry,"title"|"make"|"model"|"year"|"odometer"|"unit"|"amountCents"|"currency"|"provider"|"url"|"notes"|"date">}[]};
type Comparison={id:number;title:string;make:string;model:string;year:number|null;odometerKm:number|null;originalOdometer:number|null;originalUnit:string;amountCents:number|null;currency:string;date:string;status:string};
type Tx={id:number;description:string;amountCents:number};
type Draft=Omit<Entry,"id"|"vehicleId"|"year"|"odometer"|"amountCents"|"cardId"|"geoId"|"transactionId">&{vehicleId:string;year:string;odometer:string;amount:string;cardId:string;geoId:string;transactionId:string};
const empty=(kind:Kind):Draft=>({kind,title:"",vehicleId:"",make:"",model:"",year:"",vin:"",plate:"",odometer:"",unit:"mi",amount:"",currency:"USD",date:"",dueDate:"",provider:"",url:"",status:"ativo",notes:"",cardId:"",geoId:"",transactionId:""});
function draftOf(e:Entry):Draft{const {id,amountCents,...rest}=e;return {...rest,vehicleId:String(e.vehicleId??""),year:String(e.year??""),odometer:String(e.odometer??""),amount:amountCents===null?"":(amountCents/100).toFixed(2),cardId:String(e.cardId??""),geoId:String(e.geoId??""),transactionId:String(e.transactionId??"")};}
const money=(e:Entry)=>e.amountCents===null?"Sem valor":new Intl.NumberFormat("pt-BR",{style:"currency",currency:e.currency}).format(e.amountCents/100);
const integer=(s:string)=>s===""?null:/^\d+$/.test(s)&&Number.isSafeInteger(Number(s))?Number(s):NaN;
function cents(s:string){if(!s.trim())return null;const v=s.trim().replace(",",".");if(!/^\d+(\.\d{1,2})?$/.test(v))throw Error("Informe um valor sem separador de milhares, com até duas casas decimais.");return Math.round(Number(v)*100);}
function payload(d:Draft){const {amount,...rest}=d;const year=integer(d.year),odometer=integer(d.odometer);if(Number.isNaN(year)||Number.isNaN(odometer))throw Error("Ano e odômetro devem ser números inteiros.");return {...rest,year,odometer,amountCents:cents(amount),vehicleId:d.kind==="veiculo"?null:integer(d.vehicleId),cardId:integer(d.cardId),geoId:integer(d.geoId),transactionId:integer(d.transactionId)};}
type VehicleReport={vehicle:{id:number;title:string};selectedCount:number;missingAmount:number;undated:number;duplicateLinkedRecords:number;groups:{currency:string;kind:Kind;status:string;count:number;amountCents:number}[];due:{id:number;title:string;kind:Kind;date:string;days:number}[];dueCount:number};
function VehiclePlanning({vehicles,revision,onOpen}:{vehicles:Entry[];revision:Entry[];onOpen:(id:number)=>void}){
 const now=new Date(),day=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
 const [vehicleId,setVehicle]=useState(""),[from,setFrom]=useState(()=>day(new Date(now.getFullYear(),now.getMonth(),1))),[to,setTo]=useState(()=>day(now)),[asOf,setAsOf]=useState(()=>day(now)),[report,setReport]=useState<VehicleReport|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
 const lock=useRef(false);
 useEffect(()=>{setReport(null);setVehicle(old=>revision.some(x=>x.kind==="veiculo"&&String(x.id)===old)?old:"");},[revision]);
 async function load(){if(lock.current)return;lock.current=true;setBusy(true);setMsg("");setReport(null);try{setReport(await api.post<VehicleReport>("/api/vehicle-report",{vehicleId:Number(vehicleId),from,to,asOf}));}catch(e){setMsg(e instanceof Error?e.message:"Relatório indisponível");}finally{lock.current=false;setBusy(false);}}
 const label=(k:Kind)=>kinds.find(x=>x[0]===k)?.[1]??k;
 return <section className="panel" style={{padding:14,display:"grid",gap:9}}><h2>Custos registrados e vencimentos</h2><p className="small muted">Valores cadastrados, não comprovantes de pagamento. Seguros, manutenção e documentos separados por moeda e status; não soma lançamentos financeiros vinculados e não calcula cotação.</p>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:8}}><label>Veículo<select className="input" style={{width:"100%"}} value={vehicleId} disabled={busy} onChange={e=>{setVehicle(e.target.value);setReport(null);}}><option value="">Selecionar</option>{vehicles.map(v=><option key={v.id} value={v.id}>{v.title}</option>)}</select></label><label>Início<input type="date" className="input" style={{width:"100%"}} value={from} disabled={busy} onChange={e=>{setFrom(e.target.value);setReport(null);}}/></label><label>Fim<input type="date" className="input" style={{width:"100%"}} value={to} disabled={busy} onChange={e=>{setTo(e.target.value);setReport(null);}}/></label><label>Referência de vencimentos<input type="date" className="input" style={{width:"100%"}} value={asOf} disabled={busy} onChange={e=>{setAsOf(e.target.value);setReport(null);}}/></label></div>
 <button className="btn btn-accent" disabled={busy||!vehicleId||!from||!to||!asOf||from>to} onClick={()=>void load()}>Gerar relatório do veículo</button>
 {report&&<><strong>{report.vehicle.title} · {report.selectedCount} registros no período</strong><p className="small muted">{report.missingAmount} sem valor · {report.undated} sem data na garagem.</p>{report.duplicateLinkedRecords>0&&<p role="alert">{report.duplicateLinkedRecords} registros compartilham lançamentos financeiros. Revise possíveis duplicidades; totais representam valores registrados, não gastos verificados.</p>}
 <div style={{overflow:"auto"}}><table style={{width:"100%",textAlign:"left"}}><thead><tr><th>Tipo</th><th>Status</th><th>Moeda</th><th>Qtd.</th><th>Valor registrado</th></tr></thead><tbody>{report.groups.map(g=><tr key={g.kind+g.status+g.currency}><td>{label(g.kind)}</td><td>{g.status}</td><td>{g.currency}</td><td>{g.count}</td><td>{new Intl.NumberFormat("pt-BR",{style:"currency",currency:g.currency}).format(g.amountCents/100)}</td></tr>)}</tbody></table></div>
 <h3>Vencidos ou até 30 dias ({report.dueCount})</h3><div style={{maxHeight:220,overflow:"auto",display:"grid",gap:5}}>{report.due.map(r=><button key={r.id} className="chip" onClick={()=>onOpen(r.id)}>{r.title} · {r.date} · {r.days<0?Math.abs(r.days)+" dias vencido":r.days===0?"Hoje":"Em "+r.days+" dias"}</button>)}</div></>}
 <p role="status" className="small muted">{busy?"Calculando…":msg}</p></section>;
}
type InsuranceComparison={id:number;title:string;provider:string;currency:string;amountCents:number;months:number;monthlyCents:number;annualCents:number;date:string;status:string;notes:string};
function InsurancePlanning({rows}:{rows:Entry[]}){
 const available=rows.filter(r=>r.kind==="seguro"&&r.status!=="arquivado"&&r.amountCents!==null);
 const [selected,setSelected]=useState<Record<number,string>>({}),[result,setResult]=useState<InsuranceComparison[]|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
 const lock=useRef(false),ids=Object.keys(selected).map(Number);
 useEffect(()=>{setSelected({});setResult(null);},[rows]);
 const fmt=(n:number,c:string)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:c}).format(n/100);
 async function load(){if(lock.current)return;lock.current=true;setBusy(true);setMsg("");setResult(null);try{const r=await api.post<{items:InsuranceComparison[]}>("/api/insurance-compare",{quotes:ids.map(id=>({id,months:Number(selected[id])}))});setResult(r.items);}catch(e){setMsg(e instanceof Error?e.message:"Comparação indisponível");}finally{lock.current=false;setBusy(false);}}
 return <section className="panel" style={{padding:14,display:"grid",gap:9}}><h2>Comparar seguros por duração</h2><p className="small muted">Informe quantos meses o valor total cadastrado cobre (não use parcela mensal como total de um ano). Equivalentes mensal/anual são aproximações; não verificam coberturas, franquias, taxas ou câmbio.</p>
 <div style={{display:"grid",maxHeight:240,overflow:"auto",gap:7}}>{available.map(r=><div key={r.id} style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><label><input type="checkbox" disabled={busy||ids.length>=10&&!ids.includes(r.id)} checked={ids.includes(r.id)} onChange={e=>{setSelected(old=>{const next={...old};if(e.target.checked)next[r.id]="";else delete next[r.id];return next;});setResult(null);}}/> {r.title} · {money(r)}</label>{ids.includes(r.id)&&<label>Meses do valor total<input className="input" aria-label={"Meses de "+r.title} type="number" min={1} max={60} step={1} value={selected[r.id]} disabled={busy} onChange={e=>{setSelected(old=>({...old,[r.id]:e.target.value}));setResult(null);}}/></label>}</div>)}</div>
 <button className="btn btn-accent" disabled={busy||ids.length<2||ids.some(id=>!/^\d+$/.test(selected[id])||Number(selected[id])<1||Number(selected[id])>60)} onClick={()=>void load()}>Comparar prêmios informados</button>
 {result&&<div style={{overflow:"auto"}}><table style={{width:"100%",textAlign:"left"}}><thead><tr><th>Seguro</th><th>Valor / duração</th><th>Equiv. mensal</th><th>Equiv. anual</th><th>Notas registradas</th></tr></thead><tbody>{result.map(r=><tr key={r.id}><td>{r.title} · {r.provider} · {r.status}</td><td>{fmt(r.amountCents,r.currency)} / {r.months} meses</td><td>{fmt(r.monthlyCents,r.currency)}</td><td>{fmt(r.annualCents,r.currency)}</td><td>{r.notes||"—"}</td></tr>)}</tbody></table></div>}
 <p className="small muted" role="status">{busy?"Calculando…":msg}</p></section>;
}
export default function Veiculos(){
 const {go}=useApp();
 const [rows,setRows]=useState<Entry[]>([]),[cards,setCards]=useState<Card[]>([]),[places,setPlaces]=useState<GeoPlace[]>([]),[txs,setTxs]=useState<Tx[]>([]),[kind,setKind]=useState<Kind>("veiculo"),[draft,setDraft]=useState<Draft>(()=>empty("veiculo")),[id,setId]=useState<number|null>(null),[q,setQ]=useState(""),[compare,setCompare]=useState(""),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
 const [listingRaw,setListingRaw]=useState(""),[listingPreview,setListingPreview]=useState<ListingPreview|null>(null),[listingSelected,setListingSelected]=useState<number[]>([]);
 const [compareIds,setCompareIds]=useState<number[]>([]),[comparison,setComparison]=useState<Comparison[]|null>(null);
 const lock=useRef(false);
 async function refresh(){const [r,c,g,t]=await Promise.all([api.get<Entry[]>("/api/vehicleRecords"),api.get<Card[]>("/api/cards"),api.get<GeoPlace[]>("/api/geoPlaces"),api.get<Tx[]>("/api/transactions")]);setRows(r);setCards(c);setPlaces(g);setTxs(t);setComparison(null);setCompareIds(old=>old.filter(id=>r.some(x=>x.id===id&&x.kind==="anuncio")));}
 async function task(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMsg("");try{await fn();}catch(e){setMsg(e instanceof Error?e.message:"Operação indisponível");}finally{lock.current=false;setBusy(false);}}
 useEffect(()=>{void task(refresh);},[]);
 function setRaw(raw:string){setListingRaw(raw);setListingPreview(null);setListingSelected([]);}
 async function previewListings(raw:string){
  setListingPreview(null);setListingSelected([]);
  const result=await api.post<ListingPreview>("/api/vehicle-listings/preview",{raw});setListingPreview(result);setListingSelected(result.items.filter(x=>x.status==="new").map(x=>x.index));
 }
 async function importListings(){
  if(!listingPreview||!listingSelected.length||!confirm("Importar apenas anúncios selecionados para o armazenamento local? Nenhuma compra ou contato será realizado."))return;
  await task(async()=>{const r=await api.post<{imported:number}>("/api/vehicle-listings/import",{raw:listingRaw,digest:listingPreview.digest,selected:listingSelected,confirmed:true});setRaw("");await refresh();setMsg(r.imported+" anúncios importados.");});
 }
 async function compareListings(){
  await task(async()=>{const r=await api.post<{items:Comparison[]}>("/api/vehicle-compare",{ids:compareIds});setComparison(r.items);});
 }
 function change(k:Kind){setKind(k);setId(null);setDraft(empty(k));setQ("");setCompare("");setComparison(null);setCompareIds([]);setMsg("");}
 function patch<K extends keyof Draft>(k:K,v:Draft[K]){setDraft(d=>({...d,[k]:v}));}
 function select(e:Entry){setId(e.id);setDraft(draftOf(e));setMsg("");}
 const parent=rows.filter(r=>r.kind==="veiculo"),active=rows.find(r=>r.id===id);
 const list=rows.filter(r=>r.kind===kind&&[r.title,r.make,r.model,r.provider,r.notes,r.plate,r.vin].join(" ").toLowerCase().includes(q.toLowerCase().trim())&&(!compare||r.currency===compare));
 if(compare)list.sort((a,b)=>(a.amountCents??Infinity)-(b.amountCents??Infinity)||a.id-b.id);
 const today=new Date(),dateLocal=[today.getFullYear(),String(today.getMonth()+1).padStart(2,"0"),String(today.getDate()).padStart(2,"0")].join("-");
 const due=rows.filter(r=>r.dueDate&&r.dueDate<=dateLocal&&!["concluido","arquivado"].includes(r.status));
 const field=(label:string,key:"title"|"make"|"model"|"year"|"vin"|"plate"|"odometer"|"amount"|"provider"|"url",placeholder="")=><label>{label}<input className="input" style={{width:"100%"}} value={draft[key]} placeholder={placeholder} onChange={e=>patch(key,e.target.value)}/></label>;
 const selector=(label:string,key:"vehicleId"|"cardId"|"geoId"|"transactionId",options:{id:number;label:string}[])=><label>{label}<select className="input" style={{width:"100%"}} value={draft[key]} onChange={e=>patch(key,e.target.value)}><option value="">Nenhum</option>{options.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}</select></label>;
 return <div style={{display:"grid",gap:16}}>
  <div><h1 className="display"><Car size={24}/> Veículos e seguros</h1><p className="muted">Garagem, apólices, manutenção, documentos e anúncios salvos no seu computador.</p></div>
  <div className="panel" style={{padding:12,display:"flex",gap:14,flexWrap:"wrap"}}><strong>{parent.length} veículos</strong><span>{rows.filter(r=>r.kind==="seguro"&&r.status==="ativo").length} seguros ativos</span><span>{due.length} registros com data vencida ou hoje</span><span>{rows.filter(r=>r.kind==="anuncio").length} anúncios salvos</span></div>
  {due.length>0&&<div className="panel" style={{padding:12}}><strong>Revisar vencimentos</strong>{due.map(r=><div key={r.id} style={{marginTop:5}}><button className="chip" onClick={()=>{change(r.kind);select(r);}}>{r.title} — {r.dueDate}</button></div>)}</div>}
  <VehiclePlanning vehicles={parent} revision={rows} onOpen={recordId=>{const r=rows.find(x=>x.id===recordId);if(r){change(r.kind);select(r);}}}/>
  <div className="seg" style={{flexWrap:"wrap"}}>{kinds.map(([k,label])=><button key={k} className={k===kind?"on":""} disabled={busy} onClick={()=>change(k)}>{label}</button>)}</div>
  {kind==="seguro"&&<InsurancePlanning rows={rows}/>}
  {kind==="anuncio"&&<section className="panel" style={{padding:14,display:"grid",gap:8}}>
   <strong>Importar anúncios salvos</strong>
   <p className="muted small">Cole uma lista JSON ou abra um arquivo local (até 200 anúncios e 1 MiB). Use preço como texto decimal, com moeda explícita; não há busca no Marketplace nem visita automática aos links.</p>
   <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}><button className="chip" disabled={busy} onClick={()=>{if(!listingRaw||confirm("Substituir o texto pelo exemplo fictício?"))setRaw(JSON.stringify([{title:"Anúncio fictício",make:"Marca exemplo",model:"Modelo exemplo",year:2015,odometer:90000,unit:"mi",price:"5000.00",currency:"USD",provider:"Fonte informada manualmente",url:"",notes:"Exemplo; substitua pelos dados reais."}],null,2));}}>Modelo JSON</button><label className="small">Arquivo JSON <input className="input" type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void task(async()=>{if(file.size>1024*1024)throw Error("Arquivo maior que 1 MiB.");const raw=await file.text();setRaw(raw);await previewListings(raw);});}}/></label></div>
   <textarea className="input" aria-label="Anúncios em JSON" placeholder="Cole aqui os anúncios em JSON" rows={5} style={{width:"100%"}} maxLength={1024*1024} value={listingRaw} disabled={busy} onChange={e=>setRaw(e.target.value)}/>
   <button className="btn" disabled={busy||!listingRaw.trim()} onClick={()=>void task(()=>previewListings(listingRaw))}>Revisar anúncios</button>
   {listingPreview&&<>
    <p className="small muted">{listingPreview.total} registros · {listingPreview.skipped} inválidos · {listingPreview.items.filter(x=>x.status!=="new").length} repetidos ou existentes · {listingSelected.length} selecionados.</p>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="chip" disabled={busy} onClick={()=>setListingSelected(listingPreview.items.filter(x=>x.status==="new").map(x=>x.index))}>Selecionar novos</button><button className="chip" disabled={busy} onClick={()=>setListingSelected([])}>Limpar seleção</button></div>
    <div style={{display:"grid",gap:7,maxHeight:320,overflow:"auto"}}>{listingPreview.items.map(x=><label key={x.index} className="small" style={{display:"flex",alignItems:"start",gap:8}}><input type="checkbox" checked={listingSelected.includes(x.index)} disabled={busy||x.status!=="new"} onChange={e=>setListingSelected(old=>e.target.checked?[...old,x.index]:old.filter(i=>i!==x.index))}/><span><strong>{x.place.title}</strong> · {x.place.year??"Ano desconhecido"} · {x.place.amountCents===null?"Sem preço":x.place.currency+" "+(x.place.amountCents/100).toFixed(2)} · {x.place.odometer===null?"Sem odômetro":x.place.odometer+" "+x.place.unit}{x.status!=="new"?" · "+(x.status==="existing"?"Já cadastrado":"Repetido no arquivo"):""}<span className="muted" style={{display:"block",overflowWrap:"anywhere"}}>{[x.place.make,x.place.model,x.place.provider,x.place.date,x.place.url,x.place.notes].filter(Boolean).join(" · ")}</span></span></label>)}</div>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn btn-accent" disabled={busy||!listingSelected.length} onClick={()=>void importListings()}>Importar anúncios selecionados</button><button className="btn" disabled={busy} onClick={()=>{setListingPreview(null);setListingSelected([]);}}>Descartar prévia</button></div>
   </>}
   <p className="small muted" role="status">{msg}</p>
  </section>}
  {kind==="anuncio"&&<section className="panel" style={{padding:14,display:"grid",gap:8}}>
   <strong>Comparar anúncios lado a lado</strong><p className="muted small">Selecione de 2 a 10 anúncios cadastrados. Preços são informados, não verificados; moedas não são convertidas. Quilometragem normalizada para referência.</p>
   <div style={{display:"grid",gap:5,maxHeight:190,overflow:"auto"}}>{list.map(r=><label key={r.id} className="small"><input type="checkbox" checked={compareIds.includes(r.id)} disabled={busy||!compareIds.includes(r.id)&&compareIds.length>=10} onChange={e=>{setCompareIds(old=>e.target.checked?[...old,r.id]:old.filter(i=>i!==r.id));setComparison(null);}}/> {r.title} · {money(r)}</label>)}</div>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn btn-accent" disabled={busy||compareIds.length<2} onClick={()=>void compareListings()}>Comparar {compareIds.length} anúncios</button><button className="btn" disabled={busy} onClick={()=>{setCompareIds([]);setComparison(null);}}>Limpar comparação</button></div>
   {comparison&&<div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",textAlign:"left"}}><thead><tr>{["Anúncio","Ano","Preço informado","Odômetro original","Km aproximados","Data","Status"].map(h=><th key={h} style={{padding:6}}>{h}</th>)}</tr></thead><tbody>{comparison.map(r=><tr key={r.id} style={{borderTop:"1px solid var(--line)"}}><td style={{padding:6}}>{r.title}<span className="muted small" style={{display:"block"}}>{r.make} {r.model}</span></td><td>{r.year??"—"}</td><td>{r.amountCents===null?"—":r.currency+" "+(r.amountCents/100).toFixed(2)}</td><td>{r.originalOdometer===null?"—":r.originalOdometer.toLocaleString("pt-BR")+" "+r.originalUnit}</td><td>{r.odometerKm===null?"—":r.odometerKm.toLocaleString("pt-BR")}</td><td>{r.date||"—"}</td><td>{r.status}</td></tr>)}</tbody></table></div>}
  </section>}
  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,310px),1fr))",gap:15,alignItems:"start"}}>
   <section className="panel" style={{padding:14,display:"grid",gap:10}}>
    <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}><Search size={16}/><input aria-label="Buscar registros" className="input" placeholder="Buscar registros" value={q} onChange={e=>setQ(e.target.value)}/><button className="chip" disabled={busy} onClick={()=>{setId(null);setDraft(empty(kind));setMsg("");}}><Plus size={15}/> Novo</button></div>
    {(kind==="anuncio"||kind==="seguro")&&<label>Comparar valores da mesma moeda<select className="input" style={{width:"100%"}} value={compare} onChange={e=>setCompare(e.target.value)}><option value="">Sem ordenação</option>{["USD","BRL","EUR","CAD"].map(c=><option key={c}>{c}</option>)}</select></label>}
    {compare&&<p className="muted small">Ordenado por preço informado. Compare coberturas, frequência, taxas e condição separadamente.</p>}
    {list.length===0&&<p className="muted">Nenhum registro encontrado.</p>}
    <div style={{display:"grid",gap:7,maxHeight:600,overflow:"auto"}}>{list.map(r=><button key={r.id} className="panel" style={{padding:12,textAlign:"left",color:"inherit",cursor:"pointer",borderColor:r.id===id?"var(--accent)":undefined}} onClick={()=>select(r)} disabled={busy}><strong>{r.title}</strong><p className="small muted" style={{margin:4}}>{[r.make,r.model,r.year,r.provider].filter(Boolean).join(" · ")||r.status}</p><span className="small">{money(r)}{r.dueDate?" · Vence "+r.dueDate:""}</span></button>)}</div>
   </section>
   <section className="panel" style={{padding:14,display:"grid",gap:10,minWidth:0}}>
    <h2>{id?"Editar":"Novo registro"} — {kinds.find(k=>k[0]===kind)?.[1]}</h2>
    {field("Título","title")}
    {kind!=="veiculo"&&selector("Veículo associado","vehicleId",parent.map(r=>({id:r.id,label:r.title})))}
    {(kind==="veiculo"||kind==="anuncio")&&<><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>{field("Marca","make")}{field("Modelo","model")}{field("Ano","year")}{field("VIN / chassi","vin")}{field("Placa","plate")}{field("Odômetro","odometer")}</div><label>Unidade<select className="input" value={draft.unit} onChange={e=>patch("unit",e.target.value as Draft["unit"])}><option value="mi">Milhas</option><option value="km">Quilômetros</option></select></label></>}
    {field(kind==="seguro"?"Seguradora / referência da apólice":kind==="anuncio"?"Vendedor / plataforma":"Responsável / referência","provider")}
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>{field("Valor informado","amount","0.00")}<label>Moeda<select className="input" style={{width:"100%"}} value={draft.currency} onChange={e=>patch("currency",e.target.value)}>{["USD","BRL","EUR","CAD"].map(c=><option key={c}>{c}</option>)}</select></label></div>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}><label>Data<input type="date" className="input" style={{width:"100%"}} value={draft.date} onChange={e=>patch("date",e.target.value)}/></label><label>Vencimento / revisão<input type="date" className="input" style={{width:"100%"}} value={draft.dueDate} onChange={e=>patch("dueDate",e.target.value)}/></label></div>
    <label>Status<select className="input" style={{width:"100%"}} value={draft.status} onChange={e=>patch("status",e.target.value)}>{["ativo","pendente","concluido","arquivado"].map(s=><option key={s}>{s}</option>)}</select></label>
    {field("Link externo HTTPS","url","https://...")}
    {selector("Cartão / anexos","cardId",cards.map(c=>({id:c.id,label:c.title})))}
    {selector("Local geográfico","geoId",places.map(g=>({id:g.id,label:g.name})))}
    {selector("Lançamento financeiro existente","transactionId",txs.map(t=>({id:t.id,label:t.description})))}
    <label>Notas (cobertura, histórico, condição, cotação, documentos)<textarea className="input" style={{width:"100%"}} rows={4} maxLength={5000} value={draft.notes} onChange={e=>patch("notes",e.target.value)}/></label>
    <button className="btn btn-accent" disabled={busy||!draft.title.trim()} onClick={()=>void task(async()=>{const body=payload(draft),e=id?await api.patch<Entry>("/api/vehicleRecords/"+id,body):await api.post<Entry>("/api/vehicleRecords",body);await refresh();select(e);setMsg("Registro salvo localmente.");})}><Save size={15}/> Salvar</button>
    {active&&<div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{active.url&&<button className="chip" onClick={()=>{if(confirm("Abrir o link externo salvo em seu navegador?")){const u=new URL(active.url);if(u.protocol==="https:"&&!u.username&&!u.password)window.open(u.href,"_blank","noopener,noreferrer");}}}><ExternalLink size={14}/> Abrir link</button>}{active.cardId&&cards.find(c=>c.id===active.cardId)&&<button className="chip" onClick={()=>{const c=cards.find(c=>c.id===active.cardId)!;go({module:"mapas",spaceId:c.spaceId,cardId:c.id});}}>Abrir cartão</button>}{active.geoId&&places.find(p=>p.id===active.geoId)&&<button className="chip" onClick={()=>{try{const u=googleMapsUrl(places.find(p=>p.id===active.geoId)!,"dir");if(confirm("Enviar o endereço/coordenadas ao Google Maps para abrir a rota?"))window.open(u,"_blank","noopener,noreferrer");}catch(e){setMsg(e instanceof Error?e.message:"Local inválido");}}}><MapPin size={14}/> Rota</button>}{active.transactionId&&<button className="chip" onClick={()=>go({module:"financas"})}>Abrir Finanças</button>}<button className="chip" disabled={busy} onClick={()=>{if(confirm("Excluir este registro? Vínculos serão desfeitos sem apagar os outros registros."))void task(async()=>{await api.del("/api/vehicleRecords/"+active.id);await refresh();setDraft(empty(kind));setId(null);setMsg("Registro excluído.");});}}><Trash2 size={14}/> Excluir</button></div>}
    <p className="small muted" role="status">{busy?"Processando…":msg||"Cadastros manuais; nenhuma compra, cotação ou transação externa é executada."}</p>
   </section>
  </div>
 </div>;
}
