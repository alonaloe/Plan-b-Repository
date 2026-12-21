import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { activeVersion, createBackup, restoreBackup, installUpdate, rollbackVersion } from "./maintenance.mjs";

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
  child(join(v.dir,"desktop","server.mjs"),open?["--open"]:[]);
}
function autoControl(){const v=activeVersion(root),file=join(v.dir,"desktop","autocontrol-cli.mjs");if(!existsSync(file))throw Error("AutoControl não disponível nesta versão");child(file);}
function diagnostic(args=[]){const v=activeVersion(root);child(join(v.dir,"desktop","diagnostic.mjs"),args);}
function status(){
  const v=activeVersion(root);
  console.log("Plan-B:",v.manifest.version,"\nVersão:",v.manifest.id,"\nAnterior:",v.previous??"nenhuma","\nNode:",process.version,"\nDados:",dataDir,"\nBloqueio em uso:",existsSync(join(dataDir,".planb.lock"))?"sim":"não");
  const folder=join(root,"Backups");console.log("Backups:",existsSync(folder)?readdirSync(folder).sort().reverse().join("\n  ")||"nenhum":"nenhum");
}
const clean=s=>s.trim().replace(/^"(.*)"$/,"$1");
async function menu(){
  const rl=createInterface({input:stdin,output:stdout});
  try{
    for(;;){
      console.log("\n=== PLAN-B | CENTRO DE COMANDO ===\n1. Abrir Plan-B\n2. Diagnóstico\n3. Versão e backups\n4. Criar backup\n5. Restaurar backup\n6. Instalar atualização de pasta extraída\n7. Voltar à versão anterior (sem restaurar dados)\n8. AutoControl AI (controle local opcional)\n9. Manter servidor local aberto (sem navegador)\n10. Preparar IA e voz\n0. Sair");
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
        else console.log("Escolha inválida.");
      }catch(e){console.error("Falha:",e.message);rl.resume();}
    }
  }finally{rl.close();}
}
try{
 const command=process.argv[2]??"menu";
 if(command==="start")start();
 else if(command==="serve")start(false);
 else if(command==="diagnostic")diagnostic();
 else if(command==="setup-ai")diagnostic(["--preparar-ia"]);
 else if(command==="setup-status")diagnostic(["--status-ia"]);
 else if(command==="autocontrol")autoControl();
 else if(command==="status")status();
 else if(command==="backup")console.log(createBackup(root));
 else if(command==="menu")await menu();
 else throw Error("Comando desconhecido");
}catch(e){console.error("Plan-B:",e.message);process.exitCode=1;}

