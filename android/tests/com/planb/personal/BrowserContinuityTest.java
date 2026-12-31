package com.planb.personal;
public final class BrowserContinuityTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args){
        String thread="https://chatgpt.com/g/g-p-abc/c/12345678-1234-1234-1234-123456789abc";
        check(BrowserContinuity.canReuseChat(thread,null));
        check(BrowserContinuity.canReuseChat(null,thread));
        check(BrowserContinuity.canReuseChat("about:blank",thread));
        check(!BrowserContinuity.canReuseChat("https://example.org/",thread));
        check(!BrowserContinuity.canReuseChat("https://chatgpt.com.evil.example/",thread));
        check(!BrowserContinuity.canReuseChat(null,"https://chatgpt.com@evil.example/"));
        check(!BrowserContinuity.canReuseChat(null,null));
        check(BrowserContinuity.keepResumed(false,thread,null,false,false));
        check(BrowserContinuity.keepResumed(true,"https://example.org/",null,false,false));
        check(BrowserContinuity.keepResumed(false,null,thread,false,false));
        check(!BrowserContinuity.keepResumed(false,"https://chatgpt.com.evil.example/",null,false,false));
        check(!BrowserContinuity.keepResumed(false,"https://chatgpt.com@evil.example/",null,false,false));
        check(!BrowserContinuity.keepResumed(false,"https://example.org/",thread,true,false));
        check(BrowserContinuity.keepResumed(false,"https://example.org/",null,true,true));
        check(thread.equals(BrowserContinuity.recoveryThread(thread+"?token=synthetic#x",null)));
        check(thread.equals(BrowserContinuity.recoveryThread(null,thread)));
        check(BrowserContinuity.recoveryThread("https://chatgpt.com/",thread)==null);
        check(BrowserContinuity.recoveryThread("https://evil.example/",thread)==null);
        check(BrowserContinuity.recoveryThread(null,"https://evil.example/")==null);
        check(thread.equals(BrowserContinuity.recoveryAddress(thread+"?secret=synthetic#hash",null,null,null,true,null)));
        check("https://example.org/work".equals(BrowserContinuity.recoveryAddress("https://example.org/work?session=secret#x",thread,null,null,false,null)));
        check("https://example.org/work".equals(BrowserContinuity.recoveryAddress("about:blank",null,"https://example.org/work",null,false,null)));
        check("https://example.org/work".equals(BrowserContinuity.recoveryAddress(null,thread,null,"https://example.org/work",true,thread)));
        check(BrowserContinuity.recoveryAddress(null,null,null,null,false,thread)==null);
        check(BrowserContinuity.recoveryAddress(null,null,null,"https://planb.local/api",false,null)==null);
        check(BrowserContinuity.recoveryAddress(null,null,"https://localhost./",null,false,null)==null);
        check(thread.equals(BrowserContinuity.recoveryAddress(null,null,null,null,true,thread)));
        BrowserContinuity.NetworkStatus status=new BrowserContinuity.NetworkStatus();
        status.observe(BrowserContinuity.NetworkState.VALIDATED);
        check(status.message(null)==null);
        status.observe(BrowserContinuity.NetworkState.OFFLINE);
        check(status.message("Falha").contains("Sem rede")&&status.message("Falha").contains("Falha"));
        status.observe(BrowserContinuity.NetworkState.UNVALIDATED);
        check(status.message(null).contains("não confirmada"));
        status.observe(BrowserContinuity.NetworkState.VALIDATED);
        check(status.message("Falha").contains("restabelecida")&&status.message("Falha").contains("Falha"));
        status.observe(BrowserContinuity.NetworkState.VALIDATED);
        check(status.message(null).contains("restabelecida"));
        status.acknowledge();check(status.message(null)==null);
        status.observe(BrowserContinuity.NetworkState.UNKNOWN);check(status.message("Falha").equals("Falha"));
        System.out.println("PASS: streaming lifecycle and sanitized explicit recovery");
    }
}
