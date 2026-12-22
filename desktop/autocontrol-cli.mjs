import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAutoControl, validateWindowElements, selectWindowButton } from "./autocontrol.mjs";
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
 console.log("AutoControl AI — AUTO-003 | local\nNenhuma pasta autorizada. Controle Windows opcional por sessão; nenhuma conexão remota.");
 while(!stopping){
  const status=agent.status();
  console.log("\nPasta autorizada:",status.authorized?"sim":"não","\n1. Autorizar pasta nesta sessão\n2. Listar pasta/subpasta\n3. Ler prévia UTF-8 de texto (até 16 KiB)\n4. Listar processos (Windows)\n5. Listar janelas e títulos (Windows, sessão atual)\n6. Revogar acesso à pasta\n7. Ativar/usar controle Windows (mouse, teclado, programas)\n0. Parar AutoControl");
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
   }else if(choice==="7"){
    if(agent.status().mode!=="local-control"){
     const answer=await rl.question("Ativar controle local de mouse, teclado e programas nesta sessão? Digite ATIVAR: ");
     if(answer!=="ATIVAR"){console.log("Cancelado.");continue;}
     await agent.enableControl(true);
    }
    let target=null;
    while(!stopping&&agent.status().mode==="local-control"){
     console.log("\nControle ativo. Após cada comando de entrada, troque para a janela desejada. Aguarde 3 segundos. Segure F12 durante a contagem para cancelar. Ctrl+C encerra no console.\n1. Posição do mouse | 2. Mover | 3. Clicar | 4. Digitar texto | 5. Atalho | 6. Abrir programa | 7. Selecionar janela alvo de teclado | 8. Focar janela alvo | 9. Limpar alvo | 10. Sequência de teclado | 11. Acionar botão identificado | 0. Desativar controle");
     const op=(await rl.question("Escolha: ")).trim();let a;
     if(op==="0"){await agent.disableControl();break;}
     if(op==="11"){
      if(!target){console.log("Selecione uma janela primeiro (opção 7).");continue;}
      if(await rl.question("Ler botões nesta janela localmente? Digite LISTAR: ")!=="LISTAR")continue;
      console.log("Alterne para a janela alvo em até 3 segundos. F12 cancela.");
      const raw=await agent.inspectWindow(target,true),snapshot=validateWindowElements(raw);
      if(snapshot.truncated){console.log("Inventário parcial: nenhuma invocação disponível.");continue;}
      const buttons=snapshot.items.map((item,index)=>({item,index})).filter(({item})=>item.role==="Button"&&item.enabled&&item.name.trim());
      console.table(buttons.map(({item,index})=>({n:index+1,nome:item.name,x:item.bounds.x,y:item.bounds.y})));
      const n=Number((await rl.question("Número do botão (0 cancela): ")).trim());
      if(!Number.isInteger(n)||n<1)continue;
      const selector=selectWindowButton(raw,n-1);
      console.log("Botão escolhido:",selector.name,selector.bounds);
      if(await rl.question("Invocar este botão uma vez? Digite EXECUTAR: ")!=="EXECUTAR")continue;
      console.log("Volte à mesma janela em até 3 segundos. F12 cancela.");
      try{await agent.invokeElement(target,selector,true);console.log("InvokePattern aceito; confira o resultado na janela.");}
      catch{console.error("Invocação não confirmada. Confira a janela e o efeito antes de repetir.");}
      continue;
     }
     if(op==="10"){
      if(!target){console.log("Selecione uma janela primeiro.");continue;}
      const steps=[];
      for(let i=0;i<10;i++){
       const kind=(await rl.question("Passo "+(i+1)+": T = texto, K = teclas, Enter = terminar: ")).trim().toUpperCase();
       if(!kind)break;
       if(kind==="T")steps.push({kind:"type",text:await rl.question("Texto fictício (não digite senhas): ")});
       else if(kind==="K")steps.push({kind:"key",keys:(await rl.question("Teclas separadas por +: ")).toUpperCase().split("+").map(s=>s.trim())});
       else{console.log("Tipo inválido; sequência descartada.");steps.length=0;break;}
      }
      if(!steps.length)continue;
      console.table(steps.map((s,i)=>({passo:i+1,acao:s.kind==="type"?"Digitar texto ("+s.text.length+" caracteres)":"Teclas "+s.keys.join("+")})));
      if(await rl.question("Executar esta sequência na janela selecionada? Cada passo espera 3 segundos, F12 cancela. Digite EXECUTAR: ")!=="EXECUTAR")continue;
      console.log("Mude para o alvo. Não troque de janela durante a sequência.");
      const r=await agent.keyboardSequence({target,steps},true);if(!stopping)console.log(r.completed+"/"+r.total+" passos aceitos pelo Windows; confira o resultado.");continue;
     }
     if(op==="7"){
      if(await rl.question("Listar janelas e títulos localmente? Digite LISTAR: ")!=="LISTAR")continue;
      const rows=await agent.inventory("targets",true);
      console.table(rows.map((r,i)=>({n:i+1,pid:r.pid,name:r.name,title:r.title})));
      const n=Number((await rl.question("Número da janela (0 cancela): ")).trim()),r=rows[n-1];
      if(!Number.isInteger(n)||!r){console.log("Alvo não alterado.");continue;}
      if(await rl.question("Vincular teclado a esta janela? Digite VINCULAR: ")!=="VINCULAR")continue;
      target={pid:r.pid,handle:r.handle,started:r.started};console.log("Janela alvo selecionada:",r.name,r.title);continue;
     }
     if(op==="9"){target=null;console.log("Alvo de teclado removido.");continue;}
     if(op==="8"){if(!target){console.log("Selecione uma janela primeiro.");continue;}a={kind:"focus",target};}
     else if(op==="1")a={kind:"position"};
     else if(op==="2"){const xy=(await rl.question("Coordenadas x y: ")).trim().split(/\s+/).map(Number);if(xy.length!==2)throw Error("Informe x y");a={kind:"move",x:xy[0],y:xy[1]};}
     else if(op==="3")a={kind:"click",button:(await rl.question("left/right/double: ")).trim()};
     else if(op==="4")a={kind:"type",text:await rl.question("Texto simples (não digite senhas): ")};
     else if(op==="5")a={kind:"key",keys:(await rl.question("Teclas separadas por + (ex. CTRL+S): ")).toUpperCase().split("+").map(s=>s.trim())};
     else if(op==="6")a={kind:"open",path:clean(await rl.question("Caminho absoluto do executável .exe: "))};
     else{console.log("Inválido.");continue;}
     if(target&&["type","key"].includes(a.kind))a.target=target;
     if(target&&["move","click"].includes(a.kind))console.log("Atenção: mouse usa coordenadas globais, não o alvo do teclado.");
     try{if(!["position","open"].includes(a.kind))console.log("Prepare a janela alvo. Segure F12 para cancelar.");const r=await agent.desktopAction(a);if(!stopping)console.log(a.kind==="position"?r:"Windows aceitou o pedido; confira o resultado.");}
     catch(e){if(!stopping)console.error("Ação não concluída. Verifique os parâmetros, janela ativa ou cancelamento.");}
    }
   }else if(choice==="6"){await agent.revoke();console.log("Acesso revogado.");}
   else console.log("Escolha inválida.");
  }catch(e){if(!stopping)console.error("Operação não concluída:",e.message);}
 }
}catch(e){if(!stopping){console.error(e.message);process.exitCode=1;}}
finally{await stop();}
