package com.planb.personal;

import java.io.*;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;

/** Reads only the public signed manifest; never follows redirects, fetches APKs, or uses account tokens. */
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
    static ReleaseManifest verifyResponse(int status,long length,InputStream in)throws Exception{
        if(status!=200||length>ReleaseManifest.LIMIT||in==null)throw new IOException("Resposta inválida.");
        byte[] bytes=ReleaseManifest.readBounded(in);
        if(length>=0&&length!=bytes.length)throw new IOException("Resposta incompleta.");
        return ReleaseManifest.verify(bytes);
    }
}
