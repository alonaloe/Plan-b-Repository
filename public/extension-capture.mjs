const field=document.querySelector("#capture"),save=document.querySelector("#save"),clear=document.querySelector("#clear"),status=document.querySelector("#status");
let busy=false;
const local=location.protocol==="http:"&&location.hostname==="127.0.0.1"&&document.querySelector('meta[name=planb-desktop]')?.content==="local";
const valid=()=>field.value.length<=8000&&field.value.isWellFormed()&&!!field.value.trim();
function update(){save.disabled=!local||busy||!valid();clear.disabled=busy;field.readOnly=busy;}
async function post(action,body){
 const r=await fetch("/api/capture-hub/"+action,{method:"POST",credentials:"same-origin",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 if(r.status===401)throw Error("Acesso bloqueado. Desbloqueie o Plan-B neste navegador e tente novamente.");
 if(!r.ok)throw Error("O Hub recusou a operação. Revise o texto e tente novamente.");
 return r.json();
}
field.addEventListener("input",()=>{status.textContent="Revise o conteúdo e confirme o salvamento.";update();});
clear.addEventListener("click",()=>{if(!busy){field.value="";status.textContent="Rascunho limpo. Nenhum novo registro.";update();}});
save.addEventListener("click",async()=>{
 if(!local||busy||!valid())return;
 const text=field.value.trim(),input={origin:"Extensão Opera · Plan-B",format:"json",raw:JSON.stringify([text])};
 busy=true;update();status.textContent="Salvando no Hub local…";
 try{
  const p=await post("import-preview",input);
  if(typeof p.digest!=="string"||!/^[0-9a-f]{64}$/.test(p.digest)||p.items?.length!==1||p.items[0].text!==text||!/^[0-9a-f]{64}$/.test(p.items[0].key))throw Error("Prévia diferente do texto revisado.");
  const key=p.items[0].key;
  const r=await post("import",{...input,digest:p.digest,selected:[key],confirmed:true});
  const receipt=r.receipts?.[0];
  if(r.receipts?.length!==1||receipt?.key!==key||!Number.isSafeInteger(receipt.id)||receipt.id<1||typeof receipt.duplicate!=="boolean"||r.imported!==(receipt.duplicate?0:1)||r.duplicates!==(receipt.duplicate?1:0))throw Error("Recibo não confirmado. Tente novamente com o mesmo texto.");
  status.textContent=(receipt.duplicate?"Já existente no Hub":"Salvo no Hub")+" · cartão #"+receipt.id;
  field.value="";
 }catch(e){status.textContent=e?.message||"Salvamento não confirmado. Tente novamente com o mesmo texto.";}
 finally{busy=false;update();}
});
if(!local){status.textContent="Esta página só funciona no servidor local do Plan-B.";field.disabled=true;}
update();
