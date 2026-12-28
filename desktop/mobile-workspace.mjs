// A narrow authenticated projection of the existing Desktop web app.
// No generic proxy, credentials, OS controls, arbitrary files, or cloud actions.
import {readFileSync} from "node:fs";
import {join} from "node:path";
const records=new Set(["spaces","cards","links","transactions","work","songs","chords","memories","panels","rows","calls","improvements","lessons","geoPlaces","vehicleRecords","financeAccounts"]);
const readOnly=new Set(["ping","status","overview","settings","financeMovements","desktop-mode","apps","messages","chatgpt-continuity"]);
const numeric=/^[1-9][0-9]{0,14}$/;
export function workspaceRoute(method,url){
 const p=url.pathname.split("/").slice(1);
 if(p[0]!=="api"||url.search.length>2048||p.some(x=>!x)||p.length>4)return false;
 const [,kind,id,tail]=p;
 if(readOnly.has(kind))return method==="GET"&&!id&&!url.search;
 if(kind==="panels"&&numeric.test(id??"")&&tail==="rows")return ["GET","POST"].includes(method)&&!url.search;
 if(!records.has(kind)||tail||id&&!numeric.test(id))return false;
 if(url.search&&(method!=="GET"||id||![ "cards","links" ].includes(kind)))return false;
 if(url.search&&[...url.searchParams.keys()].some(k=>!(kind==="cards"?["space","type","q"]:["space"]).includes(k)))return false;
 return method==="GET"||(!id&&method==="POST")||!!id&&["PATCH","DELETE"].includes(method);
}
export function workspaceAsset(path){
 return /^\/assets\/[A-Za-z0-9_.-]+\.(?:js|css|woff2?|png|svg|webp)$/.test(path)&&!path.includes("..");
}
export function serveWorkspace(distDir,res,path){
 const index=path==="/workspace";
 const file=index?"index.html":path.slice(1);
 let data=readFileSync(join(distDir,file));
 if(index)data=Buffer.from(data.toString().replace("</head>",'<meta name="planb-desktop" content="local"><meta name="planb-workspace" content="remote"></head>'));
 const types={js:"text/javascript",css:"text/css",woff:"font/woff",woff2:"font/woff2",png:"image/png",svg:"image/svg+xml",webp:"image/webp"};
 res.setHeader("Content-Security-Policy","default-src 'self'; connect-src 'self'; font-src 'self' data:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; script-src 'self'; frame-src 'none'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; worker-src 'none'");
 res.writeHead(200,{"content-type":index?"text/html; charset=utf-8":types[file.split(".").at(-1)],"cache-control":"no-store"});res.end(data);
}
export async function proxyWorkspace(origin,req,res,url,stillAuthorized,ownerCookie=""){
 if(!/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(origin)||!workspaceRoute(req.method,url))throw Object.assign(Error("Operação não disponível no painel remoto"),{status:403});
 let bytes;
 if(["POST","PATCH"].includes(req.method)){
  if(!/^application\/json(?:;|$)/i.test(req.headers["content-type"]??""))throw Object.assign(Error("JSON obrigatório"),{status:415});
  const parts=[];let length=0;
  for await(const chunk of req){length+=chunk.length;if(length>1024*1024)throw Object.assign(Error("Pedido grande demais"),{status:413});parts.push(chunk);}
  bytes=Buffer.concat(parts);
 }
 if(!stillAuthorized())throw Object.assign(Error("Vínculo revogado"),{status:401});
 const upstream=await fetch(origin+url.pathname+url.search,{method:req.method,headers:{origin,...(/^pb_owner=[a-f0-9]{64}$/.test(ownerCookie)?{cookie:ownerCookie}:{}),...(bytes?{"content-type":"application/json"}:{})},body:bytes,redirect:"error",signal:AbortSignal.timeout(15000)});
 // Never forward credentials, cookies, redirects, local files or executable content.
 if(!(upstream.headers.get("content-type")??"").includes("application/json"))throw Object.assign(Error("Resposta local inválida"),{status:502});
 const payload=await upstream.text();
 if(!stillAuthorized())throw Object.assign(Error("Vínculo revogado"),{status:401});
 res.writeHead(upstream.status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});res.end(payload);
}
