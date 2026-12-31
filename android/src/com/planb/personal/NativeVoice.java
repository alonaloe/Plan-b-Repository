package com.planb.personal;

import android.app.Activity;
import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.SpeechRecognizer;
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
    static final int MICROPHONE_PERMISSION=125;
    private SpeechRecognizer recognizer;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private Runnable recognitionTimeout;
    private boolean waitingPermission;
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
        if(activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            waitingPermission=true;
            try{activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},MICROPHONE_PERMISSION);}
            catch(RuntimeException e){endRecognition(id,"error","Não foi possível solicitar acesso ao microfone.");}
            return;
        }
        beginRecognition(id);
    }
    void permissionResult(boolean granted){
        if(!waitingPermission||recognition==null||closed)return;
        waitingPermission=false;String id=recognition;
        if(!granted){endRecognition(id,"error","Microfone não autorizado. Permita nas configurações do Plan-B ou digite.");return;}
        beginRecognition(id);
    }
    private void beginRecognition(String id){
        if(closed||!id.equals(recognition))return;
        try{
            if(SpeechRecognizer.isRecognitionAvailable(activity))recognizer=SpeechRecognizer.createSpeechRecognizer(activity);
            else if(Build.VERSION.SDK_INT>=31&&SpeechRecognizer.isOnDeviceRecognitionAvailable(activity))recognizer=SpeechRecognizer.createOnDeviceSpeechRecognizer(activity);
            else {endRecognition(id,"error","Nenhum serviço de reconhecimento instalado. Configure o serviço de voz do Android ou use a digitação.");return;}
            SpeechRecognizer current=recognizer;
            current.setRecognitionListener(new RecognitionListener(){
                private boolean live(){return !closed&&recognizer==current&&id.equals(recognition);}
                @Override public void onReadyForSpeech(Bundle b){}
                @Override public void onBeginningOfSpeech(){}
                @Override public void onRmsChanged(float rms){}
                @Override public void onBufferReceived(byte[] bytes){}
                @Override public void onEndOfSpeech(){}
                @Override public void onPartialResults(Bundle b){}
                @Override public void onEvent(int type,Bundle b){}
                @Override public void onError(int code){if(live())endRecognition(id,"error",recognitionError(code));}
                @Override public void onResults(Bundle results){
                    if(!live())return;
                    ArrayList<String> list=results==null?null:results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String text=list==null||list.isEmpty()?"":list.get(0);
                    if(text==null||text.trim().isEmpty()){endRecognition(id,"error","Nenhuma fala reconhecida. Tente novamente.");return;}
                    if(text.length()>6000){endRecognition(id,"error","Fala longa demais. Tente em partes.");return;}
                    endRecognition(id,"result",text);
                }
            });
            Intent intent=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE,"pt-BR")
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1);
            recognitionTimeout=()->endRecognition(id,"error","O microfone não respondeu. Tente novamente.");
            handler.postDelayed(recognitionTimeout,45000);
            current.startListening(intent);
        }catch(RuntimeException e){endRecognition(id,"error","Serviço de reconhecimento indisponível. Confira a permissão, a rede e o serviço de voz do Android.");}
    }
    static String recognitionError(int code){
        switch(code){
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:return "Permita o microfone nas configurações do Plan-B.";
            case SpeechRecognizer.ERROR_AUDIO:return "Microfone indisponível. Confira o bloqueio de microfone e outros apps.";
            case SpeechRecognizer.ERROR_NETWORK:case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:case SpeechRecognizer.ERROR_SERVER:return "O serviço de voz não conseguiu se conectar. Confira a internet ou o reconhecimento offline do Android.";
            case SpeechRecognizer.ERROR_NO_MATCH:case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:return "Nenhuma fala reconhecida. Toque e fale novamente.";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:return "Português (Brasil) indisponível. Configure ou baixe o idioma no serviço de voz do Android.";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:return "Serviço de voz ocupado. Aguarde e tente novamente.";
            default:return "Falha no reconhecimento de voz. Tente novamente ou digite.";
        }
    }
    private void endRecognition(String id,String kind,String text){
        if(id==null||!id.equals(recognition))return;
        recognition=null;waitingPermission=false;
        if(recognitionTimeout!=null){handler.removeCallbacks(recognitionTimeout);recognitionTimeout=null;}
        SpeechRecognizer old=recognizer;recognizer=null;
        if(old!=null){try{old.cancel();}catch(RuntimeException ignored){}try{old.destroy();}catch(RuntimeException ignored){}}
        if(!closed)events.send(id,kind,text);
    }
    void cancelListen(String id){endRecognition(id,"cancel","");}
    void pause(){if(!waitingPermission)cancelListen(recognition);}
    void stopListening(){cancelListen(recognition);}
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
    void close(){stopSpeech();stopListening();closed=true;if(tts!=null)tts.shutdown();tts=null;}
}
