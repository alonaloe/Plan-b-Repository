// Fixed, read-only, paired-PC round-trip test. Never uploads queue or chat content.
export async function measureConnection({session,send,signal,isCurrent=()=>true,now=()=>performance.now()}){
 if(!session?.token||!session?.instance)throw Error("Vincule o aparelho antes de testar");
 const samples=[];let attempted=0,failed=0,reason=null;
 const active=()=>!signal?.aborted&&isCurrent();
 for(let i=0;i<3;i++){
  if(!active()){reason="cancelled";break;}
  attempted++;
  const start=now();
  try{
   const response=await send({},session.token,signal);
   if(!active()){reason="cancelled";break;}
   if(response?.connected!==true||response.instance!==session.instance){reason="invalid-instance";break;}
   const elapsed=now()-start;
   if(!Number.isFinite(elapsed)||elapsed<0){reason="invalid-clock";break;}
   samples.push(Math.round(elapsed));
  }catch(e){
   if(!active()){reason="cancelled";break;}
   if(e?.status===401){reason="revoked";break;}
   if(e?.status===429){reason="rate-limit";break;}
   failed++;
  }
 }
 if(!active())reason="cancelled";
 // Never display successful timings after a mismatch, revoked session, or cancellation.
 if(["invalid-instance","revoked","cancelled","invalid-clock"].includes(reason))return {state:reason,attempted,received:0,failed,samples:[],minMs:null,medianMs:null,maxMs:null};
 const sorted=[...samples].sort((a,b)=>a-b),n=sorted.length;
 const median=n?Math.round((sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2):null;
 return {state:reason??(n===3?"complete":n?"partial":"unreachable"),attempted,received:n,failed,samples,minMs:n?sorted[0]:null,medianMs:median,maxMs:n?sorted[n-1]:null};
}
