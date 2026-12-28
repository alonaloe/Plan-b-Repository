import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {request} from "node:http";
import {createServer} from "node:net";
import {startDesktop} from "../desktop/server.mjs";
import {workspaceRoute,workspaceAsset} from "../desktop/mobile-workspace.mjs";
const origin="https://pc.example.ts.net",host=new URL(origin).host;
function call(url,path,{method="GET",data,headers={}}={}){
 return new Promise((resolve,reject)=>{const payload=data===undefined?undefined:JSON.stringify(data);
 const r=request(url+path,{method,headers:{...headers,...(payload===undefined?{}:{"content-type":"application/json","content-length":Buffer.byteLength(payload)})}},res=>{
 const chunks=[];res.on("data",c=>chunks.push(c));res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString(),json(){return JSON.parse(this.text);}}));});r.on("error",reject);r.end(payload);});
}
test("strict mobile workspace route allowlist",()=>{
 for(const p of ["/api/cards","/api/cards/4","/api/cards?space=2","/api/overview","/api/panels/2/rows","/api/financeMovements"])assert.ok(workspaceRoute("GET",new URL(p,origin)),p);
 for(const p of ["/api/export","/api/autocontrol/status","/api/owner-access/status","/api/mobile-bridge/status","/api/ai-setup/status","/api/files/1","/api/cards/4/extra","/api/cards?token=a","/api/cards/0","/api/cards//1"])assert.equal(workspaceRoute("GET",new URL(p,origin)),false,p);
 assert.equal(workspaceRoute("POST",new URL("/api/desktop-mode",origin)),false);
 assert.ok(workspaceAsset("/assets/index-Abc.js"));assert.equal(workspaceAsset("/assets/../server.mjs"),false);
});
test("same SQLite data on phone and desktop, explicit permission, verified host, revocation and privileged API isolation",async()=>{
 const root=await mkdtemp(join(tmpdir(),"planb-workspace-"));let run;
 const socket=createServer();await new Promise(r=>socket.listen(0,"127.0.0.1",r));const mobilePort=socket.address().port;await new Promise(r=>socket.close(r));
 try{
  const dist=join(root,"dist");await mkdir(join(dist,"assets"),{recursive:true});
  await writeFile(join(dist,"index.html"),'<html><head></head><body><div id="root"></div><script src="/assets/index-test.js"></script></body></html>');
  await writeFile(join(dist,"assets","index-test.js"),"console.log('same-react-app')");
  run=await startDesktop({distDir:dist,dataDir:join(root,"data"),port:0,mobilePort,privateProbe:async()=>({state:"ready",origin}),bridgeVerifyIntervalMs:60000});
  const pc=async(path,method="GET",data)=>call(run.url,path,{method,data,headers:{origin:run.url}});
  const bridge=async(action,data)=>pc("/api/mobile-bridge/"+action,"POST",{confirmed:true,...data});
  assert.equal((await pc("/api/desktop-mode","POST",{confirmed:true,mode:"online"})).status,200);
  const start=await bridge("start-verified",{});assert.equal(start.status,200,start.text);const url=start.json().localUrl;
  const phone=async(path,method="GET",data,headers={})=>call(url,path,{method,data,headers:{host,origin,...headers}});
  const ticket=(await bridge("pair",{})).json();
  const ordinary=(await phone("/pair","POST",{code:ticket.code,name:"Capture only"})).json();
  assert.equal((await phone("/workspace","GET",undefined,{authorization:"Bearer "+ordinary.token})).status,403);
  const grant=(await bridge("pair",{workspaceAllowed:true})).json();assert.equal(grant.workspaceAllowed,true);
  const pair=await phone("/pair","POST",{code:grant.code,name:"Workspace"});assert.equal(pair.status,201,pair.text);
  assert.equal(pair.json().workspaceAllowed,true);
  const auth=await phone("/workspace","GET",undefined,{authorization:"Bearer "+pair.json().token});
  assert.equal(auth.status,200,auth.text);assert.match(auth.text,/planb-workspace/);assert.match(auth.text,/index-test.js/);
  const cookie=auth.headers["set-cookie"][0].split(";")[0];assert.match(auth.headers["set-cookie"][0],/Secure; HttpOnly; SameSite=Strict/);
  const use=(p,m="GET",d,h={})=>phone(p,m,d,{cookie,...h});
  assert.equal((await use("/assets/index-test.js")).status,200);
  assert.equal((await use("/api/status")).status,200);
  const thread="https://chatgpt.com/c/01234567-89ab-4def-8123-456789abcdef";
  assert.equal((await pc("/api/chatgpt-continuity","POST",{confirmed:true,revision:null,url:thread})).status,200);
  assert.equal((await phone("/workspace-thread","GET",undefined,{authorization:"Bearer "+pair.json().token})).json().url,thread);
  assert.equal((await phone("/workspace-thread","GET",undefined,{authorization:"Bearer "+ordinary.token})).status,403);
  const spaces=(await use("/api/spaces")).json();assert.ok(spaces.length);
  const card=await use("/api/cards","POST",{spaceId:spaces[0].id,title:"Teste compartilhado",type:"nota",body:"Android → PC"});assert.equal(card.status,201,card.text);
  const id=card.json().id;assert.equal((await pc("/api/cards/"+id)).json().body,"Android → PC");
  assert.equal((await pc("/api/cards/"+id,"PATCH",{body:"PC → Android"})).status,200);
  assert.equal((await use("/api/cards/"+id)).json().body,"PC → Android");
  assert.equal((await use("/api/cards/"+id,"PATCH",{body:"Não alterar"},{origin:"https://evil.invalid"})).status,403);
  for(const p of ["/api/export","/api/owner-access/status","/api/autocontrol/status","/api/mobile-bridge/status","/api/files/1"])assert.equal((await use(p)).status,403,p);
  assert.equal((await call(url,"/api/cards",{headers:{cookie}})).status,404);
  assert.equal((await bridge("revoke",{id:pair.json().deviceId})).status,200);
  assert.equal((await use("/api/cards")).status,404);
  assert.equal((await use("/workspace")).status,401);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
