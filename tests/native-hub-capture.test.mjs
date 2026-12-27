import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";

test("Native capture contract: trusted owner, exact reviewed selection, no duplicates, pending Hub and persistence",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-native-hub-")),distDir=join(root,"dist"),dataDir=join(root,"data");
 let run,cookie="";
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  const start=()=>startDesktop({distDir,dataDir,port:0,mobilePort:0});
  run=await start();
  async function post(path,body,{status=200,auth=true,origin=run.url}={}){
   const res=await fetch(run.url+path,{method:"POST",headers:{origin,"content-type":"application/json",...(auth&&cookie?{cookie}:{})},body:JSON.stringify(body)});
   assert.equal(res.status,status,await res.clone().text());
   const set=res.headers.get("set-cookie");if(set)cookie=set.split(";")[0];
   return res.json();
  }
  const text='Origem: https://example.com/article\n\nTrecho fictício: "citação" <script>inert</script> 🌱';
  const input={origin:"Navegação Plan-B",format:"json",raw:JSON.stringify([text])};
  const credentials={username:"test-user",password:"a-fictitious-password-127",confirmed:true};
  await post("/api/owner-access/setup",credentials);
  await post("/api/capture-hub/import-preview",input,{status:401,auth:false});
  await post("/api/capture-hub/import-preview",input,{status:403,origin:"https://example.com"});
  const p=await post("/api/capture-hub/import-preview",input);
  assert.equal(p.items.length,1);assert.equal(p.items[0].text,text);
  assert.equal((await post("/api/capture-hub/list",{})).total,0);
  const payload={...input,digest:p.digest,selected:[p.items[0].key],confirmed:true};
  await post("/api/capture-hub/import",{...payload,confirmed:false},{status:400});
  await post("/api/capture-hub/import",{...payload,raw:JSON.stringify([text+" editado"])},{status:400});
  await post("/api/owner-access/lock",{confirmed:true});
  await post("/api/capture-hub/import",payload,{status:401});
  await post("/api/owner-access/unlock",{username:credentials.username,password:credentials.password});
  const saved=await post("/api/capture-hub/import",payload,{status:201});
  const repeat=await post("/api/capture-hub/import",payload);
  assert.equal(saved.imported,1);assert.equal(repeat.duplicates,1);assert.equal(repeat.receipts[0].id,saved.receipts[0].id);
  await run.close();run=await start();cookie="";
  await post("/api/capture-hub/list",{},{status:401});
  await post("/api/owner-access/unlock",{username:credentials.username,password:credentials.password});
  const result=await post("/api/capture-hub/list",{state:"pendente",query:"Navegação Plan-B"});
  assert.equal(result.total,1);assert.equal(result.items[0].text,text);assert.equal(result.items[0].importOrigin,input.origin);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
