package com.planb.personal;
public final class PolicyTest {
    static void check(boolean value){if(!value)throw new AssertionError();}
    public static void main(String[] args){
        String id="11111111-2222-4333-8444-555555555555",link="https://chatgpt.com/g/g-p-plan-b/c/"+id,pc="https://pc.test-net.ts.net";
        check(Policy.thread(link+"?secret=1#x").equals(link));
        check(Policy.thread("https://chatgpt.com/c/"+id+"/").equals("https://chatgpt.com/c/"+id));
        for(String x:new String[]{"https://chatgpt.com/share/"+id,"https://chatgpt.com.evil/c/"+id,"http://chatgpt.com/c/"+id,"https://user@chatgpt.com/c/"+id,"https://chatgpt.com:443/c/"+id,"https://chatgpt.com/c/"+id+"/extra"})check(Policy.thread(x)==null);
        Policy.Pair p=Policy.pair(pc+"/#pair=AAAAAAAAAAAAAAAAAAAAAA");check(p!=null&&p.origin.equals(pc)&&p.code.length()==22);
        for(String x:new String[]{"http://pc.test-net.ts.net/#pair=AAAAAAAAAAAAAAAAAAAAAA","https://pc.test-net.ts.net.evil/#pair=AAAAAAAAAAAAAAAAAAAAAA","https://pc.test-net.ts.net:443/#pair=AAAAAAAAAAAAAAAAAAAAAA",pc+"/path#pair=AAAAAAAAAAAAAAAAAAAAAA",pc+"/?key=bad#pair=AAAAAAAAAAAAAAAAAAAAAA",pc+"/#pair=short"})check(Policy.pair(x)==null);
        check(Policy.origin(pc)&&!Policy.origin(pc+"/")&&!Policy.origin("https://evil.example"));
        check(Policy.instance(id)&&!Policy.instance("x")&&Policy.token("A".repeat(43)));
        check(Policy.receipt(true,id,id,id,id)&&!Policy.receipt(false,id,id,id,id)&&!Policy.receipt(true,"wrong",id,id,id));
        check(Policy.eligible("",id)&&Policy.eligible(id,id)&&!Policy.eligible("other",id));
        check(Policy.text("Português 😃")&&!Policy.text(" ")&&!Policy.text("a".repeat(8001))&&!Policy.text("\ud800"));
        check(OperaDownloadPolicy.directUrl("arm64-v8a",35).equals("https://download.opera.com/download/get/?arch=arm8&nothanks=yes&partner=www&product=Android"));
        check(OperaDownloadPolicy.directUrl("arm64-v8a",29)!=null);
        for(String abi:new String[]{"armeabi-v7a","x86","x86_64","arm8","https://evil.example",null})check(OperaDownloadPolicy.directUrl(abi,35)==null);
        check(OperaDownloadPolicy.directUrl("arm64-v8a",28)==null);
        check(OperaDownloadPolicy.canEnqueue(OperaDownloadPolicy.State.NONE)&&OperaDownloadPolicy.canEnqueue(OperaDownloadPolicy.State.FAILED));
        for(OperaDownloadPolicy.State state:new OperaDownloadPolicy.State[]{OperaDownloadPolicy.State.WAITING,OperaDownloadPolicy.State.RUNNING,OperaDownloadPolicy.State.COMPLETE,OperaDownloadPolicy.State.UNKNOWN})check(!OperaDownloadPolicy.canEnqueue(state));
        System.out.println("PASS: private pairing, canonical thread, receipt, instance binding, text validation, fixed official Opera URL, architecture/API compatibility, duplicate request guard");
    }
}
