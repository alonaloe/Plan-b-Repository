import {cpSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {resolve, join, dirname} from "node:path";
import {makeManifest,verifyPackage} from "../desktop/maintenance.mjs";
const root=resolve("desktop-release/Plan-B");
rmSync(root,{recursive:true,force:true});
mkdirSync(join(root,"desktop"),{recursive:true});
cpSync("dist",join(root,"dist"),{recursive:true});
cpSync("extension/opera",join(root,"dist","opera-extension"),{recursive:true});
for(const f of ["server.mjs","diagnostic.mjs","lock.mjs","maintenance.mjs","launcher.mjs","native-session.mjs","supervisor.mjs","autocontrol.mjs","autocontrol-cli.mjs","google-calendar.mjs","mamon-bridge.mjs","autopilot.mjs","host-health.mjs","quick-capture.mjs","mobile-gateway.mjs","mobile-workspace.mjs","mobile-capabilities.mjs","mobile-links.mjs","local-voice.mjs","voice-jobs.mjs","capture-organizer.mjs","personal-recall.mjs","memory-links.mjs","document-text.mjs","model-preparation.mjs","ollama-installer.mjs","component-preparation.mjs","engine-check.mjs","whisper-preparation.mjs","ffmpeg-preparation.mjs"]) cpSync("desktop/"+f,join(root,"desktop",f));
cpSync("desktop/LEIA-ME.txt",join(root,"LEIA-ME.txt"));
// Windows CI uses the official setup-node distribution. Distribute the
// unmodified executable with its license; Linux builds retain Node fallback.
if(process.platform==="win32"){
 const runtime=join(root,"runtime");mkdirSync(runtime);
 const license=join(dirname(process.execPath),"LICENSE");
 if(!existsSync(license))throw Error("Licença Node.js não encontrada na distribuição usada; pacote não pode ser distribuído");
 cpSync(process.execPath,join(runtime,"node.exe"));
 cpSync(license,join(runtime,"LICENSE.txt"));
 const native=resolve("native-publish");
 if(!existsSync(join(native,"Plan-B.exe")))throw Error("Compile a janela nativa antes de empacotar Windows");
 for(const entry of ["Plan-B.exe","WebView2Loader.dll","Microsoft.Web.WebView2.Core.dll","Microsoft.Web.WebView2.WinForms.dll"]){
  if(existsSync(join(native,entry)))cpSync(join(native,entry),join(root,entry));
 }
 if(existsSync(join(native,"notices")))cpSync(join(native,"notices"),join(root,"Licencas-Nativas"),{recursive:true});
 const boot=["Plan-B.exe","runtime/node.exe","desktop/launcher.mjs","desktop/native-session.mjs","desktop/maintenance.mjs","desktop/supervisor.mjs","desktop/document-text.mjs",...["WebView2Loader.dll","Microsoft.Web.WebView2.Core.dll","Microsoft.Web.WebView2.WinForms.dll"].filter(x=>existsSync(join(root,x)))];
 const files=Object.fromEntries(boot.map(x=>[x,createHash("sha256").update(readFileSync(join(root,x))).digest("hex")]));
 writeFileSync(join(root,"native-package.json"),JSON.stringify({format:1,files},null,2));

}
const cmd=(file,body)=>writeFileSync(join(root,file),body.replace(/\n/g,"\r\n"));
const pre='@echo off\nsetlocal\ncd /d "%~dp0"\nset "NODE=runtime\\node.exe"\nif not exist "%NODE%" set "NODE=node"\nif "%NODE%"=="node" (\n where node >nul 2>&1\n if errorlevel 1 (\n echo Node.js 24 LTS necessario quando o runtime nao esta incluido.\n pause\n exit /b 1\n )\n)\n"%NODE%" -e "process.exit(Math.sign(Math.max(0,24-parseInt(process.versions.node))))"\nif errorlevel 1 (\n echo Runtime Node.js 24 ou superior necessario.\n pause\n exit /b 1\n)\n';
cmd("Plan-B.cmd",pre+'"%NODE%" desktop\\launcher.mjs start\nif errorlevel 1 pause\n');
cmd("Servidor-local.cmd",pre+'"%NODE%" desktop\\launcher.mjs serve\nif errorlevel 1 pause\n');
cmd("Preparar-Voz.cmd",pre+'"%NODE%" desktop\\launcher.mjs setup-voice-folder\nif errorlevel 1 (\n pause\n exit /b 1\n)\necho Coloque whisper-cli.exe, DLLs, ffmpeg.exe e ggml-base.bin na pasta Voz.\necho Consulte LEIA-ME.txt para as fontes oficiais.\nexplorer "Dados\\Voz"\npause\n');
cmd("Preparar-IA.cmd",pre+'"%NODE%" desktop\\launcher.mjs setup-ai\nif errorlevel 1 pause\n');
cmd("Servidor-Supervisionado.cmd",pre+'"%NODE%" desktop\\launcher.mjs supervise\nif errorlevel 1 pause\n');
cmd("Launcher.cmd",pre+'"%NODE%" desktop\\launcher.mjs menu\nif errorlevel 1 pause\n');
cmd("Diagnostico.cmd",pre+'"%NODE%" desktop\\launcher.mjs diagnostic\npause\n');
cmd("AutoControl.cmd",pre+'"%NODE%" desktop\\launcher.mjs autocontrol\nif errorlevel 1 pause\n');
cmd("Preparar-IA-Offline.cmd","@echo off\nsetlocal\ncd /d \"%~dp0\"\nset \"OLLAMA_HOST=127.0.0.1:11434\"\nset \"OLLAMA_NO_CLOUD=1\"\nset \"OLLAMA=ollama.exe\"\nwhere ollama.exe >nul 2>&1\nif errorlevel 1 set \"OLLAMA=%LOCALAPPDATA%\\Programs\\Ollama\\ollama.exe\"\nif not \"%OLLAMA%\"==\"ollama.exe\" if not exist \"%OLLAMA%\" goto install\n\"%OLLAMA%\" list >nul 2>&1\nif errorlevel 1 (\n  echo Iniciando Ollama local...\n  start \"Ollama local Plan-B\" /min \"%OLLAMA%\" serve\n  timeout /t 5 /nobreak >nul\n)\n\"%OLLAMA%\" show qwen2.5:1.5b >nul 2>&1\nif not errorlevel 1 goto ready\necho Este modelo leve usa cerca de 1 GB de download, uma unica vez.\necho Depois de instalado, a conversa pode rodar sem internet.\nchoice /c SN /n /m \"Baixar qwen2.5:1.5b agora? [S/N] \"\nif errorlevel 2 goto done\n\"%OLLAMA%\" pull qwen2.5:1.5b\nif errorlevel 1 goto failed\n:ready\necho Modelo encontrado. Abra Plan-B e clique Detectar IA.\necho O Plan-B pode iniciar Ollama na abertura se a preparacao automatica estiver ativa. Desative o Wi-Fi para testar a conversa.\ngoto done\n:install\necho Ollama para Windows ainda nao foi encontrado.\nchoice /c SN /n /m \"Abrir pagina oficial de instalacao? [S/N] \"\nif errorlevel 2 goto done\nstart \"\" \"https://ollama.com/download/windows\"\necho Instale o Ollama, depois execute este arquivo novamente.\ngoto done\n:failed\necho Nao foi possivel preparar o modelo. Confira Ollama, internet e espaco em disco.\n:done\npause\n");
const m=makeManifest(root);verifyPackage(root);
console.log("Pacote criado:",root,m.id);

