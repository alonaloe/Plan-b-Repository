import {createHash} from "node:crypto";
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const hash=s=>createHash("sha256").update(s).digest("hex");
export const validDay=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const validCents=n=>Number.isSafeInteger(n)&&Math.abs(n)<=100000000000;
export function parseStatement(text){
 if(typeof text!=="string"||Buffer.byteLength(text)>1024*1024||!text.trim())fail(400,"CSV vazio ou maior que 1 MiB");
 const rows=[];let row=[],field="",state="start";text=text.replace(/^\uFEFF/,"").replace(/\r\n/g,"\n").replace(/\r/g,"\n");
 const end=()=>{row.push(field);field="";state="start";};
 const line=()=>{end();if(row.some(v=>v!==""))rows.push(row);row=[];if(rows.length>2001)fail(400,"Máximo de 2 mil lançamentos");};
 for(const c of text){
  if(state==="quoted"){if(c==='"')state="after";else field+=c;continue;}
  if(state==="after"){if(c==='"'){field+='"';state="quoted";continue;}if(c===","){end();continue;}if(c==="\n"){line();continue;}fail(400,"CSV com aspas inválidas");}
  if(c==='"'){if(state!=="start")fail(400,"CSV com aspas inválidas");state="quoted";continue;}
  if(c===","){end();continue;}if(c==="\n"){line();continue;}field+=c;state="bare";
 }
 if(state==="quoted")fail(400,"CSV com aspas não fechadas");if(row.length||field||state==="after")line();
 const header=rows.shift()?.map(v=>v.trim().toLowerCase());
 if(JSON.stringify(header)!==JSON.stringify(["id","date","description","amount"]))fail(400,"Cabeçalho obrigatório: id,date,description,amount");
 if(!rows.length)fail(400,"Nenhum lançamento");
 const distinct=new Set();
 return rows.map((r,i)=>{
  const [externalId,date,description,amount]=r.map(s=>s.trim());
  if(r.length!==4||!externalId||externalId.length>200||!validDay(date)||!description||description.length>500||!/^[-+]?\d+(\.\d{1,2})?$/.test(amount))fail(400,"Linha "+(i+2)+" inválida");
  const amountCents=Math.round(Number(amount)*100);if(!validCents(amountCents)||amountCents===0)fail(400,"Valor inválido na linha "+(i+2));
  const key=hash(externalId);if(distinct.has(key))fail(400,"ID repetido no CSV; cada lançamento requer identificador estável");distinct.add(key);
  return {key,date,description,amountCents};
 });
}
export function statementPreview(accountId,parsed,existing){
 const old=new Map(existing.filter(r=>r.accountId===accountId).map(r=>[r.key,r]));
 let duplicates=0,conflicts=0;const fresh=[];
 for(const r of parsed){const e=old.get(r.key);if(!e)fresh.push(r);else if(e.date===r.date&&e.description===r.description&&e.amountCents===r.amountCents)duplicates++;else conflicts++;}
 const totalCents=parsed.reduce((n,r)=>n+r.amountCents,0);
 return {digest:hash(JSON.stringify([accountId,parsed])),count:parsed.length,added:fresh.length,duplicates,conflicts,totalCents,preview:parsed.slice(0,50),fresh};
}
// Local history: exact cent totals, bounded pages and an exportable snapshot.
export function statementHistory(account,rows,input,exporting=false){
 const keys=exporting?"accountId,confirmed,digest,direction,from,query,to":"accountId,direction,from,page,query,to";
 if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).sort().join(",")!==keys||
 input.accountId!==account.id||!["all","credit","debit"].includes(input.direction)||
 typeof input.query!=="string"||input.query.length>200||
 !validDay(input.from)||!validDay(input.to)||input.from>input.to||
 (!exporting&&(!Number.isSafeInteger(input.page)||input.page<1||input.page>1000000))||
 (exporting&&(input.confirmed!==true||typeof input.digest!=="string"||!(/^[a-f0-9]{64}$/).test(input.digest))))fail(400,"Filtros ou confirmação inválidos");
 const norm=s=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
 const query=norm(input.query),selected=[];let credits=0,debits=0;
 const add=(a,b)=>{const result=a+b;if(!Number.isSafeInteger(result))fail(409,"Total excede precisão segura");return result;};
 for(const r of rows){
  if(r.accountId!==account.id)continue;
  if(!validDay(r.date)||typeof r.description!=="string"||!validCents(r.amountCents)||r.amountCents===0||!Number.isSafeInteger(r.id))fail(409,"Extrato cadastrado inválido");
  if(r.date<input.from||r.date>input.to||!norm(r.description).includes(query)||(input.direction==="credit"&&r.amountCents<0)||(input.direction==="debit"&&r.amountCents>0))continue;
  selected.push(r);
  if(r.amountCents>0)credits=add(credits,r.amountCents);else debits=add(debits,-r.amountCents);
 }
 selected.sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id);
 const filter={from:input.from,to:input.to,query:input.query,direction:input.direction};
 const visible=r=>({date:r.date,description:r.description,amountCents:r.amountCents});
 const digest=hash(JSON.stringify([account.id,account.currency,filter,selected.map(r=>[r.id,r.date,r.description,r.amountCents])]));
 const summary={currency:account.currency,...filter,count:selected.length,credits,debits,net:credits-debits,digest,exportable:selected.length<=5000};
 if(exporting){
  if(digest!==input.digest)fail(409,"Histórico alterado; consulte novamente");
  if(!summary.exportable)fail(400,"Exportação de até 5 mil movimentos; reduza o período");
  const result={format:"plan-b-statement-history-v1",currency:account.currency,...filter,count:summary.count,credits,debits,net:summary.net,rows:selected.map(visible)};
  if(Buffer.byteLength(JSON.stringify(result))>4*1024*1024)fail(400,"Exportação maior que 4 MiB; reduza o período");
  return result;
 }
 const pageSize=50,pageCount=Math.max(1,Math.ceil(selected.length/pageSize));
 if(input.page>pageCount)fail(400,"Página inexistente; consulte novamente a primeira página");
 return {...summary,page:input.page,pageCount,pageSize,rows:selected.slice((input.page-1)*pageSize,input.page*pageSize).map(visible)};
}
// Categories are a separate annotation on imported movements. Suggestions never write.
export const statementCategories=["Alimentação","Transporte","Moradia","Saúde","Educação","Serviços","Compras","Lazer","Taxas","Renda","Transferências","Outros"];
const categoryRules=[
 ["Transferências","both",/\b(?:transferencia|transfer|pix|zelle|venmo|ted)\b/],
 ["Renda","credit",/\b(?:salario|payroll|wages|salario mensal|pagamento salarial)\b/],
 ["Alimentação","debit",/\b(?:supermercado|grocery|groceries|restaurant|restaurante|cafe|coffee|padaria|bakery)\b/],
 ["Transporte","debit",/\b(?:gasolina|fuel|gas station|posto|parking|estacionamento|pedagio|toll|uber|lyft)\b/],
 ["Moradia","debit",/\b(?:aluguel|rent|mortgage|hipoteca|condominio)\b/],
 ["Saúde","debit",/\b(?:farmacia|pharmacy|hospital|clinica|clinic|dentista|dentist)\b/],
 ["Educação","debit",/\b(?:curso|tuition|escola|school|college|universidade)\b/],
 ["Serviços","debit",/\b(?:internet|electricity|energia|utility|telefone|phone bill|water bill)\b/],
 ["Compras","debit",/\b(?:loja|store|shopping|retail)\b/],
 ["Lazer","debit",/\b(?:cinema|theater|theatre|concert|show musical|streaming)\b/],
 ["Taxas","debit",/\b(?:tarifa|bank fee|service fee|taxa bancaria)\b/]
];
const categoryText=s=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const exampleKey=r=>JSON.stringify([r.amountCents>0?"credit":"debit",categoryText(r.description)]);
export function suggestStatementCategory(row){
 const text=categoryText(row.description);
 const hits=categoryRules.filter(([,direction,re])=>(direction==="both"||(direction==="credit"?row.amountCents>0:row.amountCents<0))&&re.test(text)).map(([category])=>category);
 return {suggestion:hits.length===1?hits[0]:null,reason:hits.length===1?"Palavra-chave local":hits.length>1?"Descrição ambígua":"Sem correspondência"};
}
export function statementClassification(account,rows,input){
 if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).sort().join(",")!=="accountId,from,page,to"||input.accountId!==account.id||!validDay(input.from)||!validDay(input.to)||input.from>input.to||!Number.isSafeInteger(input.page)||input.page<1||input.page>1000000)fail(400,"Período ou página inválida");
 const add=(a,b)=>{const n=a+b;if(!Number.isSafeInteger(n))fail(409,"Total excede precisão segura");return n;};
 const selected=[],groups=new Map(),examples=new Map();
 for(const r of rows){
  if(r.accountId!==account.id)continue;
  if(!validDay(r.date)||typeof r.description!=="string"||!validCents(r.amountCents)||r.amountCents===0||!Number.isSafeInteger(r.id)||r.category!=null&&!statementCategories.includes(r.category))fail(409,"Lançamento inválido");
  if(r.category!=null&&categoryText(r.description)){const key=exampleKey(r),x=examples.get(key)??new Map();x.set(r.category,(x.get(r.category)??0)+1);examples.set(key,x);}
  if(r.date<input.from||r.date>input.to)continue;
  const category=r.category??null,k=category??"",g=groups.get(k)??{category,count:0,credits:0,debits:0};
  g.count++;if(r.amountCents>0)g.credits=add(g.credits,r.amountCents);else g.debits=add(g.debits,-r.amountCents);groups.set(k,g);
  selected.push({id:r.id,date:r.date,description:r.description,amountCents:r.amountCents,category});
 }
 selected.sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id);
 const pageSize=50,pageCount=Math.max(1,Math.ceil(selected.length/pageSize));
 if(input.page>pageCount)fail(400,"Página inexistente");
 const items=selected.slice((input.page-1)*pageSize,input.page*pageSize).map(r=>{
  const learned=r.category===null?examples.get(exampleKey(r)):undefined;
  if(learned?.size===1){const [[suggestion,count]]=learned;return {...r,suggestion,reason:"Exemplo confirmado nesta conta ("+count+")"};}
  if(learned&&learned.size>1)return {...r,suggestion:null,reason:"Exemplos confirmados conflitantes"};
  return {...r,...suggestStatementCategory(r)};
 });
 const digest=hash(JSON.stringify([account.id,account.currency,input.from,input.to,input.page,selected,items]));
 return {currency:account.currency,count:selected.length,page:input.page,pageCount,items,digest,categories:statementCategories,summary:[...groups.values()].sort((a,b)=>(a.category??"").localeCompare(b.category??""))};
}
// Month-by-month comparison of imported movements only, not balances or forecasts.
export function statementMonthly(account,rows,input){
 if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).sort().join(",")!=="accountId,fromMonth,toMonth"||input.accountId!==account.id)fail(400,"Selecione conta e meses");
 const month=s=>typeof s==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s)&&Number(s.slice(0,4))>=1900;
 if(!month(input.fromMonth)||!month(input.toMonth)||input.fromMonth>input.toMonth)fail(400,"Meses inválidos");
 const index=s=>Number(s.slice(0,4))*12+Number(s.slice(5))-1,start=index(input.fromMonth),end=index(input.toMonth);
 if(end-start>=24)fail(400,"Escolha até 24 meses");
 const buckets=new Map();
 for(let i=start;i<=end;i++){const key=String(Math.floor(i/12)).padStart(4,"0")+"-"+String(i%12+1).padStart(2,"0");buckets.set(key,{month:key,count:0,credits:0,debits:0,unclassified:0,transferCredits:0,transferDebits:0,categories:new Map()});}
 const add=(a,b)=>{const n=a+b;if(!Number.isSafeInteger(n))fail(409,"Total excede precisão segura");return n;};
 for(const r of rows){
  if(r.accountId!==account.id)continue;
  if(!validDay(r.date)||!validCents(r.amountCents)||r.amountCents===0||r.category!=null&&!statementCategories.includes(r.category))fail(409,"Movimento inválido");
  const bucket=buckets.get(r.date.slice(0,7));if(!bucket)continue;
  const category=r.category??null,key=category??"",g=bucket.categories.get(key)??{category,count:0,credits:0,debits:0};
  g.count++;bucket.count++;if(category===null)bucket.unclassified++;
  if(r.amountCents>0){bucket.credits=add(bucket.credits,r.amountCents);g.credits=add(g.credits,r.amountCents);if(category==="Transferências")bucket.transferCredits=add(bucket.transferCredits,r.amountCents);}
  else{bucket.debits=add(bucket.debits,-r.amountCents);g.debits=add(g.debits,-r.amountCents);if(category==="Transferências")bucket.transferDebits=add(bucket.transferDebits,-r.amountCents);}
  bucket.categories.set(key,g);
 }
 const months=[...buckets.values()].map(({categories,...b})=>({...b,net:b.credits-b.debits,coverage:b.count?"recorded":"none",categories:[...categories.values()].sort((a,b)=>(a.category??"").localeCompare(b.category??""))}));
 for(let i=0;i<months.length;i++){const cur=months[i],prev=months[i-1];cur.debitChangeCents=prev?.count&&cur.count?cur.debits-prev.debits:null;cur.creditChangeCents=prev?.count&&cur.count?cur.credits-prev.credits:null;}
 return {currency:account.currency,fromMonth:input.fromMonth,toMonth:input.toMonth,months};
}
export function reconcile(rows,from,to,openingCents,closingCents){
 if(!validDay(from)||!validDay(to)||from>to||!validCents(openingCents)||!validCents(closingCents))fail(400,"Período ou saldos inválidos");
 const selected=rows.filter(r=>r.date>=from&&r.date<=to);
 const credits=selected.filter(r=>r.amountCents>0).reduce((s,r)=>s+r.amountCents,0),debits=-selected.filter(r=>r.amountCents<0).reduce((s,r)=>s+r.amountCents,0);
 const expectedCents=openingCents+credits-debits,differenceCents=closingCents-expectedCents;
 return {count:selected.length,credits,debits,openingCents,closingCents,expectedCents,differenceCents,matched:differenceCents===0};
}

// A report of recorded balances and imported movements, without projection,
 // currency conversion or combining the ledger with manual transactions.
export function financePeriodReport(accounts,movements,input){
 if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).sort().join(",")!=="from,to"||!validDay(input.from)||!validDay(input.to)||input.from>input.to||Date.parse(input.to)-Date.parse(input.from)>366*86400000)fail(400,"Selecione período de até 367 dias");
 const plus=(a,b)=>{const n=a+b;if(!Number.isSafeInteger(n))fail(409,"Total excede precisão segura");return n;};
 const currencies=new Map(),rows=[];
 for(const a of accounts){
  if(!["USD","BRL","EUR","CAD"].includes(a.currency)||!["ativo","passivo"].includes(a.kind)||!Number.isSafeInteger(a.balanceCents)||a.balanceCents<0||!validDay(a.asOf))fail(409,"Saldo cadastrado inválido");
  const r={id:a.id,name:a.name,currency:a.currency,kind:a.kind,balanceCents:a.balanceCents,asOf:a.asOf,count:0,credits:0,debits:0,net:0};
  rows.push(r);
  if(!currencies.has(a.currency))currencies.set(a.currency,{currency:a.currency,assets:0,liabilities:0,recordedNet:0,credits:0,debits:0,flow:0,accountCount:0,oldestBalance:null,newestBalance:null});
  const c=currencies.get(a.currency);c.accountCount++;
  if(a.kind==="ativo")c.assets=plus(c.assets,a.balanceCents);else c.liabilities=plus(c.liabilities,a.balanceCents);
  c.oldestBalance=c.oldestBalance===null||a.asOf<c.oldestBalance?a.asOf:c.oldestBalance;
  c.newestBalance=c.newestBalance===null||a.asOf>c.newestBalance?a.asOf:c.newestBalance;
 }
 const byId=new Map(rows.map(r=>[r.id,r]));
 for(const m of movements){
  if(!validDay(m.date)||!Number.isSafeInteger(m.amountCents))fail(409,"Extrato cadastrado inválido");
  if(m.date<input.from||m.date>input.to)continue;
  const r=byId.get(m.accountId);if(!r)fail(409,"Extrato sem conta correspondente");
  r.count++;if(m.amountCents>0)r.credits=plus(r.credits,m.amountCents);else r.debits=plus(r.debits,-m.amountCents);
 }
 for(const r of rows){
  r.net=plus(r.credits,-r.debits);
  const c=currencies.get(r.currency);c.credits=plus(c.credits,r.credits);c.debits=plus(c.debits,r.debits);
 }
 for(const c of currencies.values()){c.recordedNet=plus(c.assets,-c.liabilities);c.flow=plus(c.credits,-c.debits);}
 return {from:input.from,to:input.to,currencies:[...currencies.values()].sort((a,b)=>a.currency.localeCompare(b.currency)),accounts:rows};
}
const BASE="https://paper-api.alpaca.markets";
const num=v=>typeof v==="string"&&/^-?\d+(\.\d+)?$/.test(v)&&v.length<=40?v:null;
async function responseJSON(r){
 if(!r.ok){await r.body?.cancel().catch(()=>{});fail(r.status===401||r.status===403?401:503,"Alpaca Paper recusou a consulta; confira as credenciais e a disponibilidade.");}
 const reader=r.body?.getReader();if(!reader)fail(503,"Resposta Alpaca vazia");
 let size=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2*1024*1024){await reader.cancel();fail(503,"Resposta Alpaca grande demais");}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{fail(503,"Resposta Alpaca inválida");}
}
export function createAlpacaPaper({fetchImpl=fetch,clock=Date.now}={}){
 let session=null,busy=false,epoch=0,lastRead=null,controller=new AbortController();
 const clear=()=>{controller.abort();controller=new AbortController();session=null;lastRead=null;epoch++;};
 function status(){if(session&&session.until<=clock())clear();return {connected:!!session,busy,lastRead,expiresAt:session?new Date(session.until).toISOString():null,mode:"paper-read-only"};}
 async function get(path,credentials,signal){
  signal.throwIfAborted();
  if(!["/v2/account","/v2/positions"].includes(path))fail(400,"Rota não permitida");
  let response;try{response=await fetchImpl(BASE+path,{method:"GET",redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),headers:{accept:"application/json","APCA-API-KEY-ID":credentials.key,"APCA-API-SECRET-KEY":credentials.secret}});}catch{fail(503,"Alpaca Paper indisponível");}
  return responseJSON(response);
 }
 async function snapshot(credentials,signal){
  const account=await get("/v2/account",credentials,signal);
  if(!account||!num(account.equity)||!num(account.cash)||!num(account.buying_power)||typeof account.currency!=="string")fail(503,"Conta Paper inválida");
  const positions=await get("/v2/positions",credentials,signal);
  if(!Array.isArray(positions)||positions.length>1000)fail(503,"Posições Paper inválidas");
  const visible=positions.map(p=>({symbol:typeof p.symbol==="string"?p.symbol.slice(0,50):"",qty:num(p.qty),marketValue:num(p.market_value),unrealizedPL:num(p.unrealized_pl)}));
  return {account:{currency:account.currency.slice(0,8),equity:account.equity,cash:account.cash,buyingPower:account.buying_power},positions:visible,at:new Date(clock()).toISOString(),mode:"paper-read-only"};
 }
 async function connect(key,secret){
  status();if(busy||session)fail(409,"Desconecte ou aguarde a consulta atual");
  if(typeof key!=="string"||!/^PK[A-Za-z0-9_-]{8,120}$/.test(key)||typeof secret!=="string"||!/^[A-Za-z0-9_-]{10,200}$/.test(secret))fail(400,"Use somente credenciais do ambiente Alpaca Paper (chave PK).");
  busy=true;const at=epoch;try{const credentials={key,secret};const data=await snapshot(credentials,controller.signal);if(at!==epoch)fail(409,"Conexão cancelada");session={...credentials,until:clock()+3600000};lastRead=data.at;return data;}finally{busy=false;}
 }
 async function read(){
  status();if(!session)fail(401,"Conecte as credenciais Paper primeiro");if(busy)fail(409,"Consulta em andamento");
  const at=epoch,current=session;busy=true;try{const data=await snapshot(current,controller.signal);if(at!==epoch||current.until<=clock())fail(401,"Sessão encerrada");lastRead=data.at;return data;}catch(e){if(e.status===401&&at===epoch)clear();throw e;}finally{busy=false;}
 }
 return {status,connect,read,clear};
}

// Explicit reconciliation of equal and opposite imported transactions; never moves money.
export function transferReview(accounts,rows,input){
 if(!input||Object.keys(input).sort().join(",")!=="from,to"||!validDay(input.from)||!validDay(input.to)||input.from>input.to||Date.parse(input.to)-Date.parse(input.from)>366*86400000)fail(400,"Selecione período de até 367 dias");
 const acc=new Map(accounts.filter(a=>a.kind==="ativo").map(a=>[a.id,a]));
 const selected=rows.filter(r=>acc.has(r.accountId)&&r.date>=input.from&&r.date<=input.to).sort((a,b)=>a.id-b.id);
 if(selected.length>3000)fail(400,"Escolha período menor (máximo de 3 mil movimentos)");
 const eligible=selected.filter(r=>!r.transferRef&&(r.category==null||r.category==="Transferências"));
 const candidates=new Map(),byAmount=new Map();
 for(const r of eligible){const key=acc.get(r.accountId).currency+":"+r.amountCents;const group=byAmount.get(key)??[];group.push(r);byAmount.set(key,group);}
 for(const r of eligible){const group=byAmount.get(acc.get(r.accountId).currency+":"+(-r.amountCents))??[];candidates.set(r.id,group.filter(t=>t.accountId!==r.accountId&&Math.abs(Date.parse(t.date)-Date.parse(r.date))<=3*86400000));}
 const view=r=>({id:r.id,accountId:r.accountId,account:acc.get(r.accountId).name,date:r.date,description:r.description,amountCents:r.amountCents,currency:acc.get(r.accountId).currency,category:r.category??null});
 const pairs=[],linked=new Map();let ambiguous=0;
 for(const r of eligible){if(r.amountCents>=0)continue;const c=candidates.get(r.id);if(c.length===1&&candidates.get(c[0].id).length===1)pairs.push({debit:view(r),credit:view(c[0])});else if(c.length)ambiguous++;}
 for(const r of rows){if(!r.transferRef||!acc.has(r.accountId))continue;const group=linked.get(r.transferRef)??[];group.push(r);linked.set(r.transferRef,group);}
 const confirmed=[...linked].filter(([,g])=>g.length===2&&g.some(r=>r.date>=input.from&&r.date<=input.to)).map(([ref,g])=>({ref,debit:view(g.find(r=>r.amountCents<0)),credit:view(g.find(r=>r.amountCents>0))}));
 const digest=hash(JSON.stringify([input,selected.map(r=>[r.id,r.accountId,r.date,r.amountCents,r.description,r.category??null,r.transferRef??null,acc.get(r.accountId).currency]),confirmed]));
 return {digest,pairs:pairs.slice(0,100),total:pairs.length,ambiguous,confirmed:confirmed.slice(0,100)};
}
