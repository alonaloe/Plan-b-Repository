package com.planb.smoke;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.content.ComponentName;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.Spinner;
import android.widget.TextView;
import android.webkit.WebView;
import android.app.AlertDialog;
import android.content.DialogInterface;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;
import java.io.File;
import java.util.Arrays;
import org.json.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.Callable;
import java.util.concurrent.atomic.AtomicReference;

/** Runs inside the real Android app process, against the production APK signed with a disposable CI certificate. */
public final class StartupSmoke extends Instrumentation {
    private static final String PKG="com.planb.personal", NOTE="PB150-SMOKE-LOCAL", SECOND="PB150-SMOKE-SHARE";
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
    private Activity openPanel(){
        Intent i=new Intent(Intent.ACTION_MAIN).setComponent(new ComponentName(PKG,PKG+".LocalWorkspaceActivity")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return startActivitySync(i);
    }
    private static WebView findWeb(View view){
        if(view instanceof WebView)return (WebView)view;
        if(view instanceof ViewGroup){ViewGroup g=(ViewGroup)view;for(int i=0;i<g.getChildCount();i++){WebView w=findWeb(g.getChildAt(i));if(w!=null)return w;}}
        return null;
    }
    private String js(Activity a,String script)throws Exception{
        CountDownLatch latch=new CountDownLatch(1);AtomicReference<String> result=new AtomicReference<>();
        ui(()->{WebView w=findWeb(root(a));must(w!=null,"local webview");w.evaluateJavascript(script,value->{result.set(value);latch.countDown();});return null;});
        must(latch.await(8,TimeUnit.SECONDS),"JS result");return result.get();
    }
    private void confirmDialog(Activity a,String label)throws Exception{
        java.lang.reflect.Field f=a.getClass().getDeclaredField("captureDialog");f.setAccessible(true);
        ui(()->{
            AlertDialog dialog=(AlertDialog)f.get(a);
            must(dialog!=null&&dialog.isShowing(),"capture confirmation visible; current URL "+findWeb(root(a)).getUrl());
            Button button=dialog.getButton(DialogInterface.BUTTON_POSITIVE);
            must(button!=null&&label.contentEquals(button.getText()),"matching confirmation button");
            must(button.performClick(),"confirm capture through actual dialog");
            return null;
        });
    }
    private Activity openBrowser(Activity panel)throws Exception{
        Instrumentation.ActivityMonitor monitor=addMonitor(PKG+".InternalBrowserActivity",null,false);
        click(panel,"Navegador");
        Activity b=waitForMonitorWithTimeout(monitor,15000);removeMonitor(monitor);must(b!=null,"browser is a Plan-B activity");return b;
    }
    private static View hinted(View v,String hint){
        if(v instanceof EditText&&hint.contentEquals(((EditText)v).getHint()))return v;
        if(v instanceof ViewGroup){ViewGroup g=(ViewGroup)v;for(int i=0;i<g.getChildCount();i++){View field=hinted(g.getChildAt(i),hint);if(field!=null)return field;}}
        return null;
    }
    private static Spinner spinner(View v){
        if(v instanceof Spinner)return (Spinner)v;
        if(v instanceof ViewGroup){ViewGroup g=(ViewGroup)v;for(int i=0;i<g.getChildCount();i++){Spinner result=spinner(g.getChildAt(i));if(result!=null)return result;}}
        return null;
    }
    private AlertDialog dialog(Activity a,String field)throws Exception{
        java.lang.reflect.Field f=a.getClass().getDeclaredField(field);f.setAccessible(true);
        return (AlertDialog)f.get(a);
    }
    private void checkFavorites(Activity browser,boolean reopen)throws Exception{
        click(browser,"Meus apps");must(has(browser,"Meus aplicativos"),"favorites visible");must(has(browser,"ChatGPT"),"ChatGPT default favorite");
        if(reopen){
            must(has(browser,"PB151 app"),"custom favorite survives process restart");
            click(browser,"Fechar aplicativos");return;
        }
        // Fresh emulator does not have Opera. Explicit preference must not redirect to Chrome.
        click(browser,"ChatGPT");
        ui(()->{
            AlertDialog d=dialog(browser,"providerDialog");must(d!=null&&d.isShowing(),"missing Opera has explicit fallback dialog");
            Button prepare=d.getButton(DialogInterface.BUTTON_NEUTRAL);
            must(prepare!=null&&"Preparar Opera".contentEquals(prepare.getText()),"missing Opera offers preparation");
            must(prepare.performClick(),"open preparation without download");return null;
        });
        checkOperaSetup(browser);
        click(browser,"Preparar Opera");checkOperaSetup(browser);
        click(browser,"Meus apps");click(browser,"+ Adicionar aplicativo");
        ui(()->{
            AlertDialog d=dialog(browser,"favoriteDialog");must(d!=null&&d.isShowing(),"favorite editor");
            View content=d.getWindow().getDecorView();
            EditText name=(EditText)hinted(content,"Nome do aplicativo"),url=(EditText)hinted(content,"Endereço HTTPS");
            must(name!=null&&url!=null&&spinner(content)!=null,"favorite editor fields");
            name.setText("PB151 app");url.setText("https://fixture.example/app?token=synthetic-sidebar-secret#fragment");spinner(content).setSelection(1);
            must(d.getButton(DialogInterface.BUTTON_POSITIVE).performClick(),"confirm favorite save");return null;
        });
        waitFor(()->has(browser,"PB151 app"),"custom favorite appears");
        String saved=getTargetContext().getSharedPreferences("browser-favorite-apps",0).getString("apps","");
        JSONArray apps=new JSONArray(saved);boolean match=false;
        for(int i=0;i<apps.length();i++){JSONObject app=apps.getJSONObject(i);if(app.getString("name").equals("PB151 app"))match=app.getString("url").equals("https://fixture.example/app")&&app.getString("engine").equals("internal");}
        must(match&&!saved.contains("synthetic-sidebar-secret"),"sanitized favorite and chosen engine");
        click(browser,"Fechar aplicativos");
    }
    private void checkOperaSetup(Activity browser)throws Exception{
        ui(()->{
            AlertDialog setup=dialog(browser,"setupDialog");must(setup!=null&&setup.isShowing(),"Opera preparation dialog visible");
            View content=setup.getWindow().getDecorView();
            must(search(content,"sem a Play Store",TextView.class,true)!=null,"official download without store explained");
            must(search(content,"não instalará nada automaticamente",TextView.class,true)!=null,"manual install explained");
            boolean direct=Build.VERSION.SDK_INT>=29&&Build.SUPPORTED_ABIS.length>0&&"arm64-v8a".equals(Build.SUPPORTED_ABIS[0]);
            Button action=setup.getButton(DialogInterface.BUTTON_POSITIVE);
            must(action!=null&&(direct?"Baixar APK oficial":"Site oficial").contentEquals(action.getText()),"device-appropriate official download path");
            must(setup.getButton(DialogInterface.BUTTON_NEGATIVE).performClick(),"close without download");return null;
        });
        must(!getTargetContext().getSharedPreferences("opera-setup",0).contains("downloadId"),"no download before explicit approval");
        PackageInfo info=getTargetContext().getPackageManager().getPackageInfo(PKG,PackageManager.GET_PERMISSIONS);
        must(info.requestedPermissions==null||!Arrays.asList(info.requestedPermissions).contains("android.permission.REQUEST_INSTALL_PACKAGES"),"no privileged installer permission");
    }
    private void checkBrowser(Activity panel)throws Exception{
        Activity b=openBrowser(panel);checkFavorites(b,false);
        String url="https://fixture.example/article?secret=synthetic-token#fragment";
        ui(()->{WebView w=findWeb(root(b));must(w!=null,"internal browser webview");w.stopLoading();w.loadDataWithBaseURL(url,"<html><title>Página fictícia</title><body>Fixture browser</body></html>","text/html","UTF-8",url);return null;});
        waitFor(()->"true".equals(js(b,"Boolean(document.body&&document.body.innerText.includes('Fixture browser'))")),"browser fixture");
        must("\"undefined\"".equals(js(b,"typeof PlanBLocal")),"browser has no local DB bridge");
        must(ui(()->url.equals(findWeb(root(b)).getUrl())),"fixture URL: "+ui(()->findWeb(root(b)).getUrl()));
        click(b,"Guardar página");confirmDialog(b,"Guardar e voltar");
        waitFor(()->"true".equals(js(panel,"Boolean(typeof PlanBLocal!=='undefined'&&JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.body==='https://fixture.example/article'))")),"confirmed page in central DB");
        must("true".equals(js(panel,"!JSON.stringify(JSON.parse(PlanBLocal.request('GET','/api/cards','')).data).includes('synthetic-token')")),"query secret not stored");
    }
    private void checkCorruptCore()throws Exception{
        File file=getTargetContext().getDatabasePath("plan-b-core.sqlite");must(file.isFile(),"core file exists");
        byte[] original=Files.readAllBytes(file.toPath()),invalid="PB150 synthetic not a sqlite file".getBytes(StandardCharsets.UTF_8);
        try{
            Files.write(file.toPath(),invalid);
            Activity a=openPanel();waitFor(()->has(a,"Banco local indisponível"),"corrupt SQLite degraded mode");
            must(Arrays.equals(invalid,Files.readAllBytes(file.toPath())),"corrupt SQLite bytes preserved");
            close(a);
        }finally{Files.write(file.toPath(),original);}
        Activity a=openPanel();waitFor(()->"true".equals(js(a,"Boolean(typeof PlanBLocal!=='undefined'&&JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.title==='PB150 core'))")),"restored SQLite opens");
        close(a);
    }
    private void checkPanel(boolean reopen)throws Exception{
        Activity a=openPanel();waitFor(()->"true".equals(js(a,"Boolean(document.body&&document.body.innerText.includes('Central')&&typeof PlanBLocal!=='undefined')")),"bundled React startup");
        if(!reopen){
            // Exercise the actual app-private database and transaction/backup guard.
            java.lang.reflect.Field f=a.getClass().getDeclaredField("store");f.setAccessible(true);Object store=f.get(a);
            java.lang.reflect.Method preview=store.getClass().getDeclaredMethod("preview",JSONObject.class),imp=store.getClass().getDeclaredMethod("importData",JSONObject.class);
            preview.setAccessible(true);imp.setAccessible(true);
            JSONObject backup=new JSONObject("{\"formato\":\"plan-b-backup-v2\",\"spaces\":[{\"id\":100,\"name\":\"Mapa migrado\",\"kind\":\"pessoal\"}],\"cards\":[{\"id\":101,\"spaceId\":100,\"type\":\"nota\",\"title\":\"PC migrado\",\"body\":\"Registro fictício\"}]}");
            must(((Integer)preview.invoke(store,backup))==2,"import preview");must(((Integer)imp.invoke(store,backup))==2,"atomic import");
            must("true".equals(js(a,"JSON.parse(PlanBLocal.request('GET','/api/cards/101','')).data.title==='PC migrado'")),"imported card");
            must("true".equals(js(a,"JSON.parse(PlanBLocal.request('POST','/api/cards',JSON.stringify({spaceId:100,type:'nota',title:'PB150 core',body:'Local SQLite'}))).status===200")),"create card offline");
            must("true".equals(js(a,"JSON.parse(PlanBLocal.request('POST','/api/nucleo-local/record',JSON.stringify({kind:'cards',permission:'consulta',data:{title:'blocked'}}))).status===403")),"assistant permission");
            try{imp.invoke(store,backup);throw new AssertionError("overwriting modified DB allowed");}catch(java.lang.reflect.InvocationTargetException expected){}
            must("true".equals(js(a,"JSON.parse(PlanBLocal.request('GET','/api/overview','')).data.recent.some(x=>x.title==='PB150 core')")),"overview same SQLite");
            must("true".equals(js(a,"(()=>{const x=JSON.parse(PlanBLocal.request('POST','/api/nucleo-local/record',JSON.stringify({kind:'cards',permission:'organizar',data:{spaceId:100,title:'Undo fixture'}}))); if(x.status!==200)return false; return JSON.parse(PlanBLocal.request('POST','/api/nucleo-local/undo',JSON.stringify({token:x.data.undoToken}))).status===200;})()")),"local assistant record and undo");
            checkBrowser(a);
        }else{
            must("true".equals(js(a,"JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.title==='PB150 core')")),"core SQLite survives restart");
            Activity b=openBrowser(a);checkFavorites(b,true);close(b);
        }
        close(a);
    }
    @Override public void onStart(){
        Bundle result=new Bundle();
        try{
            if("reopen".equals(phase)){
                checkPanel(true);
                checkCorruptCore();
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
                result.putString("stream","PASS: favorite app persists, SQLite core persists, corruption bytes preserved and recovered, process restart, encrypted notes, corrupt storage preserved, manual retry restored data\n");
            }else{
                checkPanel(false);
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
                result.putString("stream","PASS: Opera preparation dialog, no automatic download or installer permission, favorite app creation and URL sanitization, explicit Opera-unavailable fallback, bundled React, actual SQLite import and local card creation, assistant undo, isolated internal browser and confirmed sanitized page capture, denied destructive overwrite, cold start offline, explicit save, encrypted storage, relaunch, reviewed share\n");
            }
            finish(Activity.RESULT_OK,result);
        }catch(Throwable e){result.putString("stream","FAIL: "+e.toString()+"\n");finish(Activity.RESULT_CANCELED,result);}
    }
}
