import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync,existsSync,cpSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {startDesktop} from "../desktop/server.mjs";
import {createBackup,restoreBackup,makeManifest,verifyPackage,activeVersion,installUpdate,rollbackVersion} from "../desktop/maintenance.mjs";
const prepare=(root,label)=>{
 mkdirSync(join(root,"dist"),{recursive:true});mkdirSync(join(root,"desktop"),{recursive:true});
 writeFileSync(join(root,"dist","index.html"),"<html><head></head><body>"+label+"</body></html>");
 for(const f of ["server.mjs","lock.mjs","diagnostic.mjs","maintenance.mjs"])cpSync(new URL("../desktop/"+f,import.meta.url),join(root,"desktop",f));
 return makeManifest(root);
};
test("backup SQLite verificável inclui anexos, bloqueia servidor ativo e restaura com cópia de segurança",async()=>{
 const root=mkdtempSync(join(tmpdir(),"pb-maintenance-")),dataDir=join(root,"Dados"),distDir=join(root,"dist");
 prepare(root,"base");let app;
 try{
 app=await startDesktop({dataDir,distDir,port:0});
 await assert.rejects(startDesktop({dataDir,distDir,port:0}),/banco está em uso/);
 assert.throws(()=>createBackup(root),/banco está em uso/);
 const request=async(path,method="GET",body)=>{
  const r=await fetch(app.url+path,{method,headers:{origin:app.url,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  assert.ok(r.ok,await r.clone().text());return r.json();
 };
 const spaces=await request("/api/spaces");
 const card=await request("/api/cards","POST",{spaceId:spaces[0].id,title:"Original"});
 const attached=await fetch(app.url+"/api/files?card="+card.id,{method:"POST",headers:{origin:app.url,"content-type":"text/plain","x-file-name":"a.txt"},body:"anexo backup"});assert.equal(attached.status,201);const f=await attached.json();
 await app.close();app=null;
 const backup=createBackup(root);assert.equal(backup.attachments,1);
 app=await startDesktop({dataDir,distDir,port:0});
 await request("/api/cards/"+card.id,"PATCH",{title:"Alterado"});
 assert.throws(()=>restoreBackup(root,backup.folder),/banco está em uso/);
 await app.close();app=null;
 const restored=restoreBackup(root,backup.folder);assert.ok(existsSync(restored.safety));
 app=await startDesktop({dataDir,distDir,port:0});
 assert.equal((await request("/api/cards/"+card.id)).title,"Original");
 assert.equal(await (await fetch(app.url+"/api/files/"+f.id)).text(),"anexo backup");
 await app.close();app=null;
 const broken=join(root,"broken");cpSync(backup.folder,broken,{recursive:true});writeFileSync(join(broken,"plan-b.sqlite"),"invalid");
 assert.throws(()=>restoreBackup(root,broken),/Backup inválido/);
 const fresh=join(root,"new-install");mkdirSync(fresh);restoreBackup(fresh,backup.folder);
 assert.ok(existsSync(join(fresh,"Dados","plan-b.sqlite")));
 }finally{if(app)await app.close();rmSync(root,{recursive:true,force:true});}
});
test("pacote verificado e atualização/rollback preservam dados, recusam arquivo adulterado",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"pb-update-")),root=join(dir,"install"),source=join(dir,"new"),bad=join(dir,"bad");
 const a=prepare(root,"a"),b=prepare(source,"b");prepare(bad,"c");
 let app;
 try{
 app=await startDesktop({dataDir:join(root,"Dados"),distDir:join(root,"dist"),port:0});await app.close();app=null;
 writeFileSync(join(root,"Dados","keep.txt"),"preservar");
 assert.equal(activeVersion(root).manifest.id,a.id);
 writeFileSync(join(bad,"dist","index.html"),"alterado");assert.throws(()=>installUpdate(root,bad),/Arquivo alterado/);
 assert.equal(activeVersion(root).manifest.id,a.id);
 app=await startDesktop({dataDir:join(root,"Dados"),distDir:join(root,"dist"),port:0});
 assert.throws(()=>installUpdate(root,source),/banco está em uso/);await app.close();app=null;
 const updated=installUpdate(root,source);assert.equal(updated.id,b.id);assert.ok(existsSync(updated.backup));
 assert.equal(activeVersion(root).manifest.id,b.id);
 assert.equal(readFileSync(join(root,"Dados","keep.txt"),"utf8"),"preservar");
 assert.equal(installUpdate(root,source).unchanged,true);
 // Recovery should still be possible if active payload is damaged.
 writeFileSync(join(activeVersion(root).dir,"dist","index.html"),"corrompido");
 assert.throws(()=>activeVersion(root),/Arquivo alterado/);
 assert.equal(rollbackVersion(root).id,a.id);
 assert.equal(activeVersion(root).manifest.id,a.id);
 assert.equal(readFileSync(join(root,"Dados","keep.txt"),"utf8"),"preservar");
 assert.equal(verifyPackage(root).id,a.id);
 }finally{if(app)await app.close();rmSync(dir,{recursive:true,force:true});}
});
