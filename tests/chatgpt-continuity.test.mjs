import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,mkdir,copyFile,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {canonicalConversationUrl,startDesktop} from "../desktop/server.mjs";
import {conversationLink} from "../extension/opera/shared.mjs";
const id="11111111-2222-3333-4444-555555555555";
const link="https://chatgpt.com/c/"+id;
const project="https://chatgpt.com/g/g-p-123-plan-b/c/"+id;
test("Alpha 146: valida endereços de conversas privadas, preserva projeto e remove parâmetros sem aceitar redirecionamentos",()=>{
 for(const [raw,expected] of [[link,link],[project+"?model=test#fictitious",project],[" "+project+"/ ",project],["https://chatgpt.com/g/g-test-GPT/c/"+id,"https://chatgpt.com/g/g-test-GPT/c/"+id]]){
  assert.equal(canonicalConversationUrl(raw),expected);assert.equal(conversationLink(raw),expected);
 }
 for(const value of [null,{},42,"https://chatgpt.com","https://chatgpt.com/share/"+id,"http://chatgpt.com/c/"+id,"https://chatgpt.com.evil/c/"+id,"https://evil@chatgpt.com/c/"+id,"https://chatgpt.com@evil/c/"+id,"https://chatgpt.com:443/c/"+id,"https://chatgpt.com/c/"+id+"/extra","https://chatgpt.com/g/../c/"+id,"https://chatgpt.com/%63/"+id,"https://chatgpt.com/c/invalid",link+"\n/extra",link+"?q=one two","https://chatgpt.com\\@evil/c/"+id,"javascript:alert(1)",link+"?".padEnd(2048,"x")]){
  assert.equal(canonicalConversationUrl(value),null,String(value));assert.equal(conversationLink(value),null,String(value));
 }
});
test("Alpha 146: HTTP/SQLite protege e persiste o vínculo, revisão concorrente, redirect exato, bloqueio e remoção",async()=>{
 const folder=await mkdtemp(join(tmpdir(),"pb-chatgpt-link-")),distDir=join(folder,"dist"),dataDir=join(folder,"Dados");
 let run;
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head><body>test</body></html>");for(const f of ["chatgpt-workspace.html","chatgpt-workspace.mjs","chatgpt-workspace.css"])await copyFile(new URL("../public/"+f,import.meta.url),join(distDir,f));
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0});
  const path="/api/chatgpt-continuity";
  let cookie="";
  const req=(route=path,body,headers={})=>fetch(run.url+route,{method:body===undefined?"GET":"POST",headers:{...(body===undefined?{}:{origin:run.url,"content-type":"application/json"}),cookie,...headers},body:body===undefined?undefined:JSON.stringify(body),redirect:"manual"});
  assert.deepEqual(await (await req()).json(),{url:null,revision:null});
  const page=await req("/chatgpt-workspace.html");assert.match(await page.text(),/name="planb-desktop" content="local"/);assert.match(page.headers.get("content-security-policy"),/frame-ancestors 'none'/);assert.equal(page.headers.get("cache-control"),"no-store");
  const credentials={username:"test-owner",password:"fictitious-password-146"};
  const setup=await req("/api/owner-access/setup",{...credentials,confirmed:true});cookie=setup.headers.get("set-cookie").split(";")[0];assert.equal(setup.status,200);
  assert.equal((await req(path,{url:link,revision:null,confirmed:false})).status,400);
  assert.equal((await req(path,{url:"https://chatgpt.com/share/"+id,revision:null,confirmed:true})).status,400);
  assert.equal((await req(path,{url:link,revision:null,confirmed:true,extra:"secret"})).status,400);
  assert.equal((await req(path,{url:link,revision:null,confirmed:true},{origin:"https://evil.test"})).status,403);
  assert.equal((await req(path,undefined,{"sec-fetch-site":"cross-site"})).status,403);
  assert.equal((await req(path,{url:link,revision:null,confirmed:true},{cookie:""})).status,401);
  assert.equal((await req(path,undefined,{cookie:""})).status,401);
  assert.equal((await req(path+"?url="+encodeURIComponent(link))).status,405);
  const saved=await (await req(path,{url:project+"?token=fictitious#private",revision:null,confirmed:true})).json();
  assert.equal(saved.url,project);assert.match(saved.revision,/^[0-9a-f-]{36}$/);
  assert.deepEqual(await (await req()).json(),saved);
  assert.equal((await req(path,{url:link,revision:null,confirmed:true})).status,409);
  const redirect=path+"/open?revision="+saved.revision;
  let opened=await req(redirect);assert.equal(opened.status,303);assert.equal(opened.headers.get("location"),project);assert.equal(opened.headers.get("referrer-policy"),"no-referrer");
  assert.equal((await req(redirect,undefined,{cookie:""})).status,401);
  assert.equal((await req(redirect+"&url=https://evil.test")).status,405);
  assert.equal((await req(path+"/open?revision=old")).status,409);
  assert.deepEqual(await(await req(path,{url:project,revision:saved.revision,confirmed:true})).json(),saved,"idempotent save");
  await run.close();run=null;
  const db=new DatabaseSync(join(dataDir,"plan-b.sqlite"),{readOnly:true});
  const stored=db.prepare("SELECT value FROM meta WHERE key='chatgptContinuityV1'").get().value;assert.equal(stored,JSON.stringify(saved));assert.ok(!stored.includes("token"));db.close();
  run=await startDesktop({distDir,dataDir,port:0,mobilePort:0});
  assert.equal((await req()).status,401,"session expires on restart");
  const unlock=await req("/api/owner-access/unlock",credentials);assert.equal(unlock.status,200);cookie=unlock.headers.get("set-cookie").split(";")[0];
  assert.deepEqual(await (await req()).json(),saved);
  const next=await (await req(path,{url:link,revision:saved.revision,confirmed:true})).json();assert.equal(next.url,link);assert.notEqual(next.revision,saved.revision);
  assert.equal((await req(redirect)).status,409);
  const removed=await (await req(path,{url:null,revision:next.revision,confirmed:true})).json();assert.equal(removed.url,null);assert.notEqual(removed.revision,next.revision);
  assert.equal((await req(path+"/open?revision="+removed.revision)).status,409);
  await req("/api/owner-access/lock",{confirmed:true});
  assert.equal((await req()).status,401);
 }finally{await run?.close();await rm(folder,{recursive:true,force:true,maxRetries:3});}
});
