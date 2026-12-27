import {REVIEW_URL,reviewedText,fillReview} from "./shared.mjs";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let busy=false;
async function handoff(text){
 const tab=await chrome.tabs.create({url:REVIEW_URL,active:false});
 if(!Number.isInteger(tab.id))throw Error("tab");
 try{
  let ready=false;
  for(let i=0;i<100;i++){
   const state=await chrome.tabs.get(tab.id);
   if(state.status==="complete"&&state.url===REVIEW_URL){ready=true;break;}
   if(state.status==="complete"&&state.url&&state.url!=="about:blank"&&state.pendingUrl!==REVIEW_URL)break;
   await sleep(100);
  }
  if(!ready)throw Error("local unavailable");
  const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:fillReview,args:[text]});
  if(result?.result!==true)throw Error("review unavailable");
  await chrome.tabs.update(tab.id,{active:true});
  return {ok:true};
 }catch{
  // Only remove the inactive, exact review tab we created; never close another user's tab.
  try{const state=await chrome.tabs.get(tab.id);if(!state.active&&state.url===REVIEW_URL)await chrome.tabs.remove(tab.id);}catch{}
  return {ok:false};
 }
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL("popup.html")||
    message?.type!=="review"||Object.keys(message).sort().join(",")!=="text,type"||!reviewedText(message.text)||busy){reply({ok:false});return false;}
 busy=true;
 handoff(reviewedText(message.text)).then(reply,()=>reply({ok:false})).finally(()=>{busy=false;});
 return true;
});
