import {REVIEW_URL,reviewedText,fillReview,CONVERSATION_URL,conversationLink,fillConversation} from "./shared.mjs";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let busy=false;
async function handoff(url,fill,value){
 const tab=await chrome.tabs.create({url,active:false});
 if(!Number.isInteger(tab.id))throw Error("tab");
 try{
  let ready=false;
  for(let i=0;i<100;i++){
   const state=await chrome.tabs.get(tab.id);
   if(state.status==="complete"&&state.url===url){ready=true;break;}
   if(state.status==="complete"&&state.url&&state.url!=="about:blank"&&state.pendingUrl!==url)break;
   await sleep(100);
  }
  if(!ready)throw Error("local unavailable");
  const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:fill,args:[value]});
  if(result?.result!==true)throw Error("review unavailable");
  await chrome.tabs.update(tab.id,{active:true});
  return {ok:true};
 }catch{
  // Only remove the inactive, exact review tab we created; never close another user's tab.
  try{const state=await chrome.tabs.get(tab.id);if(!state.active&&state.url===url)await chrome.tabs.remove(tab.id);}catch{}
  return {ok:false};
 }
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL("popup.html")||!message||typeof message!=="object"||busy){reply({ok:false});return false;}
 const keys=Object.keys(message).sort().join(",");
 const capture=message.type==="review"&&keys==="text,type"&&reviewedText(message.text);
 const conversation=message.type==="conversation"&&keys==="type,url"&&typeof message.url==="string"&&conversationLink(message.url)===message.url;
 if(!capture&&!conversation){reply({ok:false});return false;}
 busy=true;
 (capture?handoff(REVIEW_URL,fillReview,capture):handoff(CONVERSATION_URL,fillConversation,message.url)).then(reply,()=>reply({ok:false})).finally(()=>{busy=false;});
 return true;
});
