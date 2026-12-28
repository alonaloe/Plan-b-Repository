package com.planb.personal;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/** Narrow protocol and navigation rules; never accepts arbitrary HTTP ingress or redirects. */
final class Policy {
    static final String CLOUD = "https://plan-b-new.netlify.app/";
    static final String CHATGPT = "https://chatgpt.com/";
    private static final String UUID = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
    private static final String THREAD_ID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
    private static final Pattern THREAD = Pattern.compile("\\A/(?:g/g-(?:p-)?[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}/)?c/"+THREAD_ID+"/?\\z");
    private static final Pattern HOST = Pattern.compile("(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+ts\\.net");
    static final class Pair {
        final String origin, code;
        Pair(String origin,String code){this.origin=origin;this.code=code;}
    }
    static boolean instance(String s){return s!=null&&s.matches(UUID);}
    static boolean token(String s){return s!=null&&s.matches("[A-Za-z0-9_-]{43}");}
    static boolean text(String value){
        if(value==null||value.trim().isEmpty()||value.length()>8000)return false;
        for(int i=0;i<value.length();i++){
            char c=value.charAt(i);
            if(Character.isHighSurrogate(c)){if(i+1>=value.length()||!Character.isLowSurrogate(value.charAt(++i)))return false;}
            else if(Character.isLowSurrogate(c))return false;
        }
        return true;
    }
    static String thread(String raw){
        try{
            if(raw==null||raw.length()>2048)return null;
            URI u=new URI(raw.trim());
            if(!"https".equals(u.getScheme())||!"chatgpt.com".equals(u.getHost())||u.getPort()!=-1||u.getRawUserInfo()!=null||!THREAD.matcher(u.getRawPath()).matches())return null;
            String p=u.getRawPath();if(p.endsWith("/"))p=p.substring(0,p.length()-1);
            return CHATGPT.substring(0,CHATGPT.length()-1)+p;
        }catch(Exception e){return null;}
    }
    static Pair pair(String raw){
        try{
            if(raw==null||raw.length()>300)return null;
            URI u=new URI(raw.trim());String host=u.getHost();
            if(host==null||!"https".equals(u.getScheme())||u.getPort()!=-1||u.getRawUserInfo()!=null||u.getRawQuery()!=null
                ||!(u.getRawPath().equals("/")||u.getRawPath().isEmpty())||!HOST.matcher(host.toLowerCase(Locale.ROOT)).matches())return null;
            String fragment=u.getRawFragment();if(fragment==null||!fragment.matches("pair=[A-Za-z0-9_-]{22}"))return null;
            return new Pair("https://"+host.toLowerCase(Locale.ROOT),fragment.substring(5));
        }catch(Exception e){return null;}
    }
    static boolean origin(String raw){return raw!=null&&pair(raw+"/#pair=AAAAAAAAAAAAAAAAAAAAAA")!=null&&pair(raw+"/#pair=AAAAAAAAAAAAAAAAAAAAAA").origin.equals(raw);}
    static boolean receipt(boolean saved,String id,String instance,String expectedId,String expectedInstance){
        return saved&&expectedId.equals(id)&&expectedInstance.equals(instance);
    }
    static boolean eligible(String target,String instance){return target==null||target.isEmpty()||target.equals(instance);}
}
