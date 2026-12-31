package com.planb.personal;

import java.net.URI;

/** Keep streaming conversation views alive; never retry or replay a message automatically. */
final class BrowserContinuity {
    private BrowserContinuity(){}
    static boolean isChatUrl(String raw){
        if(raw==null)return false;
        try{
            URI u=new URI(raw);
            return "https".equals(u.getScheme()) && "chatgpt.com".equalsIgnoreCase(u.getHost()) &&
                u.getRawUserInfo()==null && u.getPort()==-1;
        }catch(Exception e){return false;}
    }
    static boolean canReuseChat(String current,String pending){
        return isChatUrl(current)||((current==null||"about:blank".equals(current))&&isChatUrl(pending));
    }
    static boolean keepResumed(boolean chatPanel,String url,String lastThread,boolean foreground,boolean visible){
        return chatPanel||isChatUrl(url)||(url==null&&Policy.thread(lastThread)!=null)||(foreground&&visible);
    }
    enum NetworkState { UNKNOWN, OFFLINE, UNVALIDATED, VALIDATED }
    /** Passive status only. Network changes must never reload or replay a request. */
    static final class NetworkStatus {
        private NetworkState state=NetworkState.UNKNOWN;
        private boolean restored;
        void observe(NetworkState next){
            if(next==NetworkState.UNKNOWN)return;
            if(next==NetworkState.VALIDATED && (state==NetworkState.OFFLINE||state==NetworkState.UNVALIDATED))restored=true;
            else if(next!=NetworkState.VALIDATED)restored=false;
            state=next;
        }
        void acknowledge(){restored=false;}
        String message(String error){
            String status=null;
            if(state==NetworkState.OFFLINE)status="Sem rede detectada. A página e a sessão serão preservadas.";
            else if(state==NetworkState.UNVALIDATED)status="Internet não confirmada pelo Android. Aguarde a conexão.";
            else if(restored)status="Rede restabelecida pelo Android. Aguarde a resposta; se necessário, use Recuperar conexão.";
            return error==null?status:(status==null?error:status+" "+error);
        }
    }
    /** No silent jump from an empty or failed workspace to ChatGPT. */
    static String recoveryAddress(String current,String lastThread,String safePage,String deadTarget,boolean chatPane,String linked){
        if(deadTarget!=null)return safeRecoveryPage(deadTarget);
        String thread=recoveryThread(current,lastThread);
        if(thread!=null)return thread;
        String safe=safeRecoveryPage(current);
        if(safe!=null)return safe;
        safe=safeRecoveryPage(safePage);
        if(safe!=null)return safe;
        return chatPane?(Policy.thread(linked)==null?Policy.CHATGPT:Policy.thread(linked)):null;
    }
    private static String safeRecoveryPage(String raw){
        if(raw==null||raw.length()>4096)return null;
        try{
            URI u=new URI(raw);
            String host=u.getHost();
            if(!"https".equals(u.getScheme())||host==null||u.getRawUserInfo()!=null||u.getPort()!=-1)return null;
            String h=host.toLowerCase(java.util.Locale.ROOT);
            while(h.endsWith("."))h=h.substring(0,h.length()-1);
            if(h.equals("planb.local")||h.equals("localhost")||h.endsWith(".localhost"))return null;
            String path=u.getRawPath();
            String safe="https://"+host+(path==null||path.isEmpty()?"/":path);
            return safe.length()<=2048?safe:null;
        }catch(Exception e){return null;}
    }
    static String recoveryThread(String current,String lastThread){
        String thread=Policy.thread(current);
        if(thread!=null)return thread;
        // On a non-conversation page do not accidentally reopen a previously visited thread.
        return current==null?Policy.thread(lastThread):null;
    }
}
