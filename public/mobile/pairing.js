// Link credentials are transient. Never put a pairing code into storage or a request URL.
const CODE=/^[A-Za-z0-9_-]{22}$/;
const INSTANCE=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SESSION_KEY="pb-mobile-session",TARGET_KEY="pb-mobile-last-instance";
export function consumePairingFragment(location,history){
 const fragment=location.hash;
 if(!fragment.startsWith("#pair="))return null;
 // Remove even malformed codes before doing anything with them. Fail closed on error.
 history.replaceState(history.state,"",location.pathname+location.search);
 const code=fragment.slice(6);
 return {code:CODE.test(code)?code:null};
}
export function validMobileSession(value){
 return !!value&&typeof value.token==="string"&&/^[A-Za-z0-9_-]{43}$/.test(value.token)&&typeof value.instance==="string"&&INSTANCE.test(value.instance);
}
export function restoreMobileLink(storage){
 let session=null,lastTarget=null;
 try{const item=JSON.parse(storage.getItem(SESSION_KEY)||"null");if(validMobileSession(item))session=item;}catch{}
 try{const target=storage.getItem(TARGET_KEY);if(typeof target==="string"&&INSTANCE.test(target))lastTarget=target;}catch{}
 // Migrate previously saved valid sessions, without changing the IndexedDB records.
 if(session){lastTarget=session.instance;rememberTarget(storage,lastTarget);}
 return {session,lastTarget};
}
export function rememberTarget(storage,instance){
 if(typeof instance!=="string"||!INSTANCE.test(instance))return false;
 try{storage.setItem(TARGET_KEY,instance);return true;}catch{return false;}
}
// Explicitly keep a non-secret installation identifier when the token is revoked or forgotten.
export function captureTarget(session,lastTarget){
 return session?.instance??lastTarget??null;
}
