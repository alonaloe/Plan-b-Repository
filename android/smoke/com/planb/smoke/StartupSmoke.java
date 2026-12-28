package com.planb.smoke;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.content.ComponentName;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import java.util.concurrent.Callable;
import java.util.concurrent.atomic.AtomicReference;

/** Runs inside the real Android app process, against the production APK signed with a disposable CI certificate. */
public final class StartupSmoke extends Instrumentation {
    private static final String PKG="com.planb.personal", NOTE="PB149-SMOKE-LOCAL", SECOND="PB149-SMOKE-SHARE";
    private String phase;
    @Override public void onCreate(Bundle args){super.onCreate(args);phase=args==null?"normal":args.getString("phase","normal");start();}
    private static void must(boolean ok,String text){if(!ok)throw new AssertionError(text);}
    private <T> T ui(Callable<T> call)throws Exception{
        AtomicReference<T> value=new AtomicReference<>();AtomicReference<Throwable> error=new AtomicReference<>();
        runOnMainSync(()->{try{value.set(call.call());}catch(Throwable e){error.set(e);}});
        if(error.get()!=null)throw new Exception(error.get());return value.get();
    }
    private Activity launch(Intent intent){
        intent.setComponent(new ComponentName(PKG,PKG+".MainActivity"));intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return startActivitySync(intent);
    }
    private Activity open(){return launch(new Intent(Intent.ACTION_MAIN));}
    private void close(Activity a)throws Exception{ui(()->{a.finish();return null;});waitForIdleSync();SystemClock.sleep(250);}
    private static View search(View v,String text,Class<?> type,boolean partial){
        if(type.isInstance(v)&&v instanceof TextView){String value=((TextView)v).getText().toString();if(partial?value.contains(text):value.equals(text))return v;}
        if(v instanceof ViewGroup){ViewGroup group=(ViewGroup)v;for(int i=0;i<group.getChildCount();i++){View r=search(group.getChildAt(i),text,type,partial);if(r!=null)return r;}}
        return null;
    }
    private static EditText editor(View v){
        if(v instanceof EditText)return (EditText)v;
        if(v instanceof ViewGroup){ViewGroup g=(ViewGroup)v;for(int i=0;i<g.getChildCount();i++){EditText e=editor(g.getChildAt(i));if(e!=null)return e;}}
        return null;
    }
    private View root(Activity a){return a.getWindow().getDecorView();}
    private boolean ready(Activity a)throws Exception{return ui(()->{View b=search(root(a),"Guardar no aparelho",Button.class,false);return b!=null&&b.isEnabled();});}
    private void waitFor(Callable<Boolean> test,String label)throws Exception{
        long until=SystemClock.elapsedRealtime()+20000;
        while(SystemClock.elapsedRealtime()<until){if(test.call())return;SystemClock.sleep(150);}
        throw new AssertionError("timeout: "+label);
    }
    private boolean has(Activity a,String text)throws Exception{return ui(()->search(root(a),text,TextView.class,true)!=null);}
    private void click(Activity a,String label)throws Exception{
        ui(()->{View v=search(root(a),label,Button.class,false);must(v!=null&&v.isEnabled(),"enabled "+label);must(v.performClick(),"click "+label);return null;});
    }
    private SharedPreferences prefs(){return getTargetContext().getSharedPreferences("private-vault",0);}
    private void save(Activity a,String text)throws Exception{
        ui(()->{EditText e=editor(root(a));must(e!=null,"editor");e.setText(text);return null;});click(a,"Guardar no aparelho");
        waitFor(()->has(a,text),"saved note");must(has(a,"Nota guardada"),"confirmed local save");
    }
    @Override public void onStart(){
        Bundle result=new Bundle();
        try{
            if("reopen".equals(phase)){
                Activity a=open();waitFor(()->ready(a),"reopen storage");
                must(has(a,NOTE)&&has(a,SECOND),"both notes persisted after process restart");
                String original=prefs().getString("data",null);
                must(original!=null&&!original.contains(NOTE)&&!original.contains(SECOND),"encrypted at rest");
                close(a);
                // Corrupt only synthetic CI state; prove failure is read-only and does not wipe.
                must(prefs().edit().putString("data","invalid-fixture").commit(),"corrupt fixture");
                Activity b=open();
                waitFor(()->has(b,"Armazenamento protegido indisponível"),"recoverable degraded startup");
                must(!ready(b),"writes disabled on failed storage");must("invalid-fixture".equals(prefs().getString("data",null)),"broken data preserved");
                must(prefs().edit().putString("data",original).commit(),"restore CI fixture");
                click(b,"Tentar novamente");waitFor(()->ready(b),"retry opens restored storage");
                must(has(b,NOTE)&&has(b,SECOND),"original data recovered");
                close(b);
                result.putString("stream","PASS: process restart, encrypted notes, corrupt storage preserved, manual retry restored data\n");
            }else{
                Activity a=open();waitFor(()->ready(a),"cold startup");
                must(has(a,"Sem computador vinculado"),"no PC required");
                must(has(a,"Abrir ChatGPT"),"ChatGPT entry visible");
                must(has(a,"Abrir Plan-B completo"),"shared workspace entry visible");
                must(has(a,"Abrir no Opera"),"explicit Opera entry visible");
                must(has(a,"Abrir no Chrome (alternativa)"),"explicit Chrome alternative visible");
                save(a,NOTE);
                String raw=prefs().getString("data",null);must(raw!=null&&!raw.contains(NOTE),"encrypted first save");
                close(a);
                // Launch directly with share while storage is loading, then explicitly save.
                Activity b=launch(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,SECOND));
                waitFor(()->ready(b),"share startup");
                waitFor(()->ui(()->editor(root(b)).getText().toString().equals(SECOND)),"shared draft");
                must(has(b,NOTE),"first note on reopened activity");
                must(!prefs().getString("data","").equals("")&&prefs().getString("data","").equals(raw),"share did not auto-save");
                click(b,"Guardar no aparelho");waitFor(()->has(b,SECOND),"second note");
                close(b);
                result.putString("stream","PASS: cold start offline, explicit save, encrypted storage, relaunch, reviewed share\n");
            }
            finish(Activity.RESULT_OK,result);
        }catch(Throwable e){result.putString("stream","FAIL: "+e.toString()+"\n");finish(Activity.RESULT_CANCELED,result);}
    }
}
