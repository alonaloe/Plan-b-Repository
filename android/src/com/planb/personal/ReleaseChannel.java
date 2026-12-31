package com.planb.personal;

import java.io.*;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;

/** Reads the signed manifest and versioned public APK, with no redirects or account tokens. */
public final class ReleaseChannel {
    static final String URL_VALUE="https://api.github.com/repos/alonaloe/Plan-b-Repository/contents/android/release/latest.manifest?ref=chatgpt%2Fandroid-release-channel";
    public static ReleaseManifest fetch()throws Exception{
        HttpsURLConnection c=(HttpsURLConnection)new URL(URL_VALUE).openConnection();
        try{
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10000);c.setReadTimeout(10000);c.setUseCaches(false);
            c.setRequestMethod("GET");
            c.setRequestProperty("Accept","application/vnd.github.raw+json");
            c.setRequestProperty("User-Agent","Plan-B-ReleaseCheck");
            c.setRequestProperty("Cache-Control","no-cache");
            int status=c.getResponseCode();
            if(status!=200)throw new IOException(status==404?"Canal ainda não disponível.":status==403||status==429?"Limite de consultas ou acesso indisponível.":"Consulta indisponível.");
            long length=c.getContentLengthLong();
            if(length>ReleaseManifest.LIMIT)throw new IOException("Manifesto excede limite.");
            try(InputStream in=c.getInputStream()){return verifyResponse(status,length,in);}
        }finally{c.disconnect();}
    }
    static String apkUrl(ReleaseManifest release){
        if(release==null)throw new IllegalArgumentException("release");
        return "https://raw.githubusercontent.com/alonaloe/Plan-b-Repository/refs/heads/chatgpt/android-release-channel/android/release/"+release.filename();
    }
    static File download(File directory,ReleaseManifest release,long installed,ReleaseStage.Progress progress)throws Exception{
        if(installed<=0||release==null||!release.newerThan(installed))throw new IOException("version");
        HttpsURLConnection c=(HttpsURLConnection)new URL(apkUrl(release)).openConnection();
        try{
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10000);c.setReadTimeout(20000);c.setUseCaches(false);
            c.setRequestMethod("GET");c.setRequestProperty("User-Agent","Plan-B-ReleaseDownload");
            c.setRequestProperty("Accept-Encoding","identity");
            int status=c.getResponseCode();
            try(InputStream in=status==200?c.getInputStream():null){
                return prepareResponse(directory,release,status,c.getContentLengthLong(),in,progress);
            }
        }finally{c.disconnect();}
    }
    static File prepareResponse(File directory,ReleaseManifest release,int status,long length,InputStream in,ReleaseStage.Progress progress)throws Exception{
        if(status!=200||in==null||length>=0&&length!=release.size)throw new IOException("APK response");
        return ReleaseStage.prepare(directory,release,in,progress);
    }
    static ReleaseManifest verifyResponse(int status,long length,InputStream in)throws Exception{
        if(status!=200||length>ReleaseManifest.LIMIT||in==null)throw new IOException("Resposta inválida.");
        byte[] bytes=ReleaseManifest.readBounded(in);
        if(length>=0&&length!=bytes.length)throw new IOException("Resposta incompleta.");
        return ReleaseManifest.verify(bytes);
    }
}
