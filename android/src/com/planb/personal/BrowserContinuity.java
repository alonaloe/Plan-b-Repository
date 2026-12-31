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
    static String recoveryThread(String current,String lastThread){
        String thread=Policy.thread(current);
        if(thread!=null)return thread;
        // On a non-conversation page do not accidentally reopen a previously visited thread.
        return current==null?Policy.thread(lastThread):null;
    }
}
