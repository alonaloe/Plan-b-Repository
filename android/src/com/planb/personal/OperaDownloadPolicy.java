package com.planb.personal;

/** Only the vendor-published stable Android download. No user-supplied URL or mirror. */
final class OperaDownloadPolicy {
    static final String OFFICIAL_PAGE="https://www.opera.com/download";
    static final String ARM64_APK="https://download.opera.com/download/get/?arch=arm8&nothanks=yes&partner=www&product=Android";
    enum State { NONE, WAITING, RUNNING, COMPLETE, FAILED, UNKNOWN }
    private OperaDownloadPolicy(){}
    // Do not guess other architecture parameters or ask for broad storage permission on older Android.
    static String directUrl(String primaryAbi,int sdk){
        return sdk>=29&&"arm64-v8a".equals(primaryAbi)?ARM64_APK:null;
    }
    static boolean canEnqueue(State state){return state==State.NONE||state==State.FAILED;}
}
