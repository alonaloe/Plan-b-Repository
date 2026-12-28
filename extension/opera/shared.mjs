export const REVIEW_URL="http://127.0.0.1:4187/extension-capture.html";
export const LIMIT=8000;
export function cleanedUrl(raw){
 try{
  const u=new URL(raw);
  if(!["https:","http:"].includes(u.protocol)||u.username||u.password||raw.length>8192)return null;
  // Never capture browser-internal pages or the local Plan-B itself.
  if(u.hostname==="localhost"||u.hostname==="127.0.0.1"||u.hostname==="[::1]")return null;
  u.search="";u.hash="";return u.href.length<=2048?u.href:null;
 }catch{return null;}
}
// Standalone function for chrome.scripting.executeScript's isolated world.
export function selectionFromPage(){
 const s=window.getSelection();
 const editable=n=>{const e=n?.nodeType===1?n:n?.parentElement;return !!(e?.closest("input,textarea,select,[contenteditable]"))||!!e?.isContentEditable;};
 if(editable(document.activeElement)||editable(s?.anchorNode)||editable(s?.focusNode))return {blocked:true};
 const text=s?.toString()??"";
 if(text.length>5000)return {tooLong:true};
 return {url:location.href,text};
}
export function draftFromSelection(snapshot,expectedUrl){
 if(!snapshot||snapshot.blocked||snapshot.tooLong||snapshot.url!==expectedUrl||typeof snapshot.text!=="string"||snapshot.text.length>5000)return null;
 const link=cleanedUrl(snapshot.url);if(!link)return null;
 return "Origem: "+link+(snapshot.text.trim()?"\n\n"+snapshot.text.trim():"");
}
export function reviewedText(raw){
 if(typeof raw!=="string"||raw.length>LIMIT||!raw.isWellFormed()||!raw.trim())return null;
 return raw.trim();
}
// Executed only in the freshly opened local review tab, never performs a fetch or save.
export function fillReview(text){
 if(window.top!==window||location.href!=="http://127.0.0.1:4187/extension-capture.html"||
    document.querySelector('meta[name=planb-extension-review]')?.content!=="v1"||
    document.querySelector('meta[name=planb-desktop]')?.content!=="local")return false;
 const field=document.querySelector("#capture");
 if(!(field instanceof HTMLTextAreaElement)||field.value||field.disabled||typeof text!=="string"||!text.trim()||text.length>8000||!text.isWellFormed())return false;
 field.value=text;field.dispatchEvent(new Event("input",{bubbles:true}));
 return field.value===text;
}

// Explicit handoff of the private address only, never page messages or credentials.
export const CONVERSATION_URL="http://127.0.0.1:4187/chatgpt-workspace.html";
export function conversationLink(raw){
 if(typeof raw!=="string"||raw.length>2048||/[\x00-\x20\x7f]/.test(raw.trim()))return null;
 const m=/^https:\/\/chatgpt\.com\/((?:g\/g-(?:p-)?[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}\/)?c\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\/?(?:[?#].*)?$/.exec(raw.trim());
 return m?"https://chatgpt.com/"+m[1]:null;
}
export function fillConversation(url){
 if(window.top!==window||location.href!=="http://127.0.0.1:4187/chatgpt-workspace.html"||
    document.querySelector('meta[name=planb-chatgpt-workspace]')?.content!=="v1"||
    document.querySelector('meta[name=planb-desktop]')?.content!=="local")return false;
 const field=document.querySelector("#conversation-url");
 if(!(field instanceof HTMLInputElement)||field.value||typeof url!=="string"||
    !/^https:\/\/chatgpt\.com\/(?:g\/g-(?:p-)?[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}\/)?c\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(url))return false;
 field.value=url;field.dispatchEvent(new Event("input",{bubbles:true}));
 return field.value===url;
}
