// Local system telemetry, no machine identity, process names or external calls.
import os from "node:os";
import {statfsSync} from "node:fs";
const mib=1024*1024;
const percent=(n,d)=>d>0?Math.max(0,Math.min(100,Math.round(100*n/d))):null;
export function pressureOf(s){
 const reasons=[];
 if(s.memoryFreeMiB!==null&&s.memoryFreeMiB<Math.max(256,s.memoryTotalMiB*.03))reasons.push("memory");
 if(s.diskFreeMiB!==null&&s.diskFreeMiB<128)reasons.push("disk");
 if(s.cpuPercent!==null&&s.cpuPercent>=95)reasons.push("cpu");
 return reasons;
}
export function createHostHealth({dataDir,clock=Date.now,system=os,disk=statfsSync,processMemory=()=>process.memoryUsage().rss,processUptime=()=>process.uptime()}){
 let previous=null,snapshot=null;
 function sample(){
  const cpus=system.cpus(),totals=cpus.reduce((acc,c)=>{acc.idle+=c.times.idle;acc.total+=Object.values(c.times).reduce((a,b)=>a+b,0);return acc;},{idle:0,total:0});
  const cpuPercent=previous&&cpus.length===previous.cores&&totals.total>previous.total&&totals.idle>=previous.idle?percent((totals.total-previous.total)-(totals.idle-previous.idle),totals.total-previous.total):null;
  previous={...totals,cores:cpus.length};
  const total=system.totalmem(),free=system.freemem();
  let diskFreeMiB=null;
  try{const d=disk(dataDir);const bytes=d.bavail*d.bsize;if(Number.isFinite(bytes)&&bytes>=0)diskFreeMiB=Math.floor(bytes/mib);}catch{}
  snapshot={at:new Date(clock()).toISOString(),platform:system.platform(),cores:cpus.length,cpuPercent,memoryTotalMiB:Math.floor(total/mib),memoryFreeMiB:Math.floor(free/mib),memoryUsedPercent:percent(total-free,total),diskFreeMiB,serverRssMiB:Math.ceil(processMemory()/mib),serverUptimeSeconds:Math.floor(processUptime()),systemUptimeSeconds:Math.floor(system.uptime())};
  return {...snapshot,pressure:pressureOf(snapshot)};
 }
 sample();
 return {sample,status:()=>({...snapshot,pressure:pressureOf(snapshot)})};
}
