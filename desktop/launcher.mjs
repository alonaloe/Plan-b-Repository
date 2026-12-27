import {prepareDocumentFolders,documentEngineSetup,inspectDependencyFolders} from "./document-text.mjs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { stdin, stdout } from "node:process";
import {nativeSession} from "./native-session.mjs";
import {supervise,startupShortcut} from "./supervisor.mjs";
import { activeVersion, createBackup, verifyBackup, restoreBackup, createEncryptedBackup, verifyEncryptedBackup, restoreEncryptedBackup, installUpdate, rollbackVersion } from "./maintenance.mjs";

const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const dataDir=join(root,"Dados");
function child(file,args=[]){
  const r=spawnSync(process.execPath,[file,...args],{stdio:"inherit",env:{...process.env,PLANB_DATA_DIR:dataDir}});
  if(r.error)throw r.error;
  if(r.status!==0&&r.signal!=="SIGINT")throw Error("Processo terminou com código "+(r.status??r.signal));
}
function start(open=true){
  const v=activeVersion(root);
  console.log(open?"Abrindo Plan-B":"Servidor local Plan-B (mantenha este console aberto; Ctrl+C encerra)",v.manifest.version,v.manifest.id.slice(0,12));
  if(open&&process.platform==="win32"){
    const exe=join(root,"Plan-B.exe");
    if(!existsSync(exe))throw Error("Janela nativa ausente. Extraia o pacote Windows completo.");
    const app=spawnSync(exe,[],{stdio:"ignore",windowsHide:true});if(app.error)throw app.error;if(app.status!==0)throw Error("Janela nativa terminou com código "+app.status);
    return;
  }
  child(join(v.dir,"desktop","server.mjs"),[]);
}
function autoControl(){const v=activeVersion(root),file=join(v.dir,"desktop","autocontrol-cli.mjs");if(!existsSync(file))throw Error("AutoControl não disponível nesta versão");child(file);}
async function supervised(){
 const controller=new AbortController(),stop=()=>controller.abort();
 process.on("SIGINT",stop);process.on("SIGTERM",stop);
 console.log("Plan-B supervisionado. Ctrl+C para parar. Não é serviço Windows.");
 try{
  const result=await supervise({getVersion:()=>{const v=activeVersion(root);const m=v.manifest.version.match(/^2\.1-desktop-alpha\.(\d+)$/);if(!m||Number(m[1])<22)throw Error("Supervisão exige Alpha 22 ou posterior. Use o servidor normal.");return v;},dataDir,signal:controller.signal});
  console.log("Supervisão encerrada:",result.reason);
 }finally{process.off("SIGINT",stop);process.off("SIGTERM",stop);}
}
function startup(action){const report=startupShortcut({root,action});console.log("Atalho de inicialização:",report.state==="configured"?"configurado (Windows pode desativá-lo nas configurações)":"ausente",report.shortcut);}
function diagnostic(args=[]){const v=activeVersion(root);child(join(v.dir,"desktop","diagnostic.mjs"),args);}
function status(){
  const v=activeVersion(root);
  console.log("Plan-B:",v.manifest.version,"\nVersão:",v.manifest.id,"\nAnterior:",v.previous??"nenhuma","\nNode:",process.version,"\nDados:",dataDir,"\nBloqueio em uso:",existsSync(join(dataDir,".planb.lock"))?"sim":"não");
  const folder=join(root,"Backups");console.log("Backups:",existsSync(folder)?readdirSync(folder).sort().reverse().join("\n  ")||"nenhum":"nenhum");
}
function documentSetup(prepare=false){
 if(prepare)prepareDocumentFolders(dataDir);
 const {paths,pdf,ocr}=documentEngineSetup(dataDir);
 console.log("\n=== MOTORES LOCAIS DE DOCUMENTOS ===");
 console.log("Leitor PDF:",pdf.available?"disponível":"não encontrado","\nOCR imagem:",ocr.available?"disponível":"não encontrado","\nOCR PDF:",ocr.pdfAvailable?"disponível":"não encontrado");
 console.log("Poppler: coloque a pasta bin completa (executáveis e DLLs) em",paths.poppler);
 console.log("Tesseract: coloque instalação portátil completa, com tessdata e idiomas, em",paths.ocrFolder);
 console.log("Nenhum download ou instalação automática foi feito. Use fontes confiáveis. Atualize o diagnóstico após completar a cópia dos motores portáteis (Alpha 132+). Mudanças nas variáveis de ambiente exigem reinício.");
 console.log("Variáveis PLAN_B_PDFTOTEXT, PLAN_B_PDFTOPPM, PLAN_B_TESSERACT continuam opcionais e têm precedência.");
}
function prepareVoiceFolder(){
 const [f]=inspectDependencyFolders(dataDir,{prepare:true,scope:"voice"});
 if(f.state!=="ready")throw Error("Pasta Voz bloqueada ou redirecionada; nenhum arquivo foi substituído.");
 console.log("Pasta preparada:",join(dataDir,"Voz"));
}
const clean=s=>s.trim().replace(/^"(.*)"$/,"$1");
async function menu(){
  let muted=false;
  const output=new Writable({write(chunk,encoding,callback){if(!muted)stdout.write(chunk,encoding);callback();}});
  const rl=createInterface({input:stdin,output,terminal:!!(stdin.isTTY&&stdout.isTTY)});
  async function secret(prompt){
    if(!stdin.isTTY||!stdout.isTTY)throw Error("Use um console interativo para digitar a senha sem exibição");
    stdout.write(prompt);muted=true;
    try{return await rl.question("");}finally{muted=false;stdout.write("\n");}
  }
  try{
    for(;;){
      console.log("\n=== PLAN-B | CENTRO DE COMANDO ===\n1. Abrir Plan-B\n2. Diagnóstico\n3. Versão e backups\n4. Criar backup\n5. Restaurar backup\n6. Instalar atualização de pasta extraída\n7. Voltar à versão anterior (sem restaurar dados)\n8. AutoControl AI (controle local opcional)\n9. Manter servidor local aberto (sem navegador)\n10. Preparar IA e voz\n11. Servidor supervisionado (recuperação limitada)\n12. Inicialização no Windows\n13. Verificar backup sem restaurar\n14. Preparar motores de documentos\n15. Criar backup integral protegido\n16. Verificar backup protegido\n17. Restaurar backup protegido (instalação nova)\n0. Sair");
      const choice=(await rl.question("Escolha: ")).trim();
      try{
        if(choice==="0")return;
        if(choice==="1"){rl.pause();start();rl.resume();}
        else if(choice==="2"){rl.pause();diagnostic();rl.resume();}
        else if(choice==="3")status();
        else if(choice==="4")console.log("Backup validado:",createBackup(root).folder);
        else if(choice==="5"){
          const folder=clean(await rl.question("Caminho da pasta do backup: "));
          if(folder&&(await rl.question("Isto substitui o banco atual por um backup anterior. Digite RESTAURAR para confirmar: "))==="RESTAURAR")console.log(restoreBackup(root,folder));
          else console.log("Cancelado.");
        }else if(choice==="6"){
          const folder=clean(await rl.question("Caminho da pasta Plan-B extraída de uma atualização confiável: "));
          console.log("Hashes detectam alterações; não provam autoria. Use somente o pacote oficial do seu repositório.");
          if(folder&&(await rl.question("Digite ATUALIZAR para confirmar: "))==="ATUALIZAR")console.log(installUpdate(root,folder));
          else console.log("Cancelado.");
        }else if(choice==="7"){
          if((await rl.question("Voltar somente o programa; seus dados não serão revertidos. Digite VOLTAR: "))==="VOLTAR")console.log(rollbackVersion(root));
          else console.log("Cancelado.");
        }else if(choice==="8"){rl.pause();autoControl();rl.resume();}
        else if(choice==="9"){rl.pause();start(false);rl.resume();}
        else if(choice==="10"){rl.pause();diagnostic(["--preparar-ia"]);rl.resume();}
        else if(choice==="11"){rl.pause();await supervised();rl.resume();}
        else if(choice==="12"){
          console.log("1. Consultar atalho  2. Ativar ao entrar no Windows  3. Remover atalho");
          const a=(await rl.question("Escolha: ")).trim();
          if(a==="1")startup("status");
          else if(a==="2"&&(await rl.question("Abrirá um console visível ao entrar no Windows. Digite ATIVAR: "))==="ATIVAR")startup("enable");
          else if(a==="3"&&(await rl.question("Remover apenas o atalho desta instalação? Digite REMOVER: "))==="REMOVER")startup("disable");
          else console.log("Cancelado.");
        }
        else if(choice==="13"){const folder=clean(await rl.question("Caminho da pasta do backup: "));if(folder)console.log(verifyBackup(folder));else console.log("Cancelado.");}
        else if(choice==="14"){documentSetup(true);}
        else if(choice==="15"){
          console.log("Feche o servidor. Todos os dados SQLite, incluindo anexos, serão protegidos. Guarde a senha separadamente; não há recuperação de senha.");
          const pass=await secret("Senha do backup (mín. 12 caracteres): ");
          if(pass!==await secret("Repita a senha: "))throw Error("Senhas diferentes");
          console.log("Backup protegido validado:",createEncryptedBackup(root,pass));
        }else if(choice==="16"){
          const file=clean(await rl.question("Caminho do arquivo .pbbackup: "));
          if(file)console.log(verifyEncryptedBackup(file,await secret("Senha: ")));
        }else if(choice==="17"){
          const file=clean(await rl.question("Caminho do arquivo .pbbackup: "));
          if(file&&(await rl.question("Somente nesta instalação nova, sem banco. Digite RESTAURAR: "))==="RESTAURAR")console.log(restoreEncryptedBackup(root,file,await secret("Senha: ")));
          else console.log("Cancelado.");
        }
        else console.log("Escolha inválida.");
      }catch(e){console.error("Falha:",e.message);rl.resume();}
    }
  }finally{rl.close();}
}
try{
 const command=process.argv[2]??"menu";
 if(command==="native-serve"||command==="native-smoke")await nativeSession(root,{smoke:command==="native-smoke"});
 else if(command==="start")start();
 else if(command==="serve")start(false);
 else if(command==="supervise")await supervised();
 else if(command==="startup-status")startup("status");
 else if(command==="diagnostic")diagnostic();
 else if(command==="setup-ai")diagnostic(["--preparar-ia"]);
 else if(command==="setup-status")diagnostic(["--status-ia"]);
 else if(command==="setup-documents")documentSetup(true);
 else if(command==="setup-voice-folder")prepareVoiceFolder();
 else if(command==="documents-status")documentSetup(false);
 else if(command==="autocontrol")autoControl();
 else if(command==="status")status();
 else if(command==="backup")console.log(createBackup(root));
 else if(command==="verify-backup"){if(!process.argv[3])throw Error("Informe a pasta do backup");console.log(JSON.stringify(verifyBackup(process.argv[3]),null,2));}
 else if(command==="menu")await menu();
 else throw Error("Comando desconhecido");
}catch(e){console.error("Plan-B:",e.message);process.exitCode=1;}

