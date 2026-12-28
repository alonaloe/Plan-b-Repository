// Build-only: derive the Android record defaults from the trusted Desktop schema.
// No user data, credentials or server runtime is included.
import {readFileSync,writeFileSync,mkdirSync,cpSync,rmSync} from "node:fs";
import {join} from "node:path";
import {runInNewContext} from "node:vm";
const target=process.argv[2];if(!target)throw Error("Asset destination required");
const server=readFileSync("desktop/server.mjs","utf8");
const get=(start,end)=>{const a=server.indexOf(start),b=server.indexOf(end,a+start.length);if(a<0||b<0)throw Error("Desktop schema changed");return runInNewContext("("+server.slice(a+start.length,b).trim()+")",Object.create(null),{timeout:200});};
const schema=get("const schema = ",";\nconst defaults = ");
const defaults=get("const defaults = ",";\nconst exportNames");
if(!schema.cards||!schema.spaces||!schema.transactions||!defaults.userName)throw Error("Incomplete schema");
rmSync(target,{recursive:true,force:true});mkdirSync(join(target,"panel"),{recursive:true});
const panel=join(target,"panel");
cpSync("dist/assets",join(panel,"assets"),{recursive:true});
for(const name of ["icon-192.png","icon-512.png","icon.svg"])cpSync(join("dist",name),join(panel,name));
const html=readFileSync("dist/index.html","utf8")
 .replace(/<link[^>]+(?:fonts\.googleapis\.com|fonts\.gstatic\.com|manifest\.webmanifest)[^>]*>\s*/g,"")
 .replace("</head>",'<meta name="planb-desktop" content="local"><meta name="planb-android" content="local"></head>');
writeFileSync(join(panel,"index.html"),html);
writeFileSync(join(target,"record-schema.json"),JSON.stringify({schema,defaults}));
console.log("Android shared panel assets prepared:",Object.keys(schema).length,"record types");
