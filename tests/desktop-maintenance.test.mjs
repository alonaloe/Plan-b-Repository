import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync,existsSync,cpSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {startDesktop} from "../desktop/server.mjs";
import {createBackup,restoreBackup,makeManifest,verifyPackage,activeVersion,installUpdate,rollbackVersion} from "../desktop/maintenance.mjs";
const prepare=(root,label)=>{
 mkdirSync(join(root,"dist"),{recursive:true});mkdirSync(join(root,"desktop"),{recursive:true});
 writeFileSync(join(root,"dist","index.html"),"<html><head></head><body>"+label+"</body></html>");
 for(const f of ["chatgpt-workspace.html","chatgpt-workspace.mjs","chatgpt-workspace.css"])cpSync(new URL("../public/"+f,import.meta.url),join(root,"dist",f));
 for(const f of ["server.mjs","lock.mjs","diagnostic.mjs","maintenance.mjs","document-text.mjs","mobile-capabilities.mjs","mobile-links.mjs","model-preparation.mjs","ollama-installer.mjs","component-preparation.mjs","engine-check.mjs","whisper-preparation.mjs","ffmpeg-preparation.mjs","mobile-workspace.mjs"])cpSync(new URL("../desktop/"+f,import.meta.url),join(root,"desktop",f));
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

test("backup integral autenticado restaura anexo e memória em instalação nova; recusa adulteração e sobrescrita",async()=>{
 const {createEncryptedBackup,verifyEncryptedBackup,restoreEncryptedBackup}=await import("../desktop/maintenance.mjs");
 const root=mkdtempSync(join(tmpdir(),"pb-sealed-")),fresh=join(root,"fresh"),distDir=join(root,"dist"),pass="senha fictícia longa 2026";
 let app;try{
  prepare(root,"sealed");
  app=await startDesktop({dataDir:join(root,"Dados"),distDir,port:0});
  const req=async(path,b)=>{const r=await fetch(app.url+path,{method:b?"POST":"GET",headers:{origin:app.url,"content-type":"application/json"},body:b?JSON.stringify(b):undefined});assert.ok(r.ok,await r.clone().text());return r.json();};
  const card=await req("/api/cards",{title:"Memória fictícia protegida",type:"nota",body:"sentinela texto secreto 98765"});
  const archive=await req("/api/conversationArchives",{title:"Conversa fictícia",source:"local",text:"histórico protegido"});
  const content="sentinela anexo secreto 1234".repeat(90000);
  const result=await fetch(app.url+"/api/files?card="+card.id,{method:"POST",headers:{origin:app.url,"content-type":"text/plain","x-file-name":"a.txt"},body:content});assert.equal(result.status,201);const attachment=await result.json();
  assert.throws(()=>createEncryptedBackup(root,pass),/banco está em uso/);
  await app.close();app=null;
  assert.throws(()=>createEncryptedBackup(root,"curta"),/12 caracteres/);
  const sealed=createEncryptedBackup(root,pass), bytes=readFileSync(sealed.file);
  assert.equal(sealed.inventory.attachments,1);assert.equal(sealed.inventory.conversations,1);
  assert.equal(bytes.subarray(0,8).toString(),"PBDBENC1");
  assert.equal(bytes.includes(Buffer.from("sentinela")),false);assert.equal(bytes.includes(Buffer.from("SQLite format")),false);
  assert.equal(verifyEncryptedBackup(sealed.file,pass).valid,true);
  const second=createEncryptedBackup(root,pass);assert.notDeepEqual(readFileSync(second.file),bytes);
  assert.throws(()=>verifyEncryptedBackup(sealed.file,"uma senha errada longa"),/Senha incorreta/);
  const corrupt=join(root,"tampered.pbbackup");let damaged=Buffer.from(bytes);damaged[50]^=1;writeFileSync(corrupt,damaged);
  assert.throws(()=>restoreEncryptedBackup(fresh,corrupt,pass),/alterado/);assert.equal(existsSync(join(fresh,"Dados","plan-b.sqlite")),false);
  writeFileSync(corrupt,bytes.subarray(0,-1));assert.throws(()=>verifyEncryptedBackup(corrupt,pass),/Tamanho/);
  assert.equal(restoreEncryptedBackup(fresh,sealed.file,pass).restored.attachments,1);
  assert.throws(()=>restoreEncryptedBackup(fresh,sealed.file,pass),/instalação nova/);
  app=await startDesktop({dataDir:join(fresh,"Dados"),distDir,port:0});
  assert.equal((await req("/api/cards/"+card.id)).title,"Memória fictícia protegida");
  assert.equal((await req("/api/conversationArchives/"+archive.id)).text,"histórico protegido");
  assert.equal(await (await fetch(app.url+"/api/files/"+attachment.id)).text(),content);
 }finally{await app?.close();rmSync(root,{recursive:true,force:true});}
});

test("manifesto Alpha 99 inclui motor documental e rejeita alteração no módulo",()=>{
 const root=mkdtempSync(join(tmpdir(),"pb-engine-manifest-"));
 try{const m=prepare(root,"engine");assert.ok(m.files["desktop/document-text.mjs"]);assert.equal(verifyPackage(root).id,m.id);
 writeFileSync(join(root,"desktop","document-text.mjs"),"alterado");assert.throws(()=>verifyPackage(root),/Arquivo alterado/);}
 finally{rmSync(root,{recursive:true,force:true});}
});

test("Alpha 137: manifesto cobre os módulos importados pelo servidor, atualização os copia e rejeita omissão/adulteração",()=>{
 const root=mkdtempSync(join(tmpdir(),"pb-model-manifest-")),old=join(root,"old"),next=join(root,"next"),paths=["desktop/model-preparation.mjs","desktop/mobile-capabilities.mjs","desktop/mobile-links.mjs","desktop/ollama-installer.mjs","desktop/component-preparation.mjs","desktop/engine-check.mjs","desktop/whisper-preparation.mjs","desktop/ffmpeg-preparation.mjs","desktop/mobile-workspace.mjs"];
 try{
  prepare(old,"old");const m=prepare(next,"next");
  for(const path of paths)assert.ok(m.files[path],path);
  assert.equal(verifyPackage(next).id,m.id);
  assert.equal(installUpdate(old,next).id,m.id);
  const installed=activeVersion(old).dir;
  for(const path of paths)assert.deepEqual(readFileSync(join(installed,path)),readFileSync(join(next,path)));
  for(const path of paths){
   const reduced={...m,files:{...m.files}};delete reduced.files[path];reduced.id=createHash("sha256").update(JSON.stringify(reduced.files)).digest("hex");
   writeFileSync(join(next,"package-manifest.json"),JSON.stringify(reduced));assert.throws(()=>verifyPackage(next),/Manifesto inválido/);
   writeFileSync(join(next,"package-manifest.json"),JSON.stringify(m));
   const original=readFileSync(join(next,path));writeFileSync(join(next,path),"alterado");assert.throws(()=>verifyPackage(next),/Arquivo alterado/);writeFileSync(join(next,path),original);
  }
  for(const f of ["dist/chatgpt-workspace.html","dist/chatgpt-workspace.mjs","dist/chatgpt-workspace.css"]){
   assert.ok(m.files[f],f);
   const reduced={...m,files:{...m.files}};delete reduced.files[f];reduced.id=createHash("sha256").update(JSON.stringify(reduced.files)).digest("hex");
   writeFileSync(join(next,"package-manifest.json"),JSON.stringify(reduced));assert.throws(()=>verifyPackage(next),/Manifesto inválido/);
   writeFileSync(join(next,"package-manifest.json"),JSON.stringify(m));
  }
  const alpha144={...m,version:"2.1-desktop-alpha.144",files:{...m.files}};delete alpha144.files["desktop/ffmpeg-preparation.mjs"];alpha144.id=createHash("sha256").update(JSON.stringify(alpha144.files)).digest("hex");
  writeFileSync(join(next,"package-manifest.json"),JSON.stringify(alpha144));assert.equal(verifyPackage(next).id,alpha144.id);
  const alpha143={...m,version:"2.1-desktop-alpha.143",files:{...m.files}};delete alpha143.files["desktop/whisper-preparation.mjs"];delete alpha143.files["desktop/ffmpeg-preparation.mjs"];alpha143.id=createHash("sha256").update(JSON.stringify(alpha143.files)).digest("hex");
  writeFileSync(join(next,"package-manifest.json"),JSON.stringify(alpha143));assert.equal(verifyPackage(next).id,alpha143.id);
  // Alpha 140 protects the data catalog but did not require the engine checker.
  const alpha140={...m,version:"2.1-desktop-alpha.140",files:{...m.files}};delete alpha140.files["desktop/engine-check.mjs"];delete alpha140.files["desktop/whisper-preparation.mjs"];delete alpha140.files["desktop/ffmpeg-preparation.mjs"];alpha140.id=createHash("sha256").update(JSON.stringify(alpha140.files)).digest("hex");
  writeFileSync(join(next,"package-manifest.json"),JSON.stringify(alpha140));assert.equal(verifyPackage(next).id,alpha140.id);
  // Legacy manifests previously omitted the additional files; allow verifying
  // that original manifest without claiming it protects these modules.
  const legacy={...m,version:"2.1-desktop-alpha.136",files:{...m.files}};for(const path of paths)delete legacy.files[path];legacy.id=createHash("sha256").update(JSON.stringify(legacy.files)).digest("hex");
  writeFileSync(join(next,"package-manifest.json"),JSON.stringify(legacy));assert.equal(verifyPackage(next).id,legacy.id);
 }finally{rmSync(root,{recursive:true,force:true});}
});
