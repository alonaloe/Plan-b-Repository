// Device-only reading. Never select a voice that the browser reports as remote.
export function localVoices(synth){
 try{
  const unique=new Map();
  for(const v of synth?.getVoices?.()??[])if(v?.localService===true&&typeof v.voiceURI==="string"&&v.voiceURI&&typeof v.lang==="string"&&!unique.has(v.voiceURI))unique.set(v.voiceURI,v);
  return [...unique.values()].sort((a,b)=>score(b)-score(a)||String(a.name).localeCompare(String(b.name)));
 }catch{return [];}
}
function score(v){const lang=v.lang.toLowerCase();return lang==="pt-br"?4:lang.startsWith("pt")?3:lang.startsWith("en")?2:v.default?1:0;}
export function speechChunks(text,limit=180){
 if(typeof text!=="string"||!Number.isInteger(limit)||limit<20||limit>500)return [];
 const words=text.trim().split(/\s+/u).filter(Boolean),out=[];let line="";
 for(const word of words){
  const chars=Array.from(word);
  if(chars.length>limit){
   if(line){out.push(line);line="";}
   for(let i=0;i<chars.length;i+=limit)out.push(chars.slice(i,i+limit).join(""));
  }else if(Array.from(line).length+1+chars.length>limit){if(line)out.push(line);line=word;}
  else line+=(line?" ":"")+word;
 }
 if(line)out.push(line);return out;
}
export function createLocalSpeech({synth,Utterance,onState=()=>{}}){
 let generation=0,active=null,parts=[],index=0,voiceId="",rate=1,status="idle";
 const available=!!(synth&&typeof Utterance==="function"&&typeof synth.speak==="function"&&typeof synth.cancel==="function");
 function emit(next,message=""){status=next;onState({status,message,index:Math.min(index+1,parts.length),total:parts.length});}
 function stop(message="Reprodução interrompida."){
  generation++;active=null;parts=[];index=0;voiceId="";
  if(available){try{synth.cancel();if(synth.paused)synth.resume();}catch{}}
  emit("idle",message);
 }
 function fail(message){stop("");emit("error",message);}
 function next(id){
  if(id!==generation||status==="paused")return;
  if(index>=parts.length){active=null;voiceId="";emit("done","Leitura concluída.");return;}
  const voice=localVoices(synth).find(v=>v.voiceURI===voiceId);
  if(!voice){fail("A voz local escolhida deixou de estar disponível.");return;}
  try{
   const u=new Utterance(parts[index]);u.voice=voice;u.lang=voice.lang;u.rate=rate;active=u;
   u.onstart=()=>{if(id===generation&&active===u&&status!=="paused")emit("playing","Lendo resposta…");};
   u.onend=()=>{if(id!==generation||active!==u)return;active=null;index++;if(status!=="paused")next(id);};
   u.onerror=()=>{if(id===generation&&active===u)fail("O dispositivo não conseguiu reproduzir a voz local.");};
   emit("playing","Preparando leitura…");synth.speak(u);
  }catch{fail("O dispositivo não conseguiu iniciar a leitura.");}
 }
 function play(text,id,speed){
  if(!available)return false;
  stop("");
  const voice=localVoices(synth).find(v=>v.voiceURI===id);
  if(!voice||typeof text!=="string"||!text.trim()||text.length>20000||!Number.isFinite(speed)||speed<0.75||speed>1.25){emit("error","Selecione uma voz local e uma resposta válida.");return false;}
  parts=speechChunks(text);index=0;voiceId=id;rate=speed;next(generation);return status!=="error";
 }
 function pause(){if(status!=="playing")return;try{if(typeof synth.pause!=="function")throw Error();synth.pause();emit("paused","Leitura pausada.");}catch{fail("Pausa indisponível neste dispositivo.");}}
 function resume(){if(status!=="paused")return;try{if(typeof synth.resume!=="function")throw Error();synth.resume();emit("playing","Lendo resposta…");if(!active)next(generation);}catch{fail("Não foi possível retomar a leitura.");}}
 function refresh(){if(voiceId&&!localVoices(synth).some(v=>v.voiceURI===voiceId))fail("A voz local escolhida deixou de estar disponível.");}
 return {available,play,pause,resume,stop,refresh,get status(){return status;}};
}
