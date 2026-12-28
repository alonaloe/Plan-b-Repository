package com.planb.personal;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import java.util.LinkedHashSet;
import java.util.Set;

/** Explicit browser selection. Opera gets priority even without Custom Tabs. */
final class Browser {
    private static final String[] OPERA={"com.opera.browser","com.opera.browser.beta","com.opera.mini.native","com.opera.mini.native.beta","com.opera.touch"};
    private static final String[] FULL_OPERA={"com.opera.browser","com.opera.browser.beta"};
    /** Package presence is not a certificate attestation; install from the official vendor only. */
    static boolean isOperaDetected(Activity activity){
        PackageManager pm=activity.getPackageManager();
        for(String pkg:FULL_OPERA)try{if(pm.getApplicationInfo(pkg,0).enabled)return true;}catch(PackageManager.NameNotFoundException|SecurityException ignored){}
        return false;
    }
    /** Strict provider selection: never fall through to Chrome, ChatGPT or an unrequested app. */
    static boolean openOperaTab(Activity activity,String url){return openOpera(activity,url,true);}
    static boolean openOperaFull(Activity activity,String url){return openOpera(activity,url,false);}
    private static boolean openOpera(Activity activity,String url,boolean customTab){
        if(InternalBrowserActivity.captureUrl(url)==null)return false;
        try{
            Intent base=new Intent(Intent.ACTION_VIEW,Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE);
            PackageManager pm=activity.getPackageManager();
            Set<String> handlers=new LinkedHashSet<>(),tabs=new LinkedHashSet<>();
            for(ResolveInfo r:pm.queryIntentActivities(base,0))if(r.activityInfo!=null)handlers.add(r.activityInfo.packageName);
            for(ResolveInfo r:pm.queryIntentServices(new Intent("android.support.customtabs.action.CustomTabsService"),0))
                if(r.serviceInfo!=null)tabs.add(r.serviceInfo.packageName);
            for(String pkg:FULL_OPERA){
                if(!handlers.contains(pkg)||customTab&&!tabs.contains(pkg))continue;
                Intent launch=new Intent(base).setPackage(pkg);
                if(customTab){
                    Bundle extras=new Bundle();extras.putBinder("android.support.customtabs.extra.SESSION",null);launch.putExtras(extras);
                    launch.putExtra("android.support.customtabs.extra.TOOLBAR_COLOR",0xff211c16);
                    launch.putExtra("android.support.customtabs.extra.TITLE_VISIBILITY",1);
                }
                try{activity.startActivity(launch);return true;}catch(RuntimeException unavailable){}
            }
        }catch(Exception ignored){}
        return false;
    }
    static boolean open(Activity activity,String url){return open(activity,url,false);}
    static boolean open(Activity activity,String url,boolean chrome){
        if(url==null||!(Policy.CHATGPT.equals(url)||Policy.CLOUD.equals(url)||Policy.thread(url)!=null&&Policy.thread(url).equals(url)||url.endsWith("/")&&Policy.origin(url.substring(0,url.length()-1))))return false;
        return openExternal(activity,url,chrome);
    }
    static boolean openExternal(Activity activity,String url,boolean chrome){
        if(url==null)return false;
        try{
            java.net.URI parsed=new java.net.URI(url);if(!"https".equals(parsed.getScheme())||parsed.getHost()==null||parsed.getUserInfo()!=null||parsed.getPort()!=-1)return false;
            Intent base=new Intent(Intent.ACTION_VIEW,Uri.parse(url));base.addCategory(Intent.CATEGORY_BROWSABLE);
            PackageManager pm=activity.getPackageManager();
            Set<String> handlers=new LinkedHashSet<>(),tabs=new LinkedHashSet<>();
            for(ResolveInfo r:pm.queryIntentActivities(base,0))if(r.activityInfo!=null)handlers.add(r.activityInfo.packageName);
            for(ResolveInfo r:pm.queryIntentServices(new Intent("android.support.customtabs.action.CustomTabsService"),0))
                if(r.serviceInfo!=null&&handlers.contains(r.serviceInfo.packageName))tabs.add(r.serviceInfo.packageName);
            String[] request=chrome?new String[]{"com.android.chrome"}:OPERA;
            for(String pkg:request){
                if(!handlers.contains(pkg))continue;
                Intent explicit=new Intent(base).setPackage(pkg);
                if(tabs.contains(pkg)){
                    Intent tab=new Intent(explicit);
                    Bundle extras=new Bundle();extras.putBinder("android.support.customtabs.extra.SESSION",null);tab.putExtras(extras);
                    tab.putExtra("android.support.customtabs.extra.TOOLBAR_COLOR",0xff211c16);
                    try{activity.startActivity(tab);return true;}catch(RuntimeException unavailable){}
                }
                try{activity.startActivity(explicit);return true;}catch(RuntimeException unavailable){}
            }
            new AlertDialog.Builder(activity).setTitle(chrome?"Chrome indisponível":"Opera indisponível")
                .setMessage("O navegador solicitado não está disponível. Use o navegador interno ou selecione Chrome explicitamente. Nenhum outro aplicativo será aberto.")
                .setPositiveButton("OK",null).show();
            return true;
        }catch(Exception e){return false;}
    }
}
