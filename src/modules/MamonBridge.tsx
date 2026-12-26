import {useEffect,useRef,useState} from "react";
import {api} from "../api";
import {moneyInput,type Account} from "../mamon";
type Row={date:string;description:string;amountCents:number};
type Preview={digest:string;count:number;added:number;duplicates:number;conflicts:number;totalCents:number;preview:Row[]};
type Reconciliation={count:number;credits:number;debits:number;openingCents:number;closingCents:number;expectedCents:number;differenceCents:number;matched:boolean;currency:string};
type Paper={account:{currency:string;equity:string;cash:string;buyingPower:string};positions:{symbol:string;qty:string|null;marketValue:string|null;unrealizedPL:string|null}[];at:string;mode:string};
type PaperStatus={connected:boolean;busy:boolean;lastRead:string|null;expiresAt:string|null;mode:string};
const pane={padding:14,display:"grid",gap:10,minWidth:0} as const;
const money=(c:number,currency:string)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency}).format(c/100);
function signed(s:string){const v=s.trim(),sign=v.startsWith("-")?-1:1,n=moneyInput(v.replace(/^[-+]/,""));if(n===null)throw Error("Saldo inválido");return sign*n;}
type HistoryFilter={from:string;to:string;query:string;direction:"all"|"credit"|"debit"};
type HistoryResult=HistoryFilter&{currency:string;count:number;credits:number;debits:number;net:number;digest:string;exportable:boolean;page:number;pageCount:number;pageSize:number;rows:Row[]};
function MamonHistory({account}:{account:Account}){
 const current=new Date(),day=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
 const [filter,setFilter]=useState<HistoryFilter>(()=>({from:day(new Date(current.getFullYear(),current.getMonth(),1)),to:day(current),query:"",direction:"all"}));
 const [result,setResult]=useState<HistoryResult|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState(""),[confirmed,setConfirmed]=useState(false);
 const lock=useRef(false);
 const change=(patch:Partial<HistoryFilter>)=>{setFilter(f=>({...f,...patch}));setResult(null);setConfirmed(false);setMsg("");};
 async function task(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMsg("");try{await fn();}catch(e){setMsg(e instanceof Error?e.message:"Falha na consulta");setResult(null);setConfirmed(false);}finally{lock.current=false;setBusy(false);}}
 function search(page:number){void task(async()=>{setConfirmed(false);setResult(await api.post<HistoryResult>("/api/mamon-statement/search",{accountId:account.id,...filter,page}));});}
 function download(){if(!result||!confirmed)return;void task(async()=>{
  const data=await api.post<unknown>("/api/mamon-statement/export",{accountId:account.id,...filter,digest:result.digest,confirmed:true});
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="plan-b-extrato-"+filter.from+"-"+filter.to+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  setConfirmed(false);setMsg("Arquivo gerado localmente.");
 });}
 const fmt=(n:number)=>money(n,account.currency);
 return <section className="panel" style={pane}><h3>Pesquisar histórico completo</h3>
 <p className="small muted">Busca local por descrição (ignora acentos), período e direção. Os totais abrangem todos os resultados, não só a página atual.</p>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:8}}>
 <label>De<input className="input" type="date" style={{width:"100%"}} disabled={busy} value={filter.from} onChange={e=>change({from:e.target.value})}/></label>
 <label>Até<input className="input" type="date" style={{width:"100%"}} disabled={busy} value={filter.to} onChange={e=>change({to:e.target.value})}/></label>
 <label>Movimentos<select className="input" style={{width:"100%"}} disabled={busy} value={filter.direction} onChange={e=>change({direction:e.target.value as HistoryFilter["direction"]})}><option value="all">Todos</option><option value="credit">Entradas</option><option value="debit">Saídas</option></select></label>
 </div><label>Descrição<input className="input" style={{width:"100%"}} maxLength={200} disabled={busy} value={filter.query} onChange={e=>change({query:e.target.value})} placeholder="Ex.: supermercado"/></label>
 <button className="btn btn-accent" disabled={busy||!filter.from||!filter.to||filter.from>filter.to} onClick={()=>search(1)}>Pesquisar extrato</button>
 {result&&<><strong>{result.count} movimentos · {result.currency}</strong><span>Entradas {fmt(result.credits)} · Saídas {fmt(result.debits)} · Líquido {fmt(result.net)}</span>
 <div style={{overflow:"auto",maxHeight:350}}><table style={{width:"100%",textAlign:"left"}}><thead><tr><th>Data</th><th>Descrição</th><th>Valor</th></tr></thead><tbody>{result.rows.map((r,i)=><tr key={i}><td>{r.date}</td><td>{r.description}</td><td>{fmt(r.amountCents)}</td></tr>)}</tbody></table></div>
 <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><button className="chip" disabled={busy||result.page===1} onClick={()=>search(result.page-1)}>Anterior</button><span>Página {result.page} de {result.pageCount}</span><button className="chip" disabled={busy||result.page>=result.pageCount} onClick={()=>search(result.page+1)}>Próxima</button></div>
 {result.exportable&&result.count>0?<><label><input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo exportar os resultados (contêm descrições e valores privados).</label><button className="chip" disabled={busy||!confirmed} onClick={download}>Exportar resultados em JSON</button><p className="small muted">Arquivo de auditoria local, não destinado à reimportação. Não inclui IDs internos.</p></>:result.count>0?<p className="small muted">Reduza o período para exportar até 5 mil movimentos.</p>:null}</>}
 <p className="small muted" role="status">{busy?"Processando…":msg}</p></section>;
}
type ClassificationRow=Row&{id:number;category:string|null;suggestion:string|null;reason:string};
type Classification={currency:string;count:number;page:number;pageCount:number;digest:string;categories:string[];items:ClassificationRow[];summary:{category:string|null;count:number;credits:number;debits:number}[]};
function MamonClassification({account}:{account:Account}){
 const today=new Date(),day=(d:Date)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
 const [from,setFrom]=useState(()=>day(new Date(today.getFullYear(),today.getMonth(),1))),[to,setTo]=useState(()=>day(today)),[result,setResult]=useState<Classification|null>(null),[choices,setChoices]=useState<Record<number,string|null>>({}),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
 const lock=useRef(false);
 const pending=result?.items.filter(r=>Object.prototype.hasOwnProperty.call(choices,r.id)&&choices[r.id]!==r.category)??[];
 async function task(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMsg("");try{await fn();}catch(e){setMsg(e instanceof Error?e.message:"Erro de classificação");setResult(null);setChoices({});}finally{lock.current=false;setBusy(false);}}
 async function load(page:number){const data=await api.post<Classification>("/api/mamon-statement/classify-preview",{accountId:account.id,from,to,page});setResult(data);setChoices({});}
 const search=(page:number)=>void task(()=>load(page));
 const reset=()=>{setResult(null);setChoices({});setMsg("");};
 const fill=()=>{if(!result)return;setChoices(c=>({...c,...Object.fromEntries(result.items.filter(r=>r.category===null&&r.suggestion!==null&&!Object.prototype.hasOwnProperty.call(c,r.id)).map(r=>[r.id,r.suggestion]))}));};
 const save=()=>{if(!result||!pending.length)return;void task(async()=>{const r=await api.post<{updated:number}>("/api/mamon-statement/classify-apply",{accountId:account.id,from,to,page:result.page,digest:result.digest,confirmed:true,choices:pending.map(x=>({id:x.id,category:choices[x.id]}))});await load(result.page);setMsg(r.updated+" categorias atualizadas.");});};
 const fmt=(n:number)=>money(n,account.currency);
 return <section className="panel" style={pane}><h3>Classificar movimentos</h3>
 <p className="small muted">Sugestões por palavras-chave locais. Revise casos ambíguos e confirme as categorias antes de salvar. O extrato original e o saldo não são alterados.</p>
 <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}><label>De<input type="date" className="input" style={{width:"100%"}} disabled={busy||pending.length>0} value={from} onChange={e=>{setFrom(e.target.value);reset();}}/></label><label>Até<input type="date" className="input" style={{width:"100%"}} disabled={busy||pending.length>0} value={to} onChange={e=>{setTo(e.target.value);reset();}}/></label></div>
 <button className="btn btn-accent" disabled={busy||!from||!to||from>to||pending.length>0} onClick={()=>search(1)}>Revisar categorias</button>
 {result&&<><strong>{result.count} movimentos · {result.currency}</strong><h4>Totais por categoria confirmada</h4><div style={{overflow:"auto"}}><table style={{width:"100%",textAlign:"left"}}><thead><tr><th>Categoria</th><th>Qtd.</th><th>Entradas</th><th>Saídas</th></tr></thead><tbody>{result.summary.map(g=><tr key={g.category??""}><td>{g.category??"Sem categoria"}</td><td>{g.count}</td><td>{fmt(g.credits)}</td><td>{fmt(g.debits)}</td></tr>)}</tbody></table></div>
 <button className="chip" disabled={busy||!result.items.some(r=>r.category===null&&r.suggestion!==null&&!Object.prototype.hasOwnProperty.call(choices,r.id))} onClick={fill}>Preencher sugestões desta página</button>
 <div style={{overflow:"auto",maxHeight:450}}><table style={{width:"100%",textAlign:"left"}}><thead><tr><th>Movimento</th><th>Sugestão</th><th>Categoria revisada</th></tr></thead><tbody>{result.items.map(r=><tr key={r.id}><td>{r.date}<br/>{r.description}<br/>{fmt(r.amountCents)}</td><td>{r.suggestion??"—"}<br/><span className="small muted">{r.reason}</span></td><td><select className="input" aria-label={"Categoria do movimento "+r.description} disabled={busy} value={(Object.prototype.hasOwnProperty.call(choices,r.id)?choices[r.id]:r.category)??""} onChange={e=>setChoices(c=>({...c,[r.id]:e.target.value||null}))}><option value="">Sem categoria</option>{result.categories.map(c=><option key={c} value={c}>{c}</option>)}</select></td></tr>)}</tbody></table></div>
 <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><button className="chip" disabled={busy||pending.length>0||result.page===1} onClick={()=>search(result.page-1)}>Anterior</button><span>Página {result.page} de {result.pageCount}</span><button className="chip" disabled={busy||pending.length>0||result.page===result.pageCount} onClick={()=>search(result.page+1)}>Próxima</button></div>
 {pending.length>0&&<><button className="btn btn-accent" disabled={busy} onClick={save}>Confirmar {pending.length} alterações de categoria</button><button className="chip" disabled={busy} onClick={()=>setChoices({})}>Descartar revisão</button></>}
 </>}
 <p role="status" className="small muted">{busy?"Processando…":msg}</p></section>;
}
export function MamonStatements({accounts}:{accounts:Account[]}){
 const [accountId,setAccountId]=useState(""),[csv,setCsv]=useState(""),[preview,setPreview]=useState<Preview|null>(null),[rows,setRows]=useState<Row[]>([]),[total,setTotal]=useState(0),[from,setFrom]=useState(""),[to,setTo]=useState(""),[opening,setOpening]=useState(""),[closing,setClosing]=useState(""),[result,setResult]=useState<Reconciliation|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
 const lock=useRef(false),file=useRef<HTMLInputElement>(null);
 const account=accounts.find(a=>String(a.id)===accountId&&a.kind==="ativo");
 async function task(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMsg("");try{await fn();}catch(e){setMsg(e instanceof Error?e.message:"Erro na operação");}finally{setBusy(false);lock.current=false;}}
 async function refresh(id:number){const r=await api.post<{rows:Row[];total:number}>("/api/mamon-statement/list",{accountId:id});setRows(r.rows);setTotal(r.total);}
 const changeAccount=(v:string)=>{setAccountId(v);setPreview(null);setResult(null);setRows([]);setTotal(0);if(v)void task(()=>refresh(Number(v)));};
 const fmt=(n:number)=>money(n,account?.currency??"USD");
 return <section className="panel" style={pane}>
  <h2>Extratos e conciliação offline</h2><p className="small muted">Use uma conta de ativo criada na aba Contas. CSV normalizado UTF-8: id,date,description,amount. Data AAAA-MM-DD, valor com sinal e ponto decimal; ID estável do lançamento. Não inclua números de conta ou cartão. O arquivo não sai do computador.</p>
  <label>Conta<select className="input" style={{width:"100%"}} value={accountId} disabled={busy} onChange={e=>changeAccount(e.target.value)}><option value="">Selecionar</option>{accounts.filter(a=>a.kind==="ativo").map(a=><option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}</select></label>
  <label>Importar CSV em formato normalizado<input ref={file} type="file" className="input" accept=".csv,text/csv" disabled={busy} onChange={e=>{const f=e.target.files?.[0];setCsv("");setPreview(null);if(f)void task(async()=>{if(f.size>1024*1024)throw Error("Arquivo maior que 1 MiB");setCsv(await f.text());});}}/></label>
  <label>Texto CSV (opcional)<textarea className="input" style={{width:"100%"}} rows={5} disabled={busy} value={csv} placeholder={"id,date,description,amount\nexemplo-001,2026-12-20,Depósito,100.00"} onChange={e=>{setCsv(e.target.value);setPreview(null);}}/></label>
  <button className="chip" disabled={busy||!account||!csv.trim()} onClick={()=>void task(async()=>{setPreview(await api.post<Preview>("/api/mamon-statement/preview",{accountId:account!.id,csv}));})}>Validar e gerar prévia</button>
  {preview&&<div className="panel" style={pane}><strong>{preview.count} lançamentos · {preview.added} novos · {preview.duplicates} duplicados · {preview.conflicts} conflitos</strong><span>Total líquido do arquivo: {fmt(preview.totalCents)}</span><div style={{maxHeight:210,overflow:"auto"}}>{preview.preview.map((r,i)=><div key={i} className="small">{r.date} · {r.description} · {fmt(r.amountCents)}</div>)}</div>{preview.conflicts>0&&<p>IDs com dados diferentes. Corrija o arquivo antes de importar.</p>}<button className="btn btn-accent" disabled={busy||preview.conflicts>0||preview.added===0} onClick={()=>void task(async()=>{const r=await api.post<Preview>("/api/mamon-statement/import",{accountId:account!.id,csv,digest:preview.digest,confirmed:true});setCsv("");if(file.current)file.current.value="";setPreview(null);setResult(null);await refresh(account!.id);setMsg(r.added+" lançamentos importados.");})}>Confirmar importação local</button></div>}
  {account&&<><h3>Conciliação de período</h3><p className="small muted">Compare o saldo inicial e final do extrato com os movimentos importados. Não modifica o saldo manual da conta nem os lançamentos da aba Finanças.</p><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}><label>Início<input className="input" style={{width:"100%"}} type="date" value={from} onChange={e=>{setFrom(e.target.value);setResult(null);}}/></label><label>Fim<input className="input" style={{width:"100%"}} type="date" value={to} onChange={e=>{setTo(e.target.value);setResult(null);}}/></label><label>Saldo inicial<input className="input" style={{width:"100%"}} value={opening} onChange={e=>{setOpening(e.target.value);setResult(null);}}/></label><label>Saldo final<input className="input" style={{width:"100%"}} value={closing} onChange={e=>{setClosing(e.target.value);setResult(null);}}/></label></div><button className="btn btn-accent" disabled={busy||!from||!to} onClick={()=>void task(async()=>setResult(await api.post<Reconciliation>("/api/mamon-statement/reconcile",{accountId:account.id,from,to,openingCents:signed(opening),closingCents:signed(closing)})))}>Conciliar</button>{result&&<div className="panel" style={pane}><strong>{result.matched?"Saldos coincidem":"Diferença encontrada"}</strong><span>{result.count} movimentos · Entradas {fmt(result.credits)} · Saídas {fmt(result.debits)}</span><span>Saldo calculado {fmt(result.expectedCents)} · Diferença {fmt(result.differenceCents)}</span></div>}<h3>Histórico local recente ({rows.length} de {total})</h3><div style={{maxHeight:220,overflow:"auto"}}>{rows.map((r,i)=><div key={i} className="small">{r.date} · {r.description} · {fmt(r.amountCents)}</div>)}</div><MamonHistory key={account.id+":"+total} account={account}/><MamonClassification key={"classify:"+account.id+":"+total} account={account}/></>}
  <p role="status" className="small muted">{busy?"Processando…":msg}</p>
 </section>;
}
export function MamonConnections(){
 const [status,setStatus]=useState<PaperStatus|null>(null),[snapshot,setSnapshot]=useState<Paper|null>(null),[key,setKey]=useState(""),[secret,setSecret]=useState(""),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
 const lock=useRef(false);
 async function refresh(){const s=await api.get<PaperStatus>("/api/alpaca-paper/status");setStatus(s);if(!s.connected)setSnapshot(null);}
 async function task(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMsg("");try{await fn();}catch(e){setMsg(e instanceof Error?e.message:"Erro de conexão");try{await refresh();}catch{}}finally{lock.current=false;setBusy(false);}}
 useEffect(()=>{void task(refresh);},[]);
 useEffect(()=>{if(!status?.connected)return;const timer=window.setInterval(()=>{if(!lock.current)void refresh().catch(()=>{});},10000);return()=>clearInterval(timer);},[status?.connected]);
 return <div style={{display:"grid",gap:12}}>
  <section className="panel" style={pane}><h2>Alpaca Paper</h2><p className="small muted">API oficial de simulação. Somente consulta de saldo virtual e posições. A sessão fica na memória por até uma hora, sem gravar chave no banco, backup ou GitHub. Não use credenciais reais.</p><strong>{status?.connected?"Conectado ao ambiente Paper":"Não conectado"}</strong><a href="https://app.alpaca.markets/" target="_blank" rel="noopener noreferrer">Abrir painel Alpaca</a>
   {!status?.connected&&<><label>Paper API Key ID<input className="input" type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)} style={{width:"100%"}}/></label><label>Paper API Secret<input className="input" type="password" autoComplete="off" value={secret} onChange={e=>setSecret(e.target.value)} style={{width:"100%"}}/></label><button disabled={busy||!key||!secret} className="btn btn-accent" onClick={()=>{const k=key,v=secret;setKey("");setSecret("");void task(async()=>{setSnapshot(await api.post<Paper>("/api/alpaca-paper/connect",{key:k,secret:v,confirmed:true}));await refresh();setMsg("Conexão Paper verificada.");});}}>Conectar e consultar</button></>}
   {status?.connected&&<><button className="btn btn-accent" disabled={busy} onClick={()=>void task(async()=>{setSnapshot(await api.post<Paper>("/api/alpaca-paper/read",{confirmed:true}));await refresh();setMsg("Dados virtuais consultados.");})}>Atualizar dados Paper</button><button className="chip" disabled={busy} onClick={()=>void task(async()=>{await api.post("/api/alpaca-paper/disconnect",{confirmed:true});await refresh();setMsg("Sessão local encerrada.");})}>Desconectar</button></>}
   {snapshot&&<div className="panel" style={pane}><strong>Patrimônio virtual: {snapshot.account.equity} {snapshot.account.currency}</strong><span>Caixa virtual: {snapshot.account.cash} · Poder de compra: {snapshot.account.buyingPower}</span><span className="small muted">Última consulta: {snapshot.at}</span>{snapshot.positions.map((p,i)=><div key={i} className="small">{p.symbol} · qtd {p.qty??"—"} · valor {p.marketValue??"—"} · P/L {p.unrealizedPL??"—"}</div>)}</div>}
   <p role="status" className="small muted">{busy?"Consultando…":msg}</p>
  </section>
  <section className="panel" style={pane}><h2>Outras integrações</h2>{[["SoFi / Coach","Sem API de conta conectada; pesquisa e extrato manual"],["Composer","Pendente de API autorizada"],["QuantConnect LEAN","Pendente de instalação e dados"],["Plaid","Pendente de configuração e consentimento"],["Wealthfront","Referência técnica, sem conector"]].map(([n,s])=><div key={n}><strong>{n}</strong><p className="small muted">{s}</p></div>)}</section>
 </div>;
}

