import {test} from "node:test";
import assert from "node:assert/strict";
import {createInstallController} from "../src/device-install.mjs";

function fixture({native=false,secure=true,standalone=false}={}){
 const win=new EventTarget(),modes=[];
 Object.assign(win,{navigator:{standalone},isSecureContext:secure,matchMedia(){const m=new EventTarget();m.matches=false;modes.push(m);return m;}});
 const ctrl=createInstallController(win,{native});
 return {win,modes,ctrl};
}
function prompt(win,{outcome="accepted",reject=false,wait}={}){
 let called=0;
 const e=new Event("beforeinstallprompt",{cancelable:true});
 Object.assign(e,{prompt(){called++;if(reject)return Promise.reject(new Error("no"));return Promise.resolve();},userChoice:wait??Promise.resolve({outcome})});
 win.dispatchEvent(e);
 return {e,calls:()=>called};
}
test("same installation flow: late prompt, notifications and accepted choice are not completed installation",async()=>{
 const {win,ctrl}=fixture();const seen=[];
 assert.equal(ctrl.state(),"manual");
 const unsub=ctrl.subscribe(()=>seen.push(ctrl.state()));
 const p=prompt(win);
 assert.equal(p.e.defaultPrevented,true);assert.equal(ctrl.state(),"prompt");
 assert.equal(p.calls(),0);
 assert.equal(await ctrl.install(),"accepted");
 assert.equal(ctrl.state(),"manual");assert.equal(p.calls(),1);
 win.dispatchEvent(new Event("appinstalled"));
 assert.deepEqual(seen,["prompt","busy","manual","added"]);
 assert.equal(ctrl.state(),"added");assert.equal(await ctrl.install(),"unavailable");
 unsub();ctrl.dispose();
});
test("native and insecure hosts never intercept or request browser installation",async()=>{
 for(const [opts,state] of [[{native:true},"native"],[{secure:false},"insecure"],[{standalone:true},"standalone"]]){
  const {win,ctrl}=fixture(opts);const p=prompt(win);
  assert.equal(ctrl.state(),state);
  assert.equal(await ctrl.install(),"unavailable");
  assert.equal(p.calls(),0);
  if(state!=="standalone")assert.equal(p.e.defaultPrevented,false);
  ctrl.dispose();
 }
});
test("simultaneous clicks consume exactly one prompt; dismissal and errors permit manual guidance",async()=>{
 const {win,ctrl}=fixture();let finish;const wait=new Promise(r=>finish=r);
 const p=prompt(win,{wait});const first=ctrl.install();
 assert.equal(ctrl.state(),"busy");
 assert.equal(await ctrl.install(),"unavailable");assert.equal(p.calls(),1);
 finish({outcome:"dismissed"});assert.equal(await first,"dismissed");assert.equal(ctrl.state(),"manual");
 prompt(win,{reject:true});assert.equal(await ctrl.install(),"failed");assert.equal(ctrl.state(),"manual");
 ctrl.dispose();
});
test("display-mode changes update state; disposal detaches listeners",()=>{
 const {win,modes,ctrl}=fixture();let count=0;ctrl.subscribe(()=>count++);
 modes[0].matches=true;modes[0].dispatchEvent(new Event("change"));
 assert.equal(ctrl.state(),"standalone");assert.equal(count,1);
 ctrl.dispose();win.dispatchEvent(new Event("appinstalled"));assert.equal(count,1);
});
