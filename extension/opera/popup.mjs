import {cleanedUrl,selectionFromPage,draftFromSelection,reviewedText,conversationLink} from "./shared.mjs";
const draft=document.querySelector("#draft"),status=document.querySelector("#status"),read=document.querySelector("#read"),send=document.querySelector("#send"),pin=document.querySelector("#pin");
let busy=false;
function update(){send.disabled=busy||!reviewedText(draft.value);read.disabled=busy;pin.disabled=busy;draft.readOnly=busy;}
draft.addEventListener("input",update);
pin.addEventListener("click",async()=>{
 if(busy)return;
 busy=true;update();
 try{
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  const link=conversationLink(tab?.url);
  if(!tab?.id||!link)throw Error("Abra a conversa privada no ChatGPT e clique no ícone da extensão nesta aba.");
  const current=await chrome.tabs.get(tab.id);
  if(!current.active||current.url!==tab.url)throw Error("A aba mudou. Tente novamente.");
  const response=await chrome.runtime.sendMessage({type:"conversation",url:link});
  if(!response?.ok)throw Error("Abra o Plan-B.exe e tente novamente. Nenhum vínculo foi salvo.");
  status.textContent="Endereço encaminhado. Confirme o vínculo na central local.";
 }catch(e){status.textContent=e?.message||"Não foi possível encaminhar o endereço.";}
 finally{busy=false;update();}
});
read.addEventListener("click",async()=>{
 if(busy)return;
 if(draft.value.trim()&&!confirm("Substituir o rascunho atual pela seleção da página?"))return;
 busy=true;update();
 try{
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!tab?.id||!cleanedUrl(tab.url))throw Error("Abra uma página web normal primeiro.");
  const expected=tab.url;
  const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:selectionFromPage});
  const current=await chrome.tabs.get(tab.id);
  if(current.url!==expected||!current.active)throw Error("A página mudou; selecione novamente.");
  if(result?.result?.blocked)throw Error("Selecione texto fora de campos editáveis.");
  if(result?.result?.tooLong)throw Error("Selecione um trecho menor que 5.000 caracteres.");
  const text=draftFromSelection(result?.result,expected);
  if(!text)throw Error("Não foi possível ler a seleção desta página.");
  draft.value=text;status.textContent="Revise a informação antes de encaminhar.";
 }catch(e){status.textContent=e?.message||"Seleção indisponível. Você também pode escrever manualmente.";}
 finally{busy=false;update();}
});
send.addEventListener("click",async()=>{
 const text=reviewedText(draft.value);if(busy||!text)return;
 busy=true;update();status.textContent="Abrindo revisão local…";
 try{
  const response=await chrome.runtime.sendMessage({type:"review",text});
  if(!response?.ok)throw Error("Abra Plan-B.exe e tente novamente. A captura ainda não foi salva.");
  status.textContent="Revisão aberta. Confirme o salvamento no Plan-B.";
 }catch(e){status.textContent=e?.message||"Não foi possível abrir a revisão; nenhum salvamento confirmado.";}
 finally{busy=false;update();}
});
update();
