// Versioned, minimal authorization contract. No user records, host metrics, or credentials.
// An authorized capability does not mean that its underlying engine is operational.
export const MOBILE_CAPABILITY_SCHEMA=1;
export const mobileModules=Object.freeze([
 {key:"capture",label:"Captura rápida",target:"text",local:true},
 {key:"documents",label:"Documentos",target:"documentFile",local:true},
 {key:"chat",label:"Núcleo · IA local",target:"question"},
 {key:"memory",label:"Memória",target:"memoryQuery"},
 {key:"voice",label:"Transcrição de voz",target:"voicePanel"},
 {key:"archives",label:"Conversas arquivadas",target:"pcArchiveQuery"},
 {key:"alerts",label:"Autopilot · pendências",target:"loadAlerts"}
].map(Object.freeze));
export function mobileCapabilities(device){
 const chatModel=typeof device.chatModel==="string"&&device.chatModel.length>0&&device.chatModel.length<=128?device.chatModel:null;
 return {schema:MOBILE_CAPABILITY_SCHEMA,capture:true,documents:true,chatModel,memory:!!chatModel&&device.memoryAllowed===true,voice:!!chatModel&&device.voiceAllowed===true,archives:device.archiveReadAllowed===true,alerts:device.alertsAllowed===true};
}
const keys="alerts,archives,capture,chatModel,documents,memory,schema,voice";
export function parseMobileCapabilities(value){
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).sort().join(",")!==keys||
    value.schema!==MOBILE_CAPABILITY_SCHEMA||value.capture!==true||value.documents!==true||
    !(value.chatModel===null||typeof value.chatModel==="string"&&value.chatModel.length>0&&value.chatModel.length<=128)||
    !["memory","voice","archives","alerts"].every(k=>typeof value[k]==="boolean")||
    !value.chatModel&&(value.memory||value.voice))throw Error("Permissões do PC inválidas ou incompatíveis. Fila preservada.");
 return {...value};
}
export function isMobileModuleAllowed(c,key){
 return key==="chat"?!!c?.chatModel:c?.[key]===true;
}
export function capabilitySessionPatch(c){
 return {chatModel:c?.chatModel??null,memoryAllowed:c?.memory===true,voiceAllowed:c?.voice===true,archiveReadAllowed:c?.archives===true,alertsAllowed:c?.alerts===true};
}
export async function verifyMobileCapabilities(session,send){
 let reply;
 try{reply=await send({capabilities:MOBILE_CAPABILITY_SCHEMA},session.token);}
 catch(e){
  // Older servers accept only the original empty /check; permit basic queue delivery,
  // not unverified optional permissions. Never downgrade on authentication or other errors.
  if(e?.status!==400)throw e;
  const basic=await send({},session.token);
  if(basic?.connected!==true||basic.instance!==session.instance)throw Error("Computador diferente ou confirmação inválida. Fila preservada.");
  return {kind:"legacy",capabilities:null};
 }
 if(reply?.connected!==true||reply.instance!==session.instance)throw Error("Computador diferente ou confirmação inválida. Fila preservada.");
 return {kind:"verified",capabilities:parseMobileCapabilities(reply.capabilities)};
}
