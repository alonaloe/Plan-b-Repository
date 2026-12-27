// Private stdio lifecycle for the native window. No public shutdown endpoint.
import {createInterface} from "node:readline";
import {pathToFileURL} from "node:url";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {activeVersion} from "./maintenance.mjs";
export async function nativeSession(root,{smoke=false,input=process.stdin,output=process.stdout}={}){
 const v=activeVersion(root);
 const dataDir=smoke?await mkdtemp(join(tmpdir(),"planb-native-smoke-")):join(root,"Dados");
 let run,ending=false,settle;
 const startup=new AbortController();
 const stopped=new Promise(resolve=>settle=resolve);
 const rl=createInterface({input,terminal:false});
 const stop=()=>{if(!ending){ending=true;startup.abort();settle();}};
 const onLine=line=>{if(line==="shutdown")stop();};
 rl.on("line",onLine);rl.once("close",stop);
 process.once("SIGINT",stop);process.once("SIGTERM",stop);
 try{
  const {startDesktop}=await import(pathToFileURL(join(v.dir,"desktop","server.mjs")).href);
  run=await startDesktop({distDir:join(v.dir,"dist"),dataDir,port:smoke?0:4187,mobilePort:smoke?0:4190,autoStartDefault:!smoke&&process.platform==="win32",startupSignal:startup.signal});
  if(!ending)output.write("PLANB_NATIVE_READY "+run.url+"\n");
  await stopped;
 }finally{
  rl.close();process.off("SIGINT",stop);process.off("SIGTERM",stop);
  try{await run?.close();}finally{if(smoke)await rm(dataDir,{recursive:true,force:true});}
 }
}
