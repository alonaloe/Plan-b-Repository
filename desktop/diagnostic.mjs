import {mkdtempSync,mkdirSync,writeFileSync,rmSync,lstatSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {createInterface} from "node:readline/promises";
import {stdin,stdout} from "node:process";
import {acquireDataLock} from "./lock.mjs";
import {startDesktop,createOllamaClient} from "./server.mjs";
import {inspectAiSetup,testLocalModel,createLocalVoice} from "./local-voice.mjs";
import {inspectDependencyFolders} from "./document-text.mjs";

const dataDir=resolve(process.env.PLANB_DATA_DIR??join(dirname(fileURLToPath(import.meta.url)),"../Dados"));
const ollama=createOllamaClient();
async function diagnoseDb(){
 const temp=mkdtempSync(join(tmpdir(),"planb-diagnostic-"));
 const distDir=join(temp,"dist"),dataDir=join(temp,"data");
 mkdirSync(distDir);writeFileSync(join(distDir,"index.html"),"<html><head></head><body>Diagnostic</body></html>");
 let run;
 try{
  run=await startDesktop({distDir,dataDir,port:0});
  const request=async(path,body)=>{const r=await fetch(run.url+path,body?{method:"POST",headers:{origin:run.url,"content-type":"application/json"},body:JSON.stringify(body)}:{});if(!r.ok)throw Error(await r.text());return r.json();};
  const spaces=await request("/api/spaces");
  await request("/api/cards",{spaceId:spaces[0].id,title:"Teste persistencia",type:"tarefa"});
  await run.close();run=null;
  run=await startDesktop({distDir,dataDir,port:0});
  if(!(await request("/api/cards")).some(c=>c.title==="Teste persistencia"))throw Error("Registro perdido");
  console.log("OK: SQLite local, HTTP e persistencia apos reiniciar. Banco real nao alterado.");
 }finally{if(run)await run.close();rmSync(temp,{recursive:true,force:true});}
}
async function report(){
 const r=await inspectAiSetup({dataDir,ollama});
 console.log("\n=== PREPARAÇÃO DA IA LOCAL ===");
 console.log(`Sistema: ${r.platform} ${r.arch} | ${r.cores} núcleos lógicos\nRAM livre/total: ${r.ramFreeMiB}/${r.ramTotalMiB} MiB\nDisco livre na unidade do Plan-B: ${r.diskFreeMiB??"indisponível"} MiB`);
 console.log("Ollama:",r.ollama.status==="models-found"?"modelos locais detectados":r.ollama.status==="no-local-models"?"serviço responde, sem modelo GGUF compatível":"serviço indisponível ou resposta inválida");
 for(const m of r.ollama.models)console.log("  -",m.name,Math.round(m.size/1024/1024),"MiB em disco (não é requisito de RAM)");
 console.log("Voz:");for(const f of r.voice.files)console.log("  -",f.name,f.found?"encontrado":"ausente ou inválido");
 console.log("Presença de arquivos não comprova autenticidade nem funcionamento. O status não comprova isolamento da nuvem.");
 console.log("Motores de documentos (presença, não execução):",r.documents.pdfText?"PDF texto encontrado":"PDF texto pendente","·",r.documents.imageOcr?"OCR imagem encontrado":"OCR imagem pendente","·",r.documents.pdfOcr?"OCR PDF encontrado":"OCR PDF pendente");
 for(const f of r.folders)console.log("  "+f.path+": "+({ready:"pasta disponível",missing:"pasta ausente",blocked:"pasta bloqueada ou redirecionada"}[f.state]));
 for(const a of r.advisories)console.log("Aviso:",a);
 return r;
}
const instructions=()=>console.log(`
1. Ollama Windows: https://ollama.com/download/windows
   Instale pelo fornecedor, inicie o Ollama e obtenha um modelo GGUF local adequado ao seu PC. A biblioteca de modelos fica em https://ollama.com/library .
   Para modo somente local, use a configuração oficial OLLAMA_NO_CLOUD=1 ou disable_ollama_cloud=true no server.json do Ollama; reinicie o Ollama. Confira https://docs.ollama.com/faq .
2. Whisper.cpp CPU: https://github.com/ggml-org/whisper.cpp/releases
   FFmpeg: https://ffmpeg.org/download.html
   Modelo multilingual ggml-base.bin: https://huggingface.co/ggerganov/whisper.cpp/tree/main
   Coloque os executáveis e dependências DLL confiáveis, além do modelo, em Dados/Voz.
3. Execute novamente a verificação e depois os testes explícitos.
   Nenhuma instalação, alteração de configuração ou download é executado pelo assistente.`);
async function menu(){
 const rl=createInterface({input:stdin,output:stdout});
 try{
  for(;;){
   console.log("\n=== PLAN-B | PREPARAR IA E VOZ ===\n1. Verificar componentes e recursos\n2. Instruções e fontes oficiais\n3. Preparar pastas locais de voz e documentos\n4. Testar Ollama com pergunta fictícia\n5. Testar voz com arquivo WAV de teste\n0. Voltar");
   const c=(await rl.question("Escolha: ")).trim();if(c==="0")return;
   try{
    if(c==="1")await report();
    else if(c==="2")instructions();
    else if(c==="3"){
     const folders=inspectDependencyFolders(dataDir,{prepare:true});
     for(const f of folders)console.log(f.path, f.state==="ready"?"disponível":"não preparada; revise permissões ou redirecionamento");
     console.log("Nenhum arquivo ou instalador baixado.");
    }else if(c==="4"){
     const r=await report();if(!r.ollama.models.length)continue;
     r.ollama.models.forEach((m,i)=>console.log(i+1,m.name));
     const n=Number(await rl.question("Número do modelo: "));const m=r.ollama.models[n-1];if(!Number.isInteger(n)||!m){console.log("Modelo inválido");continue;}
     if((await rl.question("Confirme Ollama somente local, sem nuvem. Digite TESTAR: "))!=="TESTAR")continue;
     console.log("Executando teste fictício no modelo local...");
     const release=acquireDataLock(dataDir,"teste IA");
     let out;try{out=await testLocalModel(ollama,m.name);}finally{release();}
     console.log(out.matched&&!out.truncated?"OK: modelo respondeu ao marcador de diagnóstico.":"Modelo respondeu, mas não seguiu exatamente a instrução ou a resposta foi truncada.");
    }else if(c==="5"){
     if(process.platform!=="win32"){console.log("Teste de voz disponível neste pacote somente no Windows.");continue;}
     const voice=createLocalVoice({dataDir});if(!voice.status().ready){console.log("Prepare os três arquivos de voz primeiro.");continue;}
     console.log("Use um WAV fictício curto (até 5 MiB e 3 min); não será guardado no banco. Apenas binários confiáveis devem ser executados.");
     const file=resolve((await rl.question("Caminho do WAV de teste: ")).trim().replace(/^"(.*)"$/,"$1"));
     if(!file.toLowerCase().endsWith(".wav"))throw Error("Selecione um arquivo WAV");
     const st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.size>5*1024*1024||st.size<44)throw Error("Arquivo de teste inválido");
     if((await rl.question("Executar FFmpeg e Whisper locais neste arquivo? Digite TESTAR: "))!=="TESTAR")continue;
     const release=acquireDataLock(dataDir,"teste voz");
     let out;try{const bytes=await readFile(file);out=await voice.transcribe({bytes,mime:"audio/wav",language:"pt"});}finally{release();}
     console.log("Motor retornou texto. Confira se corresponde ao áudio:",out.text);
    }else console.log("Escolha inválida");
   }catch(e){console.log("Falha:",e.message);}
  }
 }finally{rl.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try {
  if(process.argv.includes("--preparar-ia"))await menu();
  else if(process.argv.includes("--status-ia"))await report();
  else{await diagnoseDb();if(process.env.PLANB_DATA_DIR)await report();}
 }catch(e){console.error("FALHA:",e.message);process.exitCode=1;}
}
