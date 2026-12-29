package com.planb.personal;

import android.app.Activity;
import android.content.Intent;
import android.speech.RecognizerIntent;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Set;

/** Voice is only available in the trusted bundled workspace, never the browser panes. */
final class NativeVoice {
    static final int REQUEST=125;
    interface Events { void send(String id,String kind,String text); }
    private final Activity activity;
    private final Events events;
    private TextToSpeech tts;
    private boolean ready,initializing,closed;
    private String recognition,utterance,pending;
    private float rate;
    NativeVoice(Activity a,Events e){activity=a;events=e;}
    static boolean validId(String id){return id!=null&&id.matches("[A-Za-z0-9_-]{1,64}");}
    void listen(String id){
        if(closed||!validId(id))return;
        if(recognition!=null){events.send(id,"error","Já existe uma solicitação de voz.");return;}
        stopSpeech();
        recognition=id;
        Intent intent=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE,"pt-BR")
            .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1)
            .putExtra(RecognizerIntent.EXTRA_PROMPT,"Fale com o Núcleo");
        try{activity.startActivityForResult(intent,REQUEST);}
        catch(Exception e){recognition=null;events.send(id,"error","Reconhecimento de voz indisponível. Configure o serviço de voz do Android ou digite sua mensagem.");}
    }
    void result(int result,Intent data){
        String id=recognition;recognition=null;if(id==null||closed)return;
        if(result!=Activity.RESULT_OK||data==null){events.send(id,"cancel","");return;}
        ArrayList<String> list=data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        String text=list==null||list.isEmpty()?"":list.get(0);
        if(text==null||text.trim().isEmpty()){events.send(id,"error","Nenhuma fala reconhecida.");return;}
        if(text.length()>6000){events.send(id,"error","Fala longa demais. Tente em partes.");return;}
        events.send(id,"result",text);
    }
    void cancelListen(String id){if(id!=null&&id.equals(recognition)){recognition=null;events.send(id,"cancel","");}}
    void speak(String id,String text,double speed){
        if(closed||!validId(id))return;
        if(text==null||text.trim().isEmpty()||text.length()>4000||!Double.isFinite(speed)||speed<.6||speed>1.6){events.send(id,"error","Texto ou velocidade de voz inválidos.");return;}
        if(recognition!=null){events.send(id,"error","Finalize o microfone antes de ouvir.");return;}
        stopSpeech();utterance=id;pending=text;rate=(float)speed;
        if(ready){play();return;}
        if(initializing)return;
        initializing=true;
        try{tts=new TextToSpeech(activity.getApplicationContext(),status->activity.runOnUiThread(()->{
            if(closed)return;initializing=false;ready=status==TextToSpeech.SUCCESS;
            if(!ready){if(tts!=null)tts.shutdown();tts=null;fail("Síntese de voz indisponível. Configure uma voz em português no Android.");return;}
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener(){
                @Override public void onStart(String id){activity.runOnUiThread(()->{if(id.equals(utterance))events.send(id,"start","");});}
                @Override public void onDone(String id){activity.runOnUiThread(()->finish(id,"done",""));}
                @Override public void onError(String id){activity.runOnUiThread(()->finish(id,"error","Não foi possível reproduzir a resposta."));}
            });
            play();
        }));}catch(Exception e){initializing=false;fail("Síntese de voz indisponível.");}
    }
    private void play(){
        if(utterance==null||pending==null||!ready||closed)return;
        try{
            Set<Voice> voices=tts.getVoices();Voice selected=null;
            if(voices!=null)for(Voice v:voices){
                if(v==null||v.isNetworkConnectionRequired()||!"pt".equals(v.getLocale().getLanguage())||v.getFeatures()!=null&&v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED))continue;
                if(selected==null||"BR".equals(v.getLocale().getCountry())&&!"BR".equals(selected.getLocale().getCountry()))selected=v;
            }
            if(selected==null||tts.setVoice(selected)!=TextToSpeech.SUCCESS){fail("Baixe uma voz portuguesa offline nas configurações de texto para fala do Android.");return;}
            tts.setSpeechRate(rate);
            String text=pending;pending=null;
            if(tts.speak(text,TextToSpeech.QUEUE_FLUSH,null,utterance)!=TextToSpeech.SUCCESS)fail("Não foi possível iniciar o áudio.");
        }catch(Exception e){fail("Voz local indisponível. A resposta continua na tela.");}
    }
    private void fail(String message){if(utterance!=null)finish(utterance,"error",message);}
    private void finish(String id,String kind,String text){if(!id.equals(utterance)||closed)return;utterance=null;pending=null;events.send(id,kind,text);}
    void stopSpeech(){String old=utterance;utterance=null;pending=null;if(tts!=null&&ready)tts.stop();if(old!=null&&!closed)events.send(old,"cancel","");}
    void close(){stopSpeech();recognition=null;closed=true;if(tts!=null)tts.shutdown();tts=null;}
}
