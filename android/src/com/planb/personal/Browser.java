package com.planb.personal;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import java.util.LinkedHashSet;
import java.util.Set;

/** Browser-owned Custom Tabs preserve browser login. No WebView, injected scripts or cookie access. */
final class Browser {
    static boolean open(Activity activity,String url){
        if(url==null)return false;
        try{
        if(!(Policy.CHATGPT.equals(url)||Policy.CLOUD.equals(url)||Policy.thread(url)!=null&&Policy.thread(url).equals(url)||url.endsWith("/")&&Policy.origin(url.substring(0,url.length()-1))))return false;
        Intent base=new Intent(Intent.ACTION_VIEW,Uri.parse(url));base.addCategory(Intent.CATEGORY_BROWSABLE);
        PackageManager pm=activity.getPackageManager();
        Set<String> handlers=new LinkedHashSet<>();
        for(ResolveInfo r:pm.queryIntentActivities(base,0))if(r.activityInfo!=null)handlers.add(r.activityInfo.packageName);
        Set<String> tabs=new LinkedHashSet<>();
        for(ResolveInfo r:pm.queryIntentServices(new Intent("android.support.customtabs.action.CustomTabsService"),0))
            if(r.serviceInfo!=null&&handlers.contains(r.serviceInfo.packageName))tabs.add(r.serviceInfo.packageName);
        String selected=null;
        if(tabs.contains("com.opera.browser"))selected="com.opera.browser";
        else {
            ResolveInfo defaultBrowser=pm.resolveActivity(base,PackageManager.MATCH_DEFAULT_ONLY);
            if(defaultBrowser!=null&&defaultBrowser.activityInfo!=null&&tabs.contains(defaultBrowser.activityInfo.packageName))selected=defaultBrowser.activityInfo.packageName;
            else if(!tabs.isEmpty())selected=tabs.iterator().next();
        }
            if(selected!=null){
                Intent tab=new Intent(base);tab.setPackage(selected);
                Bundle extras=new Bundle();extras.putBinder("android.support.customtabs.extra.SESSION",null);tab.putExtras(extras);
                tab.putExtra("android.support.customtabs.extra.TOOLBAR_COLOR",0xff211c16);
                tab.putExtra("android.support.customtabs.extra.TITLE_VISIBILITY",1);
                try{activity.startActivity(tab);}catch(RuntimeException unavailable){activity.startActivity(Intent.createChooser(base,"Abrir no navegador"));}
            }else activity.startActivity(Intent.createChooser(base,"Abrir no navegador"));
            return true;
        }catch(Exception e){return false;}
    }
}
