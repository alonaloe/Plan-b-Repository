import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile,mkdtemp,mkdir,writeFile,cp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {cleanedUrl,draftFromSelection,reviewedText,selectionFromPage,fillReview,REVIEW_URL} from "../extension/opera/shared.mjs";
import {startDesktop} from "../desktop/server.mjs";

test("Opera extension: minimum permissions, sanitized URL, bounded selection and review text",async()=>{
 const m=JSON.parse(await readFile(new URL("../extension/opera/manifest.json",import.meta.url),"utf8"));
 assert.equal(m.manifest_version,3);
 assert.deepEqual(m.permissions,["activeTab","scripting"]);
 assert.deepEqual(m.host_permissions,["http://127.0.0.1/*"]);
 for(const k of ["content_scripts","externally_connectable","web_accessible_resources","optional_permissions"])assert.equal(m[k],undefined);
 assert.equal(REVIEW_URL,"http://127.0.0.1:4187/extension-capture.html");
 assert.equal(cleanedUrl("https://example.com/path?token=x#section"),"https://example.com/path");
 for(const url of ["file:///C:/a","chrome://settings","opera://settings","https://user:pw@example.com","http://127.0.0.1:4187/","http://localhost/"])assert.equal(cleanedUrl(url),null);
 const url="https://example.com/a?private=1#hash";
 assert.equal(draftFromSelection({url,text:"  trecho  "},url),"Origem: https://example.com/a\n\ntrecho");
 assert.equal(draftFromSelection({url,text:""},url),"Origem: https://example.com/a");
 assert.equal(draftFromSelection({url,text:"x"},url+"changed"),null);
 assert.equal(draftFromSelection({url,text:"x".repeat(5001)},url),null);
 assert.equal(reviewedText(" ".repeat(10)),null);assert.equal(reviewedText("x".repeat(8001)),null);assert.equal(reviewedText("\ud800"),null);
});
test("Opera selection helper and local handoff never overwrite an existing draft or capture editable fields",()=>{
 const original={};for(const k of ["window","document","location","HTMLTextAreaElement"])original[k]=Object.getOwnPropertyDescriptor(globalThis,k);
 try{
  const node={nodeType:1,closest:()=>null,isContentEditable:false};
  const selection={anchorNode:node,focusNode:node,toString:()=>"fictício"};
  globalThis.window={getSelection:()=>selection};window.top=window;
  globalThis.location={href:"https://example.com/a"};
  globalThis.document={activeElement:node};
  assert.deepEqual(selectionFromPage(),{url:location.href,text:"fictício"});
  document.activeElement={...node,closest:()=>({})};assert.deepEqual(selectionFromPage(),{blocked:true});
  document.activeElement=node;selection.toString=()=>"x".repeat(5001);assert.deepEqual(selectionFromPage(),{tooLong:true});
  class Field {value="";disabled=false;events=0;dispatchEvent(){this.events++;}}
  const field=new Field();globalThis.HTMLTextAreaElement=Field;
  document.querySelector=s=>s==="#capture"?field:s.includes("planb-desktop")?{content:"local"}:{content:"v1"};
  location.href=REVIEW_URL;
  assert.equal(fillReview("<script>text</script>"),true);assert.equal(field.value,"<script>text</script>");assert.equal(field.events,1);
  assert.equal(fillReview("overwrite"),false);field.value="";location.href=REVIEW_URL+"#wrong";assert.equal(fillReview("test"),false);
  location.href=REVIEW_URL;document.querySelector=()=>null;assert.equal(fillReview("test"),false);
 }finally{for(const [k,v] of Object.entries(original)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}
});
test("Local extension review is served with strict CSP and local marker; Hub import requires owner session",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-opera-test-")),distDir=join(root,"dist");
 let run;
 try{
  await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  for(const n of ["extension-capture.html","extension-capture.css","extension-capture.mjs"])await cp(new URL("../public/"+n,import.meta.url),join(distDir,n));
  run=await startDesktop({distDir,dataDir:join(root,"data"),port:0,mobilePort:0});
  const page=await fetch(run.url+"/extension-capture.html");
  assert.equal(page.status,200);assert.match(page.headers.get("content-security-policy"),/script-src 'self'; frame-ancestors 'none'/);
  assert.match(await page.text(),/name="planb-desktop" content="local"/);
  assert.match((await fetch(run.url+"/extension-capture.mjs")).headers.get("content-type"),/javascript/);
  const body={origin:"Extensão Opera · Plan-B",format:"json",raw:JSON.stringify(["Origem: https://example.com/a\n\nTexto revisado"])};
  const post=(p,b,origin=run.url,cookie="")=>fetch(run.url+p,{method:"POST",headers:{origin,"content-type":"application/json",cookie},body:JSON.stringify(b)});
  assert.equal((await post("/api/capture-hub/import-preview",body,"https://example.com")).status,403);
  const setup=await post("/api/owner-access/setup",{username:"example",password:"fictitious-password-128",confirmed:true});
  assert.equal(setup.status,200);const cookie=setup.headers.get("set-cookie").split(";")[0];
  assert.equal((await post("/api/capture-hub/import-preview",body)).status,401);
  const preview=await (await post("/api/capture-hub/import-preview",body,run.url,cookie)).json();
  const payload={...body,digest:preview.digest,selected:[preview.items[0].key],confirmed:true};
  const result=await (await post("/api/capture-hub/import",payload,run.url,cookie)).json();
  const retry=await (await post("/api/capture-hub/import",payload,run.url,cookie)).json();
  assert.equal(result.imported,1);assert.equal(retry.duplicates,1);assert.equal(result.receipts[0].id,retry.receipts[0].id);
  const hub=await (await post("/api/capture-hub/list",{state:"pendente"},run.url,cookie)).json();
  assert.equal(hub.items.length,1);assert.equal(hub.items[0].importOrigin,body.origin);
 }finally{await run?.close();await rm(root,{recursive:true,force:true});}
});
