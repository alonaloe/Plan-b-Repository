import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "./server.mjs";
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
}catch(e){console.error("FALHA:",e);process.exitCode=1;}
finally{if(run)await run.close();rmSync(temp,{recursive:true,force:true});}
