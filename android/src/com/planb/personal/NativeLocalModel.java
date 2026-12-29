package com.planb.personal;

import android.app.Activity;
import android.app.AlertDialog;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import org.json.*;

/** Explicit, foreground-only connection to a separately installed loopback runtime. */
final class NativeLocalModel {
    interface Events {void send(String id,String kind,String text);}
    private final Activity activity;private final Events events;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private boolean running;private String active;private AlertDialog dialog;private Task task;private boolean closed;
    NativeLocalModel(Activity a,Events e){activity=a;events=e;}
    void ask(String id,String model,String prompt){
        if(closed||!NativeVoice.validId(id))return;
        if(!LocalModelPolicy.model(model)||!LocalModelPolicy.prompt(prompt)){events.send(id,"error","Modelo ou pergunta inválidos.");return;}
        if(active!=null||running){events.send(id,"error","Já existe uma consulta de IA.");return;}
        active=id;
        dialog=new AlertDialog.Builder(activity).setTitle("Consultar motor no telefone?")
            .setMessage("Modelo: "+model+"\nDestino: 127.0.0.1:11434 (serviço separado). O Plan-B não conhece o comportamento de outros aplicativos; confirme que o motor é confiável e funciona sem nuvem. Nenhuma ação será executada.\n\nTexto enviado:\n"+prompt)
            .setNegativeButton("Cancelar",(d,w)->finish(id,"cancel","Consulta cancelada."))
            .setOnCancelListener(d->finish(id,"cancel","Consulta cancelada."))
            .setPositiveButton("Consultar",(d,w)->{
                dialog=null;Task t=new Task(id,model,prompt);task=t;running=true;worker.execute(t);
            }).show();
    }
    void cancel(String id){
        if(id==null||!id.equals(active))return;
        if(task!=null)task.cancelled=true;
        finish(id,"cancel","Consulta cancelada. O motor externo pode continuar processando.");
    }
    void pause(){cancel(active);}
    void close(){pause();closed=true;worker.shutdownNow();}
    private void finish(String id,String kind,String text){
        if(!id.equals(active))return;active=null;task=null;
        if(dialog!=null){dialog.dismiss();dialog=null;}if(!closed)events.send(id,kind,text);
    }
    private final class Task implements Runnable{
        final String id,model,prompt;volatile boolean cancelled;final long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(60);
        Task(String i,String m,String p){id=i;model=m;prompt=p;}
        void check()throws IOException{if(cancelled||System.nanoTime()>deadline)throw new IOException("cancelled or timeout");}
        JSONObject request(String path,JSONObject body)throws Exception{
            check();HttpURLConnection c=(HttpURLConnection)new URL(LocalModelPolicy.route(path)).openConnection(Proxy.NO_PROXY);
            try{
                check();c.setInstanceFollowRedirects(false);c.setConnectTimeout(2000);c.setReadTimeout(path.equals("/api/generate")?45000:5000);c.setUseCaches(false);c.setRequestProperty("Accept","application/json");
                if(body!=null){byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8);c.setRequestMethod("POST");c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json");c.setFixedLengthStreamingMode(bytes.length);try(OutputStream out=c.getOutputStream()){out.write(bytes);}
                }
                if(c.getResponseCode()!=200)throw new IOException("status");
                if(c.getContentLength()>LocalModelPolicy.JSON_LIMIT)throw new IOException("size");
                ByteArrayOutputStream bytes=new ByteArrayOutputStream();try(InputStream in=c.getInputStream()){byte[] buf=new byte[4096];int n;while((n=in.read(buf))!=-1){check();if(n==0||bytes.size()+n>LocalModelPolicy.JSON_LIMIT)throw new IOException("size");bytes.write(buf,0,n);}}
                check();return new JSONObject(new String(bytes.toByteArray(),StandardCharsets.UTF_8));
            }finally{c.disconnect();}
        }
        public void run(){
            String kind="error",text="Motor local indisponível ou não respondeu. Nenhum reenvio foi feito. A memória offline continua disponível.";
            try{
                JSONArray models=request("/api/tags",null).getJSONArray("models");boolean found=false;
                for(int i=0;i<models.length();i++){JSONObject m=models.getJSONObject(i);if(model.equals(m.optString("name"))&&m.optLong("size",0)>0&&m.optString("digest").matches("(?:sha256:)?[0-9a-fA-F]{64}")&&!m.has("remote_model")&&!m.has("remote_host"))found=true;}
                if(!found)text="Modelo não encontrado no motor local. Use o nome exato de um modelo instalado, sem aliases de nuvem.";
                else{
                    JSONObject show=request("/api/show",new JSONObject().put("model",model));
                    JSONArray caps=show.optJSONArray("capabilities");boolean completion=false;if(caps!=null)for(int i=0;i<caps.length();i++)if("completion".equals(caps.optString(i)))completion=true;
                    if(show.has("remote_model")||show.has("remote_host")||show.optJSONObject("details")==null||!"gguf".equalsIgnoreCase(show.getJSONObject("details").optString("format"))||!completion)throw new IOException("not local conversational");
                    JSONObject payload=new JSONObject().put("model",model).put("prompt",prompt).put("system",LocalModelPolicy.SYSTEM).put("stream",false).put("keep_alive",0).put("options",new JSONObject().put("num_ctx",4096).put("num_predict",256).put("temperature",0.3));
                    JSONObject res=request("/api/generate",payload);
                    String output=res.optString("response","").trim();
                    if(!res.optBoolean("done")||output.isEmpty()||res.has("error"))throw new IOException("incomplete");
                    text=output.substring(0,Math.min(output.length(),LocalModelPolicy.REPLY_LIMIT));kind="result";
                }
            }catch(Exception ignored){}
            final String k=kind,v=text;activity.runOnUiThread(()->{running=false;if(!cancelled)finish(id,k,v);});
        }
    }
}
