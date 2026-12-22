// Local PDF text extraction, with explicit trusted engine configuration. No shell/network.
import {spawn} from "node:child_process";
import {accessSync,constants,statSync} from "node:fs";
import {isAbsolute,basename} from "node:path";
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
export function createPdfTextEngine({executable=process.env.PLAN_B_PDFTOTEXT||(process.platform==="linux"?"/usr/bin/pdftotext":null)}={}){
 function status(){
  let available=false;
  if(typeof executable==="string"&&isAbsolute(executable)&&/^pdftotext(?:\.exe)?$/i.test(basename(executable))){
   try{available=statSync(executable).isFile();accessSync(executable,constants.X_OK);}catch{available=false;}
  }
  return {available,engine:"Poppler pdftotext",configured:!!executable,maxPages:50};
 }
 async function extract({bytes,first,last,signal}){
  if(!status().available)fail(503,"Motor PDF local indisponível. Configure PLAN_B_PDFTOTEXT com o caminho absoluto de pdftotext.exe e reinicie.");
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<1||last<first||last-first>=50||last>100000)fail(400,"Intervalo inválido (até 50 páginas)");
  if(!Buffer.isBuffer(bytes)||bytes.length<8||bytes.length>5*1024*1024||bytes.subarray(0,5).toString()!=="%PDF-")fail(400,"PDF inválido");
  if(signal?.aborted)fail(409,"Extração cancelada");
  const raw=await new Promise((resolve,reject)=>{
   const proc=spawn(executable,["-f",String(first),"-l",String(last),"-enc","UTF-8","-eol","unix","-layout","-","-"],{windowsHide:true,stdio:["pipe","pipe","ignore"],shell:false});
   let n=0,finished=false;const chunks=[];
   const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener("abort",abort);};
   const finish=(error,value)=>{if(finished)return;finished=true;cleanup();if(error){proc.kill();reject(error);}else resolve(value);};
   const error=(status,message)=>Object.assign(Error(message),{status});
   const abort=()=>finish(error(409,"Extração cancelada"));
   const timer=setTimeout(()=>finish(error(503,"Tempo de extração excedido")),30000);
   signal?.addEventListener("abort",abort,{once:true});
   proc.on("error",()=>finish(error(503,"Não foi possível iniciar o extrator PDF local")));
   proc.stdin.on("error",()=>{});
   proc.stdout.on("data",chunk=>{n+=chunk.length;if(n>512*1024)finish(error(413,"Texto excede 512 KiB; use um intervalo menor"));else if(!finished)chunks.push(chunk);});
   proc.on("close",code=>code===0?finish(null,Buffer.concat(chunks)):finish(error(422,"PDF não pôde ser lido. Verifique senha, integridade ou intervalo de páginas.")));
   proc.stdin.end(bytes);
  });
  const chunks=raw.toString("utf8").split("\f");if(chunks.at(-1)==="")chunks.pop();
  if(!chunks.length||chunks.length>last-first+1)fail(422,"Resultado de páginas não reconhecido");
  return chunks.map((text,i)=>({page:first+i,text:text.replace(/\u0000/g,"").trim()}));
 }
 return {status,extract};
}
