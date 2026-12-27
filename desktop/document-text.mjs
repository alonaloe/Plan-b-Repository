// Local PDF text extraction, with explicit trusted engine configuration. No shell/network.
import {spawn} from "node:child_process";
import {accessSync,constants,statSync,mkdirSync,lstatSync,realpathSync} from "node:fs";
import {isAbsolute,basename,join,resolve,dirname,relative} from "node:path";
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
export function createPdfTextEngine({executable=process.env.PLAN_B_PDFTOTEXT||(process.platform==="linux"?"/usr/bin/pdftotext":null)}={}){
 function status(){
  let available=false;
  if(typeof executable==="string"&&isAbsolute(executable)&&!executable.startsWith("\\")&&!executable.startsWith("//")&&/^pdftotext(?:\.exe)?$/i.test(basename(executable))){
   try{available=statSync(executable).isFile();accessSync(executable,constants.X_OK);}catch{available=false;}
  }
  return {available,engine:"Poppler pdftotext",configured:!!executable,maxPages:50};
 }
 async function extract({bytes,first,last,signal}){
  if(!status().available)fail(503,"Motor PDF local indisponível. Prepare Dados/Documentos/Poppler/bin ou configure PLAN_B_PDFTOTEXT.");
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

function trustedExecutable(file,name){
 if(typeof file!=="string"||!isAbsolute(file)||file.startsWith("\\")||file.startsWith("//")||![name,name+".exe"].includes(basename(file).toLowerCase()))return false;
 try{accessSync(file,constants.X_OK);return statSync(file).isFile();}catch{return false;}
}
function localProcess(executable,args,bytes,{limit,timeout,signal,label}){
 if(signal?.aborted)return Promise.reject(Object.assign(Error("Operação cancelada"),{status:409}));
 return new Promise((resolve,reject)=>{
  const proc=spawn(executable,args,{windowsHide:true,stdio:["pipe","pipe","ignore"],shell:false,env:{...process.env,OMP_THREAD_LIMIT:"2"}});
  let n=0,finished=false;const chunks=[];
  const finish=(error,value)=>{if(finished)return;finished=true;clearTimeout(timer);signal?.removeEventListener("abort",abort);if(error){proc.kill();reject(error);}else resolve(value);};
  const error=(status,message)=>Object.assign(Error(message),{status});
  const abort=()=>finish(error(409,"Operação cancelada"));
  const timer=setTimeout(()=>finish(error(503,label+": tempo limite excedido")),timeout);
  signal?.addEventListener("abort",abort,{once:true});
  proc.on("error",()=>finish(error(503,label+": motor não iniciou")));
  proc.stdin.on("error",()=>{});
  proc.stdout.on("data",chunk=>{n+=chunk.length;if(n>limit)finish(error(413,label+": resultado excede limite"));else if(!finished)chunks.push(chunk);});
  proc.on("close",code=>code===0?finish(null,Buffer.concat(chunks)):finish(error(422,label+": não foi possível processar; verifique arquivo, página e idioma instalado")));
  proc.stdin.end(bytes);
 });
}
function dimensions(bytes){
 if(bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.toString("ascii",12,16)==="IHDR")return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
 if(bytes[0]===255&&bytes[1]===216){
  let i=2;
  while(i+4<=bytes.length){
   if(bytes[i++]!==255)break;
   while(bytes[i]===255)i++;
   const marker=bytes[i++];if(marker===0xd9||marker===0xda)break;
   if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue;
   if(i+2>bytes.length)break;const n=bytes.readUInt16BE(i);if(n<2||i+n>bytes.length)break;
   if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&n>=8)return [bytes.readUInt16BE(i+5),bytes.readUInt16BE(i+3)];
   i+=n;
  }
 }
 fail(422,"Dimensões da imagem não reconhecidas");
}
// Only the fixed dependency directories may be prepared. Never follow a
// redirected subdirectory or replace/overwrite an existing file. Presence is
// advisory, not a signature, language-pack or engine execution test.
const dependencyFolders=[
 ["voice",["Voz"]],
 ["poppler",["Documentos","Poppler","bin"]],
 ["tesseract",["Documentos","Tesseract"]]
];
function directoryState(path){
 try{
  const st=lstatSync(path);
  return st.isDirectory()&&!st.isSymbolicLink()&&relative(path,realpathSync(path))===""?"ready":"blocked";
 }catch(e){return e.code==="ENOENT"?"missing":"blocked";}
}
function checkDirectory(path,prepare){
 let state=directoryState(path);
 if(state==="missing"&&prepare){
  if(directoryState(dirname(path))!=="ready")return "blocked";
  try{mkdirSync(path);}catch(e){if(e.code!=="EEXIST")return "blocked";}
  state=directoryState(path);
 }
 return state;
}
export function inspectDependencyFolders(dataDir,{prepare=false,scope="all"}={}){
 const root=resolve(dataDir),rootState=checkDirectory(root,prepare);
 return dependencyFolders.filter(([id])=>scope==="all"||(scope==="documents"&&id!=="voice")||(scope==="voice"&&id==="voice")).map(([id,segments])=>{
  let current=root,state=rootState;
  for(const segment of segments){
   if(state!=="ready")break;
   current=join(current,segment);state=checkDirectory(current,prepare);
  }
  return {id,path:["Dados",...segments].join("/"),state};
 });
}
function portableExecutable(file,name){
 if(!trustedExecutable(file,name))return false;
 try{return !lstatSync(file).isSymbolicLink()&&relative(file,realpathSync(file))==="";}catch{return false;}
}
// User-controlled portable folders are shared by Launcher, supervisor and server.
export function documentEnginePaths(dataDir,{env=process.env,platform=process.platform}={}){
 const root=resolve(dataDir,"Documentos"),poppler=join(root,"Poppler","bin"),ocr=join(root,"Tesseract");
 const candidates={pdfText:join(poppler,"pdftotext.exe"),pdfRender:join(poppler,"pdftoppm.exe"),ocr:join(ocr,"tesseract.exe")};
 function pick(override,local,name,system){
  if(override)return override; // Invalid explicit configuration remains visible as unavailable.
  if(portableExecutable(local,name))return local;
  if(platform==="win32"&&name==="tesseract"&&env.ProgramFiles){const standard=join(env.ProgramFiles,"Tesseract-OCR","tesseract.exe");if(trustedExecutable(standard,name))return standard;}
  return platform==="linux"?system:null;
 }
 return {root,poppler,ocrFolder:ocr,candidates,
  pdfText:pick(env.PLAN_B_PDFTOTEXT,candidates.pdfText,"pdftotext","/usr/bin/pdftotext"),
  pdfRender:pick(env.PLAN_B_PDFTOPPM,candidates.pdfRender,"pdftoppm","/usr/bin/pdftoppm"),
  ocr:pick(env.PLAN_B_TESSERACT,candidates.ocr,"tesseract","/usr/bin/tesseract")};
}
export function prepareDocumentFolders(dataDir){
 const states=inspectDependencyFolders(dataDir,{prepare:true,scope:"documents"});
 if(states.some(x=>x.state!=="ready"))throw Error("Uma pasta de motores contém redirecionamento, arquivo ou acesso indisponível. Nenhum item foi substituído.");
 return documentEnginePaths(dataDir);
}
// Resolve fixed portable paths for each status / new extraction, not only when
// the server is launched. In-flight jobs retain their chosen executable.
export function createRefreshableDocumentEngines(dataDir,{pathOptions,pdfFactory=createPdfTextEngine,ocrFactory=createDocumentOcrEngine}={}){
 const paths=()=>documentEnginePaths(dataDir,pathOptions);
 const pdf=()=>pdfFactory({executable:paths().pdfText});
 const ocr=()=>{const p=paths();return ocrFactory({tesseract:p.ocr,renderer:p.pdfRender});};
 return {
  pdf:{status:()=>pdf().status(),extract:input=>pdf().extract(input)},
  ocr:{status:()=>ocr().status(),extract:input=>ocr().extract(input)}
 };
}
export function documentEngineSetup(dataDir){
 const paths=documentEnginePaths(dataDir);
 return {paths,pdf:createPdfTextEngine({executable:paths.pdfText}).status(),ocr:createDocumentOcrEngine({tesseract:paths.ocr,renderer:paths.pdfRender}).status()};
}
export const OCR_LANGUAGES=["eng","por","por+eng"];
export function createDocumentOcrEngine({tesseract=process.env.PLAN_B_TESSERACT||(process.platform==="linux"?"/usr/bin/tesseract":null),renderer=process.env.PLAN_B_PDFTOPPM||(process.platform==="linux"?"/usr/bin/pdftoppm":null)}={}){
 function status(){return {available:trustedExecutable(tesseract,"tesseract"),pdfAvailable:trustedExecutable(tesseract,"tesseract")&&trustedExecutable(renderer,"pdftoppm"),languages:OCR_LANGUAGES};}
 async function extract({bytes,mime,page,language,signal}){
  if(!OCR_LANGUAGES.includes(language)||!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>5*1024*1024)fail(400,"Documento ou idioma inválido");
  const st=status();if(!st.available)fail(503,"Prepare Dados/Documentos/Tesseract ou configure PLAN_B_TESSERACT.");
  let png=bytes;
  if(mime==="application/pdf"){
   if(!Number.isSafeInteger(page)||page<1||page>100000)fail(400,"Selecione uma página");
   if(!st.pdfAvailable)fail(503,"Configure PLAN_B_PDFTOPPM com caminho absoluto de pdftoppm.exe.");
   png=await localProcess(renderer,["-f",String(page),"-l",String(page),"-singlefile","-scale-to","2200","-png","-"],bytes,{limit:8*1024*1024,timeout:30000,signal,label:"Renderização PDF"});
   if(png.length<24||!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))fail(422,"Página não foi renderizada");
  }else if(!["image/png","image/jpeg"].includes(mime)||page!==null)fail(400,"Selecione imagem original ou página PDF");
  const [width,height]=dimensions(png);if(!width||!height||width*height>40_000_000)fail(413,"Imagem inválida ou excede 40 megapixels");
  const data=join(dirname(tesseract),"tessdata");let portableData=false;
  if(!process.env.TESSDATA_PREFIX)try{portableData=statSync(data).isDirectory();}catch{}
  const raw=await localProcess(tesseract,["stdin","stdout","-l",language,"--psm","3",...(portableData?["--tessdata-dir",data]:[])],png,{limit:128*1024,timeout:45000,signal,label:"OCR"});
  return raw.toString("utf8").replace(/\u0000/g,"").trim();
 }
 return {status,extract};
}
