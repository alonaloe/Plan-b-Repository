package com.planb.personal;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** Same capture/pair protocol as the anonymous browser companion, with its own revocable token. */
final class Bridge {
    static final class Failure extends Exception {
        final int status;
        Failure(int status,String message){super(message);this.status=status;}
    }
    static String workspaceThread(String origin,String token)throws Exception{
        if(!Policy.origin(origin)||!Policy.token(token))throw new Failure(401,"Vínculo inválido");
        HttpsURLConnection c=(HttpsURLConnection)new URL(origin+"/workspace-thread").openConnection();
        try{
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(10000);c.setReadTimeout(10000);c.setRequestProperty("Authorization","Bearer "+token);
            if(c.getResponseCode()!=200)throw new Failure(c.getResponseCode(),"Conversa do PC indisponível");
            try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] b=new byte[1024];int n;while((n=in.read(b))!=-1){if(out.size()+n>8192)throw new Failure(0,"Resposta inválida");out.write(b,0,n);}
                JSONObject j=new JSONObject(out.toString("UTF-8"));if(j.isNull("url"))return Policy.CHATGPT;
                String url=Policy.thread(j.optString("url"));if(url==null)throw new Failure(0,"Endereço inválido");return url;
            }
        }finally{c.disconnect();}
    }
    static JSONObject post(String origin,String path,JSONObject payload,String token)throws Exception{
        if(!Policy.origin(origin)||!(path.equals("/pair")||path.equals("/check")||path.equals("/capture")))throw new Failure(0,"Destino não permitido.");
        if(!path.equals("/pair")&&!Policy.token(token))throw new Failure(401,"Vincule novamente.");
        HttpsURLConnection connection=(HttpsURLConnection)new URL(origin+path).openConnection();
        try{
            connection.setInstanceFollowRedirects(false);connection.setConnectTimeout(10000);connection.setReadTimeout(15000);
            connection.setRequestMethod("POST");connection.setRequestProperty("Content-Type","application/json");connection.setRequestProperty("Origin",origin);
            connection.setRequestProperty("Cache-Control","no-store");if(token!=null)connection.setRequestProperty("Authorization","Bearer "+token);
            byte[] bytes=payload.toString().getBytes(StandardCharsets.UTF_8);
            connection.setDoOutput(true);connection.setFixedLengthStreamingMode(bytes.length);
            try(java.io.OutputStream out=connection.getOutputStream()){out.write(bytes);}
            int status=connection.getResponseCode();
            if(status!=200&&status!=201)throw new Failure(status,status==401?"Vínculo expirado ou revogado.":status==409?"Conflito no computador; nota preservada.":status==429?"Limite temporário. Tente novamente depois.":"O computador recusou a operação.");
            try(InputStream in=connection.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buffer=new byte[4096];int n;while((n=in.read(buffer))!=-1){if(out.size()+n>65536)throw new Failure(0,"Resposta inválida.");out.write(buffer,0,n);}
                return new JSONObject(out.toString("UTF-8"));
            }
        }finally{connection.disconnect();}
    }
}
