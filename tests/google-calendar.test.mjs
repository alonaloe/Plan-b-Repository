import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createGoogleCalendar,SCOPE,normalizeEvent} from "../desktop/google-calendar.mjs";
import {startDesktop} from "../desktop/server.mjs";
const credentials={installed:{client_id:"fake-test.apps.googleusercontent.com",client_secret:"fake-secret-TEST",token_uri:"https://bad.invalid"}};
const event={id:"fixture-1",iCalUID:"fixture@calendar.test",organizer:{email:"fake@example.test"},summary:"Compromisso fictício",start:{dateTime:"2027-01-02T09:00:00-05:00"},end:{dateTime:"2027-01-02T10:00:00-05:00"},location:"Local fictício",description:"Conteúdo não solicitado"};
const origin="http://127.0.0.1:4187";
const query=(state,code="fake-code")=>new URLSearchParams({state,code});
const json=(data,status=200)=>Response.json(data,{status});

test("OAuth desktop: PKCE, state único, escopo mínimo, expiração e revogação",async()=>{
 let now=Date.parse("2027-01-01T00:00:00Z"),auth,requests=[];
 const g=createGoogleCalendar({clock:()=>now,fetchImpl:async(url,opts)=>{
  requests.push([String(url),opts]);assert.equal(opts.redirect,"error");
  if(String(url).endsWith("/token")){assert.equal(opts.body.get("code"),"fake-code");assert.equal(opts.body.get("redirect_uri"),origin+"/oauth/google/callback");assert.equal(opts.body.get("client_secret"),"fake-secret-TEST");assert.equal(createHash("sha256").update(opts.body.get("code_verifier")).digest("base64url"),auth.searchParams.get("code_challenge"));return json({access_token:"fake-access-token",token_type:"Bearer",expires_in:3600,scope:SCOPE});}
  if(String(url).includes("/events?")){assert.equal(opts.headers.Authorization,"Bearer fake-access-token");assert.equal(new URL(url).searchParams.get("timeMin"),new Date(now).toISOString());return json({items:[event,{...event,id:"cancelled",status:"cancelled"}],nextPageToken:"next"});}
  assert.equal(String(url),"https://oauth2.googleapis.com/revoke");assert.equal(opts.body.get("token"),"fake-access-token");return new Response("",{status:200});
 }});
 assert.throws(()=>g.begin({web:credentials.installed},origin),/Aplicativo/);
 auth=new URL(g.begin(credentials,origin).url);assert.equal(auth.hostname,"accounts.google.com");assert.equal(auth.searchParams.get("scope"),SCOPE);assert.equal(auth.searchParams.get("code_challenge_method"),"S256");assert.equal(auth.searchParams.has("client_secret"),false);
 const state=auth.searchParams.get("state");await assert.rejects(g.callback(query("wrong")),/inválida/);assert.equal(requests.length,0);
 await g.callback(query(state));assert.equal(g.status().connected,true);assert.equal(JSON.stringify(g.status()).includes("fake-access-token"),false);await assert.rejects(g.callback(query(state)),/inválida/);
 const data=await g.list();assert.equal(data.events.length,1);assert.equal(data.hasMore,true);assert.equal(data.events[0].title,event.summary);assert.equal("description" in data.events[0],false);assert.equal("organizer" in data.events[0],false);
 assert.equal(g.selected(data.events[0].key).title,event.summary);assert.deepEqual(await g.disconnect(),{revoked:true});assert.equal(g.status().connected,false);await assert.rejects(g.list(),/Conecte/);
 auth=new URL(g.begin(credentials,origin).url);now+=300001;await assert.rejects(g.callback(query(auth.searchParams.get("state"))),/expirada/);
 auth=new URL(g.begin(credentials,origin).url);await g.callback(query(auth.searchParams.get("state")));now+=3600001;assert.equal(g.status().connected,false);
 const bad=createGoogleCalendar({fetchImpl:async()=>json({access_token:"x",expires_in:3600,token_type:"Bearer",scope:SCOPE+" https://www.googleapis.com/auth/calendar"})});
 const badAuth=new URL(bad.begin(credentials,origin).url);await assert.rejects(bad.callback(query(badAuth.searchParams.get("state"))),/exclusiva/);assert.equal(bad.status().connected,false);
});
test("Google Agenda: HTTP local, callback externo isolado, cópia idempotente e offline",async()=>{
 const root=await mkdtemp(join(tmpdir(),"pb-google-"));let run;
 const calls=[];
 const google=createGoogleCalendar({fetchImpl:async(url,opts)=>{calls.push(String(url));if(String(url).endsWith("/token"))return json({access_token:"not-stored-token",token_type:"Bearer",expires_in:3600,scope:SCOPE});if(String(url).endsWith("/revoke"))return new Response("");return json({items:[event,{...event,id:"day-2",start:{date:"2027-01-04"},end:{date:"2027-01-05"}}]});}});
 try{
  const distDir=join(root,"dist"),dataDir=join(root,"data");await mkdir(distDir);await writeFile(join(distDir,"index.html"),"<html><head></head></html>");
  run=await startDesktop({distDir,dataDir,port:0,google});
  const call=async(path,method="GET",body,status=200,site="same-origin")=>{const r=await fetch(run.url+path,{method,headers:{origin:run.url,"sec-fetch-site":site,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,status,await r.clone().text());return r.json();};
  await call("/api/desktop-mode","POST",{mode:"online",confirmed:true});
  const base="/api/google-calendar/";await call(base+"connect","POST",{confirmed:true,credentials},403,"cross-site");await call(base+"events","POST",{confirmed:true},401);await call(base+"connect","POST",{credentials},400);
  const started=await call(base+"connect","POST",{confirmed:true,credentials});const u=new URL(started.url),state=u.searchParams.get("state");
  const callback=async(s)=>fetch(run.url+"/oauth/google/callback?"+query(s),{headers:{"sec-fetch-site":"cross-site"}});
  assert.equal((await callback("wrong")).status,400);assert.equal(calls.length,0);assert.equal((await callback(state)).status,200);assert.equal((await callback(state)).status,400);assert.equal((await call(base+"status")).connected,true);
  await call(base+"events","GET",undefined,405);const {events}=await call(base+"events","POST",{confirmed:true});
  const spaceId=(await call("/api/spaces"))[0].id;
  await call(base+"import","POST",{confirmed:true,key:"unknown",spaceId},404);
  const selected={confirmed:true,key:events[0].key,spaceId};const first=await call(base+"import","POST",selected,201),second=await call(base+"import","POST",selected);
  assert.equal(first.card.id,second.card.id);assert.equal(second.duplicate,true);assert.equal(first.card.type,"evento");assert.equal(first.card.dueAt,"2027-01-02T14:00:00.000Z");
  const allDay=await call(base+"import","POST",{confirmed:true,key:events[1].key,spaceId},201);assert.equal(allDay.card.dueAt,null);assert.equal(allDay.card.data.googleCalendar.start,"2027-01-04");
  const backup=await call("/api/export");assert.equal(backup.cards.length,2);for(const secret of ["fake-secret-TEST","not-stored-token","fake@example.test","fake-code"])assert.equal(JSON.stringify(backup).includes(secret),false);
  await call(base+"disconnect","POST",{confirmed:true});await run.close();run=await startDesktop({distDir,dataDir,port:0});
  assert.equal((await call(base+"status")).connected,false);assert.equal((await call("/api/cards")).length,2);
  assert.equal(normalizeEvent({...event,start:{date:"2027-02-30"},end:{date:"2027-03-01"}}),null);
 }finally{if(run)await run.close();await rm(root,{recursive:true,force:true});}
});
