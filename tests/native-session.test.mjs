import {DESKTOP_VERSION} from "../desktop/maintenance.mjs";
import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,cp,mkdir,writeFile,rm,access} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawn} from "node:child_process";
import {makeManifest} from "../desktop/maintenance.mjs";
async function fixture(){
 const root=await mkdtemp(join(tmpdir(),"pb-native-fixture-"));
 await cp(new URL("../desktop",import.meta.url),join(root,"desktop"),{recursive:true});
 await mkdir(join(root,"dist"));await writeFile(join(root,"dist/index.html"),'<!doctype html><html><head></head><body>fictitious</body></html>');
 for(const f of ["chatgpt-workspace.html","chatgpt-workspace.mjs","chatgpt-workspace.css"])await cp(new URL("../public/"+f,import.meta.url),join(root,"dist",f));
 makeManifest(root);return root;
}
function launch(root){
 const child=spawn(process.execPath,[join(root,"desktop","launcher.mjs"),"native-smoke"],{stdio:["pipe","pipe","pipe"]});
 let stdout="",stderr="";
 const done=new Promise((resolve,reject)=>{child.once("error",reject);child.once("exit",code=>resolve(code));});
 child.stderr.on("data",x=>stderr+=x);
 const ready=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error("Native readiness timeout")),15000);
  child.stdout.on("data",x=>{stdout+=x;const match=stdout.match(/PLANB_NATIVE_READY (http:\/\/127\.0\.0\.1:\d+)\r?\n/);if(match){clearTimeout(timer);resolve(match[1]);}});
  done.then(code=>{clearTimeout(timer);reject(Error("Native child exit "+code+": "+stderr));},reject);
 });
 return {child,done,ready};
}
test("Native shell lifecycle: verified package, real loopback, private shutdown and no production data",{timeout:25000},async()=>{
 const root=await fixture();let r;
 try{
  r=launch(root);const url=await r.ready;assert.equal((await (await fetch(url+"/api/ping")).json()).version,DESKTOP_VERSION);
  await assert.rejects(access(join(root,"Dados")));
  r.child.stdin.end("shutdown\n");assert.equal(await r.done,0);
  await assert.rejects(fetch(url+"/api/ping"));
 }finally{r?.child.stdin.end();if(r)await r.done;await rm(root,{recursive:true,force:true});}
});
test("Native shell lifecycle: EOF closes owned server; invalid package is rejected",{timeout:25000},async()=>{
 const root=await fixture();let r;
 try{
  r=launch(root);await r.ready;r.child.stdin.end();assert.equal(await r.done,0);
  await writeFile(join(root,"dist/index.html"),"tampered");
  r=launch(root);await assert.rejects(r.ready,/Native child exit 1/);assert.equal(await r.done,1);
 }finally{r?.child.stdin.end();if(r)await r.done;await rm(root,{recursive:true,force:true});}
});
