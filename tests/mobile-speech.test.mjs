import {test} from "node:test";
import assert from "node:assert/strict";
import {localVoices,speechChunks,createLocalSpeech} from "../public/mobile/speech.js";
const pt={voiceURI:"pt",name:"Português",lang:"pt-BR",localService:true};
const en={voiceURI:"en",name:"English",lang:"en-US",localService:true};
const remote={voiceURI:"remote",name:"Remota",lang:"pt-BR",localService:false};
function fixture(){
 const spoken=[],events=[];let voices=[remote,en,pt],cancelled=0;
 const synth={paused:false,getVoices:()=>voices,speak:u=>spoken.push(u),pause(){this.paused=true;},resume(){this.paused=false;},cancel(){cancelled++;}};
 class Utterance{constructor(text){this.text=text;}}
 const speech=createLocalSpeech({synth,Utterance,onState:s=>events.push(s)});
 return {speech,synth,spoken,events,setVoices:v=>voices=v,cancelled:()=>cancelled};
}
test("Voz de resposta: somente localService estritamente verdadeiro e preferência portuguesa",()=>{
 const f=fixture();assert.deepEqual(localVoices(f.synth).map(v=>v.voiceURI),["pt","en"]);
 f.setVoices([remote,{voiceURI:"x",lang:"pt",localService:undefined},pt,pt]);assert.deepEqual(localVoices(f.synth),[pt]);
 assert.equal(f.speech.play("resposta","remote",1),false);assert.equal(f.spoken.length,0);
 assert.equal(f.speech.play("resposta","pt",2),false);assert.equal(f.spoken.length,0);
 assert.equal(createLocalSpeech({}).available,false);
});
test("Voz de resposta: blocos limitados, fala sequencial, pausa/retomada e cancelamento de evento antigo",()=>{
 const f=fixture(),text=("Uma resposta extensa. ").repeat(30);
 const parts=speechChunks(text);assert.ok(parts.length>1);assert.equal(parts.join(" "),text.trim());
 assert.ok(speechChunks("😀".repeat(500)).every(s=>Array.from(s).length<=180));
 assert.equal(f.speech.play(text,"pt",1.25),true);assert.equal(f.spoken.length,1);assert.equal(f.spoken[0].voice,pt);assert.equal(f.spoken[0].rate,1.25);
 f.speech.pause();assert.equal(f.speech.status,"paused");assert.equal(f.synth.paused,true);
 f.spoken[0].onend();assert.equal(f.spoken.length,1);f.speech.resume();assert.equal(f.spoken.length,2);
 for(let i=1;i<parts.length;i++)f.spoken[i].onend();
 assert.equal(f.speech.status,"done");assert.equal(f.spoken.length,parts.length);
 f.speech.play(text,"pt",1);const stale=f.spoken.at(-1);f.speech.stop();const count=f.spoken.length;stale.onend();assert.equal(f.spoken.length,count);assert.equal(f.speech.status,"idle");
});
test("Voz de resposta: desaparecimento de voz local, falha do dispositivo e ausência de fallback remoto",()=>{
 const f=fixture();f.speech.play("Um texto","pt",1);const stale=f.spoken[0];f.setVoices([remote]);f.speech.refresh();assert.equal(f.speech.status,"error");stale.onend();assert.equal(f.spoken.length,1);
 f.setVoices([pt]);f.speech.play("Outra resposta","pt",1);f.spoken.at(-1).onerror();assert.equal(f.speech.status,"error");
 assert.ok(f.events.some(e=>e.status==="error"));
});
