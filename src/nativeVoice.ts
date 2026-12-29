export type VoiceBridge = { voiceListen(id:string):void; voiceCancel(id:string):void; voiceSpeak(id:string,text:string,rate:number):void; voiceStop():void };
type VoiceEvent = {id:string;kind:string;text:string};
type Callbacks = {onResult?:(text:string)=>void;onEnd:(completed:boolean)=>void;onError?:(message:string)=>void};
export function createNativeVoice(target:EventTarget, bridge:VoiceBridge, timeoutMs=120000){
  let serial=0;
  let active:{id:string;mode:"listen"|"speak";cb:Callbacks;timer:ReturnType<typeof setTimeout>}|null=null;
  function finish(completed:boolean,error?:string,result?:string){
    const job=active;if(!job)return;active=null;clearTimeout(job.timer);
    if(error)job.cb.onError?.(error);
    if(result!==undefined)job.cb.onResult?.(result);
    job.cb.onEnd(completed);
  }
  function stop(){
    const job=active;if(!job)return;
    finish(false);
    try{if(job.mode==="listen")bridge.voiceCancel(job.id);else bridge.voiceStop();}catch{}
  }
  function receive(e:Event){
    const d=(e as CustomEvent<VoiceEvent>).detail;if(!active||!d||d.id!==active.id)return;
    if(d.kind==="error"){finish(false,d.text||"Serviço de voz indisponível.");return;}
    if(d.kind==="cancel"){finish(false);return;}
    if(d.kind==="result"&&active.mode==="listen"){if(typeof d.text==="string"&&d.text.trim()&&d.text.length<=6000)finish(true,undefined,d.text);else finish(false,"Transcrição inválida.");return;}
    if(d.kind==="done"&&active.mode==="speak")finish(true);
  }
  target.addEventListener("pb:native-voice",receive);
  function start(mode:"listen"|"speak",cb:Callbacks,text="",rate=1){
    stop();const id="v"+Date.now()+"-"+(++serial);
    const timer=setTimeout(()=>{if(active?.id===id){const job=active;finish(false,"O serviço de voz não respondeu. Tente novamente.");try{if(job.mode==="listen")bridge.voiceCancel(id);else bridge.voiceStop();}catch{}}},timeoutMs);
    active={id,mode,cb,timer};
    try{if(mode==="listen")bridge.voiceListen(id);else bridge.voiceSpeak(id,text,rate);}catch{finish(false,"Serviço de voz indisponível.");}
    return ()=>{if(active?.id===id)stop();};
  }
  return {listen:(cb:Callbacks)=>start("listen",cb),speak:(text:string,rate:number,cb:Callbacks)=>start("speak",cb,text,rate),stop,dispose(){stop();target.removeEventListener("pb:native-voice",receive);}};
}
