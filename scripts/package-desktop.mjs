import {cpSync, mkdirSync, writeFileSync, rmSync, existsSync} from "node:fs";
import {resolve, join, dirname} from "node:path";
import {makeManifest,verifyPackage} from "../desktop/maintenance.mjs";
const root=resolve("desktop-release/Plan-B");
rmSync(root,{recursive:true,force:true});
mkdirSync(join(root,"desktop"),{recursive:true});
cpSync("dist",join(root,"dist"),{recursive:true});
for(const f of ["server.mjs","diagnostic.mjs","lock.mjs","maintenance.mjs","launcher.mjs","supervisor.mjs","autocontrol.mjs","autocontrol-cli.mjs","google-calendar.mjs","mamon-bridge.mjs","autopilot.mjs","host-health.mjs","quick-capture.mjs","mobile-gateway.mjs","local-voice.mjs","voice-jobs.mjs","capture-organizer.mjs","personal-recall.mjs","memory-links.mjs","document-text.mjs"]) cpSync("desktop/"+f,join(root,"desktop",f));
cpSync("desktop/LEIA-ME.txt",join(root,"LEIA-ME.txt"));
// Windows CI uses the official setup-node distribution. Distribute the
// unmodified executable with its license; Linux builds retain Node fallback.
if(process.platform==="win32"){
 const runtime=join(root,"runtime");mkdirSync(runtime);
 const license=join(dirname(process.execPath),"LICENSE");
 if(!existsSync(license))throw Error("Licença Node.js não encontrada na distribuição usada; pacote não pode ser distribuído");
 cpSync(process.execPath,join(runtime,"node.exe"));
 cpSync(license,join(runtime,"LICENSE.txt"));
}
const cmd=(file,body)=>writeFileSync(join(root,file),body.replace(/\n/g,"\r\n"));
const pre='@echo off\nsetlocal\ncd /d "%~dp0"\nset "NODE=runtime\\node.exe"\nif not exist "%NODE%" set "NODE=node"\nif "%NODE%"=="node" (\n where node >nul 2>&1\n if errorlevel 1 (\n echo Node.js 24 LTS necessario quando o runtime nao esta incluido.\n pause\n exit /b 1\n )\n)\n"%NODE%" -e "process.exit(Math.sign(Math.max(0,24-parseInt(process.versions.node))))"\nif errorlevel 1 (\n echo Runtime Node.js 24 ou superior necessario.\n pause\n exit /b 1\n)\n';
cmd("Plan-B.cmd",pre+'"%NODE%" desktop\\launcher.mjs start\nif errorlevel 1 pause\n');
cmd("Servidor-local.cmd",pre+'"%NODE%" desktop\\launcher.mjs serve\nif errorlevel 1 pause\n');
cmd("Preparar-Voz.cmd",'@echo off\ncd /d "%~dp0"\nif not exist "Dados\\Voz" mkdir "Dados\\Voz"\necho Coloque whisper-cli.exe, DLLs, ffmpeg.exe e ggml-base.bin na pasta Voz.\necho Consulte LEIA-ME.txt para as fontes oficiais.\nexplorer "Dados\\Voz"\npause\n');
cmd("Preparar-IA.cmd",pre+'"%NODE%" desktop\\launcher.mjs setup-ai\nif errorlevel 1 pause\n');
cmd("Servidor-Supervisionado.cmd",pre+'"%NODE%" desktop\\launcher.mjs supervise\nif errorlevel 1 pause\n');
cmd("Launcher.cmd",pre+'"%NODE%" desktop\\launcher.mjs menu\nif errorlevel 1 pause\n');
cmd("Diagnostico.cmd",pre+'"%NODE%" desktop\\launcher.mjs diagnostic\npause\n');
cmd("AutoControl.cmd",pre+'"%NODE%" desktop\\launcher.mjs autocontrol\nif errorlevel 1 pause\n');
const m=makeManifest(root);verifyPackage(root);
console.log("Pacote criado:",root,m.id);

