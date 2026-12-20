import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAutoControl } from "./autocontrol.mjs";
const dataDir=process.env.PLANB_DATA_DIR?resolve(process.env.PLANB_DATA_DIR):resolve(dirname(fileURLToPath(import.meta.url)),"../Dados");
const agent=createAutoControl({auditDir:join(dataDir,"AutoControl")});
const rl=createInterface({input:stdin,output:stdout});
let stopping=false;
const stop=async()=>{
 if(stopping)return;stopping=true;
 try{await agent.stop();}catch(e){console.error("Falha ao registrar parada:",e.message);}
 rl.close();
};
rl.on("SIGINT",()=>{void stop();});
process.on("SIGINT",()=>{void stop();});
const clean=s=>s.trim().replace(/^"(.*)"$/,"$1");
try{
 console.log("AutoControl AI — AUTO-001 | local, somente leitura\nNenhuma pasta autorizada. Sem acesso remoto, escrita, comandos livres, cliques ou teclado.");
 while(!stopping){
  const status=agent.status();
  console.log("\nPasta autorizada:",status.authorized?"sim":"não","\n1. Autorizar pasta nesta sessão\n2. Listar pasta/subpasta\n3. Ler prévia UTF-8 de texto (até 16 KiB)\n4. Listar processos (Windows)\n5. Listar janelas e títulos (Windows, sessão atual)\n6. Revogar acesso à pasta\n0. Parar AutoControl");
  let choice;
  try{choice=(await rl.question("Escolha: ")).trim();}catch(e){if(stopping)break;throw e;}
  try{
   if(choice==="0"){await stop();break;}
   if(choice==="1"){
    const folder=clean(await rl.question("Caminho completo de uma pasta específica: "));
    const confirmation=await rl.question("Autorizar listagem e leitura de arquivos de texto nesta pasta? Digite AUTORIZAR: ");
    if(confirmation==="AUTORIZAR")console.log("Pasta autorizada:",await agent.authorize(folder,true));
    else console.log("Cancelado.");
   }else if(choice==="2"){
    const p=clean(await rl.question("Subpasta relativa (Enter para a raiz autorizada): "));
    const r=await agent.list(p);if(!stopping){console.table(r.entries);if(r.truncated)console.log("Limite atingido; liste uma subpasta específica.");}
   }else if(choice==="3"){
    const p=clean(await rl.question("Caminho relativo do arquivo de texto: "));
    const r=await agent.preview(p);if(!stopping)console.log("\n--- PRÉVIA LOCAL ---\n"+r.text+"\n--- FIM ---");
   }else if(choice==="4"||choice==="5"){
    const yes=await rl.question(choice==="5"?"Os títulos das janelas podem conter informações pessoais. Digite LISTAR para mostrar localmente: ":"Listar nomes e IDs de processos localmente? Digite LISTAR: ");
    if(yes==="LISTAR"){const rows=await agent.inventory(choice==="4"?"processes":"windows",true);if(!stopping)console.table(rows);}
    else console.log("Cancelado.");
   }else if(choice==="6"){await agent.revoke();console.log("Acesso revogado.");}
   else console.log("Escolha inválida.");
  }catch(e){if(!stopping)console.error("Operação não concluída:",e.message);}
 }
}catch(e){if(!stopping){console.error(e.message);process.exitCode=1;}}
finally{await stop();}
