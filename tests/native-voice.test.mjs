import test from "node:test";
import assert from "node:assert/strict";
import {createNativeVoice} from "../src/nativeVoice.ts";
const fixture=()=>{
 const target=new EventTarget(),calls=[],events=[];
 const bridge={voiceListen:id=>calls.push(["listen",id]),voiceCancel:id=>calls.push(["cancel",id]),voiceSpeak:(id,t,r)=>calls.push(["speak",id,t,r]),voiceStop:()=>calls.push(["stop"])};
 const voice=createNativeVoice(target,bridge,20);
 const emit=(id,kind,text="")=>target.dispatchEvent(new CustomEvent("pb:native-voice",{detail:{id,kind,text}}));
 const cb={onResult:t=>events.push(["result",t]),onEnd:ok=>events.push(["end",ok]),onError:e=>events.push(["error",e])};
 return {voice,calls,events,emit,cb};
};
test("voice result is correlated and delivered once; stale/cross-mode events ignored",()=>{
 const f=fixture();f.voice.listen(f.cb);const id=f.calls[0][1];
 f.emit("old","result","ignore");f.emit(id,"done");assert.deepEqual(f.events,[]);
 f.emit(id,"result","Olá");f.emit(id,"result","again");assert.deepEqual(f.events,[["result","Olá"],["end",true]]);f.voice.dispose();
});
test("stopping audio or recognition suppresses late callbacks",()=>{
 const f=fixture();const stop=f.voice.speak("Resposta",1,f.cb);const id=f.calls[0][1];stop();f.emit(id,"done");assert.deepEqual(f.events,[["end",false]]);assert.deepEqual(f.calls.at(-1),["stop"]);
 f.voice.listen(f.cb);const next=f.calls.at(-1)[1];f.voice.stop();f.emit(next,"result","late");assert.deepEqual(f.calls.at(-1),["cancel",next]);assert.deepEqual(f.events,[["end",false],["end",false]]);f.voice.dispose();
});
test("rejection, service error, timeout, and no fake successful result",async()=>{
 const f=fixture();f.voice.listen(f.cb);f.emit(f.calls[0][1],"error","sem serviço");assert.deepEqual(f.events,[["error","sem serviço"],["end",false]]);
 f.voice.speak("Texto",1,f.cb);await new Promise(r=>setTimeout(r,50));assert.match(f.events.at(-2)[1],/não respondeu/);assert.deepEqual(f.events.at(-1),["end",false]);assert.deepEqual(f.calls.at(-1),["stop"]);f.voice.dispose();
});
