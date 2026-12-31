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
    private String phase,expectedVersion;
    @Override public void onCreate(Bundle args){super.onCreate(args);phase=args==null?"normal":args.getString("phase","normal");expectedVersion=args==null?null:args.getString("expectedVersion");start();}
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
        must(latch.await(15,TimeUnit.SECONDS),"JS result");return result.get();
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
        must(info.requestedPermissions!=null&&Arrays.asList(info.requestedPermissions).contains("android.permission.REQUEST_INSTALL_PACKAGES")&&!Arrays.asList(info.requestedPermissions).contains("android.permission.INSTALL_PACKAGES"),"user-confirmed install permission only");
    }
    private WebView pane(Activity browser,String field)throws Exception{
        java.lang.reflect.Field f=browser.getClass().getDeclaredField(field);f.setAccessible(true);return ui(()->(WebView)f.get(browser));
    }
    private String paneJs(WebView w,String script)throws Exception{
        CountDownLatch latch=new CountDownLatch(1);AtomicReference<String> result=new AtomicReference<>();
        ui(()->{w.evaluateJavascript(script,value->{result.set(value);latch.countDown();});return null;});
        must(latch.await(15,TimeUnit.SECONDS),"pane JS result");return result.get();
    }
    private boolean pausedPane(Activity a,WebView w)throws Exception{
        java.lang.reflect.Field f=a.getClass().getDeclaredField("pausedPanes");f.setAccessible(true);
        return ui(()->((java.util.Set<?>)f.get(a)).contains(w));
    }
    private void checkAttachmentPicker(Activity activity,WebView pane,boolean multiple,boolean malicious)throws Exception{
        AtomicReference<Intent> launched=new AtomicReference<>();
        CountDownLatch done=new CountDownLatch(1);
        AtomicReference<android.net.Uri[]> selected=new AtomicReference<>();
        Instrumentation.ActivityMonitor monitor=new Instrumentation.ActivityMonitor(){
            @Override public Instrumentation.ActivityResult onStartActivity(Intent intent){
                if(!Intent.ACTION_OPEN_DOCUMENT.equals(intent.getAction()))return null;
                launched.set(new Intent(intent));
                return malicious?new Instrumentation.ActivityResult(Activity.RESULT_OK,new Intent().setData(android.net.Uri.parse("file:///data/local/tmp/private.pdf"))):new Instrumentation.ActivityResult(Activity.RESULT_CANCELED,null);
            }
        };
        addMonitor(monitor);
        try{
            ui(()->{
                android.webkit.WebChromeClient.FileChooserParams params=new android.webkit.WebChromeClient.FileChooserParams(){
                    @Override public int getMode(){return multiple?MODE_OPEN_MULTIPLE:MODE_OPEN;}
                    @Override public String[] getAcceptTypes(){return new String[]{"image/*,application/pdf"};}
                    @Override public boolean isCaptureEnabled(){return false;}
                    @Override public CharSequence getTitle(){return null;}
                    @Override public String getFilenameHint(){return null;}
                    @Override public Intent createIntent(){throw new AssertionError("explicit SAF intent expected");}
                };
                must(pane.getWebChromeClient().onShowFileChooser(pane,uris->{selected.set(uris);done.countDown();},params),"native upload request handled");
                return null;
            });
            must(done.await(15,TimeUnit.SECONDS),"attachment callback resolves");
            Intent request=launched.get();
            must(request!=null&&request.hasCategory(Intent.CATEGORY_OPENABLE)&&"*/*".equals(request.getType()),"system document picker invoked");
            must(Arrays.equals(request.getStringArrayExtra(Intent.EXTRA_MIME_TYPES),new String[]{"image/*","application/pdf"}),"both image and PDF filters preserved");
            must(request.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE,false)==multiple,"selection cardinality preserved");
            must((request.getFlags()&Intent.FLAG_GRANT_READ_URI_PERMISSION)!=0&&(request.getFlags()&Intent.FLAG_GRANT_WRITE_URI_PERMISSION)==0,"read-only selection");
            must(selected.get()==null,"cancel or unsafe file URI returns null");
        }finally{removeMonitor(monitor);}
    }
    /** The offline emulator may still be finishing the initial HTTPS navigation.
     * Settle it before injecting locally generated HTML; retain the production clients.
     */
    private void settleInitialNavigation(WebView pane,String label)throws Exception{
        waitFor(()->ui(()->pane.getUrl()!=null&&pane.getProgress()==100),label+" initial navigation settled");
        ui(()->{pane.stopLoading();pane.getSettings().setBlockNetworkLoads(true);return null;});
        waitForIdleSync();
    }
    private void fixture(WebView pane,String url,String html,String predicate,String label)throws Exception{
        ui(()->{pane.stopLoading();pane.loadDataWithBaseURL(url,html,"text/html","UTF-8",url);return null;});
        try{waitFor(()->ui(()->url.equals(pane.getUrl())&&pane.getProgress()==100)&&"true".equals(paneJs(pane,predicate)),label);}
        catch(AssertionError failed){
            String actual=ui(()->String.valueOf(pane.getUrl())+" progress="+pane.getProgress());
            String dom=paneJs(pane,"JSON.stringify({href:location.href,ready:document.readyState,title:document.title,fixture:!!document.getElementById('draft')})");
            throw new AssertionError(label+" expected synthetic URL "+url+" actual "+actual+" DOM "+dom,failed);
        }
    }
    private void checkChatReuse(Activity panel)throws Exception{
        Activity b=openBrowser(panel);
        try{
            WebView initial=pane(b,"primary");
            settleInitialNavigation(initial,"chat reuse");
            String thread="https://chatgpt.com/c/12345678-1234-1234-1234-123456789abc";
            fixture(initial,thread,"<html><body><input id='draft' value=''><output id='chunks'>0</output></body></html>","Boolean(document.getElementById('draft'))","same-origin chat fixture ready");
            paneJs(initial,"document.getElementById('draft').value='resposta em andamento';window.pbChunks=0;window.pbTimer=setInterval(()=>{document.getElementById('chunks').textContent=++window.pbChunks},150);true");
            click(b,"Painel ChatGPT");
            must(pane(b,"chatPanel")==initial&&pane(b,"browser")==initial,"adoption reuses actual live WebView");
            WebView free=pane(b,"primary");must(free!=null&&free!=initial,"independent empty workspace");
            must(ui(()->free.getUrl()==null||"about:blank".equals(free.getUrl())),"no duplicate external navigation");
            click(b,"Página");must(pane(b,"browser")==free&&!pausedPane(b,initial),"hidden reused chat remains resumed");
            click(b,"Recuperar conexão");must(has(b,"Página livre · informe um endereço HTTPS"),"empty workspace recovery does not initiate second chat");
            click(b,"Painel ChatGPT");click(b,"Dividir");
            must(pane(b,"chatPanel")==initial&&ui(()->thread.equals(initial.getUrl())),"split preserves exact conversation");
            click(b,"Uma página");click(b,"Recuperar conexão");
            ui(()->{AlertDialog d=dialog(b,"recoveryDialog");must(d!=null&&d.isShowing(),"chat recovery confirmation");must(d.getButton(DialogInterface.BUTTON_NEGATIVE).performClick(),"await response without reload");return null;});
            waitFor(()->"true".equals(paneJs(initial,"window.pbChunks>=3")),"simulated streaming continues across switches");
            must("\"resposta em andamento\"".equals(paneJs(initial,"document.getElementById('draft').value")),"same draft and DOM preserved on panel changes and recovery cancel");
            paneJs(initial,"clearInterval(window.pbTimer);true");
            android.util.Log.i("PlanBSmoke","PASS: live ChatGPT WebView reused, no duplicate load, synthetic streaming continues, draft and exact thread preserved");
        }finally{close(b);}
    }
    private void checkBrowser(Activity panel)throws Exception{
        checkChatReuse(panel);
        Activity b=openBrowser(panel);checkFavorites(b,false);
        WebView main=pane(b,"primary");must(main!=null&&pane(b,"chatPanel")==null,"second WebView lazy by default");
        String mainUrl="https://fixture.example/work",url="https://fixture.example/article?secret=synthetic-token#fragment";
        settleInitialNavigation(main,"work pane");
        fixture(main,mainUrl,"<html><title>Trabalho</title><body><input id='draft' value='work fixture'></body></html>","Boolean(document.getElementById('draft'))","primary browser fixture and committed URL");
        paneJs(main,"document.getElementById('draft').value='in progress';true");
        checkAttachmentPicker(b,main,true,false);
        click(b,"Modo foco");must(has(b,"Mostrar controles")&&has(b,"Recuperar conexão"),"focus exit and recovery visible");
        must(ui(()->{View v=search(root(b),"Ir",Button.class,false);return v!=null&&!v.isShown();}),"focus hides navigation controls");
        must(!pausedPane(b,main),"focus keeps active pane resumed");
        click(b,"Mostrar controles");must(ui(()->search(root(b),"Ir",Button.class,false).isShown()),"focus restores controls");
        must("\"in progress\"".equals(paneJs(main,"document.getElementById('draft').value")),"focus preserves draft");
        click(b,"Painel ChatGPT");WebView chat=pane(b,"chatPanel");must(chat!=null&&chat!=main&&pane(b,"browser")==chat,"second pane distinct and active");must(pausedPane(b,main)&&!pausedPane(b,chat),"hidden pane paused and active resumed");
        settleInitialNavigation(chat,"second pane");
        fixture(chat,url,"<html><title>Página fictícia</title><body>Fixture browser<input id='draft' value='chat fixture'></body></html>","Boolean(document.body&&document.body.innerText.includes('Fixture browser'))","second pane fixture and committed URL");
        paneJs(chat,"document.getElementById('draft').value='chat in progress';true");
        checkAttachmentPicker(b,chat,false,true);
        android.util.Log.i("PlanBSmoke","PASS: both panes invoke photo/document selector, MIME filters, single/multiple, cancellation and unsafe URI rejection");
        for(WebView w:new WebView[]{main,chat}){
            must("\"undefined\"".equals(paneJs(w,"typeof PlanBLocal")),"neither pane has local DB bridge");
            must(ui(()->!w.getSettings().getAllowFileAccess()&&!w.getSettings().getAllowContentAccess()&&w.getSettings().getMixedContentMode()==android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW&&!w.getSettings().supportMultipleWindows()),"both panes enforce WebView policy");
        }
        click(b,"Página");must(pane(b,"browser")==main&&ui(()->main.getVisibility()==View.VISIBLE&&chat.getVisibility()==View.GONE),"single workspace pane");
        must(!pausedPane(b,chat),"hidden ChatGPT panel not explicitly paused");
        click(b,"Recuperar conexão");ui(()->{
            AlertDialog d=dialog(b,"recoveryDialog");must(d!=null&&d.isShowing(),"recovery confirmation shown");
            Button wait=d.getButton(DialogInterface.BUTTON_NEGATIVE);must("Aguardar".contentEquals(wait.getText())&&wait.performClick(),"cancel recovery");
            return null;
        });
        must("\"in progress\"".equals(paneJs(main,"document.getElementById('draft').value")),"cancel recovery preserves page draft");
        // AlertDialog button dispatch is asynchronous. Keep the synthetic changed
        // destination until the actual click listener has completed.
        click(b,"Recuperar conexão");
        java.lang.reflect.Field recoveryPages=b.getClass().getDeclaredField("lastSafePage");
        recoveryPages.setAccessible(true);
        @SuppressWarnings("unchecked") java.util.Map<WebView,String> pendingPages=(java.util.Map<WebView,String>)recoveryPages.get(b);
        String previousPage=ui(()->pendingPages.put(main,"https://fixture.example/changed"));
        try{
            ui(()->{
                AlertDialog d=dialog(b,"recoveryDialog");
                must(d!=null&&d.isShowing(),"stale recovery confirmation");
                must(d.getButton(DialogInterface.BUTTON_POSITIVE).performClick(),"confirm stale recovery");
                return null;
            });
            waitFor(()->has(b,"A página mudou enquanto você aguardava"),"stale recovery refused");
        }finally{ui(()->{if(previousPage==null)pendingPages.remove(main);else pendingPages.put(main,previousPage);return null;});}
        must("\"in progress\"".equals(paneJs(main,"document.getElementById('draft').value")),"work draft persists in memory");
        click(b,"Dividir");must(ui(()->main.getVisibility()==View.VISIBLE&&chat.getVisibility()==View.VISIBLE),"split displays both webviews");must(!pausedPane(b,main)&&!pausedPane(b,chat),"split resumes both");
        click(b,"Painel ChatGPT");must(pane(b,"browser")==chat,"chat pane selected in split");
        must("\"chat in progress\"".equals(paneJs(chat,"document.getElementById('draft').value")),"chat draft persists in memory");
        waitFor(()->ui(()->url.equals(chat.getUrl())&&mainUrl.equals(main.getUrl())),"independent committed URLs in split");
        ui(()->{EditText e=(EditText)hinted(root(b),"Endereço HTTPS");must(e!=null,"address field");e.setText("https://PLANB.LOCAL./api/cards");return null;});
        click(b,"Ir");must(has(b,"Informe um endereço HTTPS válido"),"reserved local origin rejected");must(ui(()->url.equals(chat.getUrl())),"blocked navigation unchanged");
        click(b,"Uma página");must(ui(()->chat.getVisibility()==View.VISIBLE&&main.getVisibility()==View.GONE),"collapse keeps selected pane");must(pausedPane(b,main)&&!pausedPane(b,chat),"collapse pauses only hidden pane");
        // A ChatGPT conversation opened in the primary pane is also kept resumed.
        String thread="https://chatgpt.com/c/12345678-1234-1234-1234-123456789abc";
        click(b,"Página");
        ui(()->{main.stopLoading();main.loadDataWithBaseURL(thread,"<html><body><input id='draft' value='stream fixture'></body></html>","text/html","UTF-8",thread);return null;});
        waitFor(()->"true".equals(paneJs(main,"Boolean(document.getElementById('draft'))"))&&ui(()->thread.equals(main.getUrl())),"ChatGPT primary conversation fixture");
        click(b,"Painel ChatGPT");
        must(!pausedPane(b,main),"hidden primary ChatGPT conversation not explicitly paused");
        must("\"stream fixture\"".equals(paneJs(main,"document.getElementById('draft').value")),"primary conversation draft preserved");
        click(b,"Liberar página");must(has(b,"Nenhuma página comum para liberar"),"protected primary chat cannot be released");
        must(pane(b,"primary")==main,"protected primary WebView retained");
        click(b,"Página");
        ui(()->{main.stopLoading();main.loadDataWithBaseURL(mainUrl,"<html><body><input id='draft' value='work preserved'></body></html>","text/html","UTF-8",mainUrl);return null;});
        waitFor(()->ui(()->mainUrl.equals(main.getUrl()))&&"true".equals(paneJs(main,"Boolean(document.getElementById('draft'))")),"ordinary work page ready");
        click(b,"Painel ChatGPT");click(b,"Liberar página");
        ui(()->{AlertDialog d=dialog(b,"releasePageDialog");must(d!=null&&d.isShowing(),"release preview");must(d.getButton(DialogInterface.BUTTON_NEGATIVE).performClick(),"cancel release");return null;});
        must(pane(b,"primary")==main&&"\"work preserved\"".equals(paneJs(main,"document.getElementById('draft').value")),"cancel preserves work");
        click(b,"Liberar página");
        ui(()->{AlertDialog d=dialog(b,"releasePageDialog");must(d!=null&&d.isShowing(),"release confirmation");must(d.getButton(DialogInterface.BUTTON_POSITIVE).performClick(),"confirm release");return null;});
        WebView blank=pane(b,"primary");must(blank!=main&&pane(b,"chatPanel")==chat&&pane(b,"browser")==chat,"only ordinary work replaced");
        must(ui(()->blank.getUrl()==null||"about:blank".equals(blank.getUrl())),"no external page loaded by release");
        must("\"chat in progress\"".equals(paneJs(chat,"document.getElementById('draft').value")),"release retains live chat draft");
        // Capture must use active pane, not the first WebView in the tree.
        click(b,"Guardar página");confirmDialog(b,"Guardar e voltar");
        waitFor(()->"true".equals(js(panel,"Boolean(typeof PlanBLocal!=='undefined'&&JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.body==='https://fixture.example/article'))")),"active pane confirmed page in central DB");
        must("true".equals(js(panel,"!JSON.stringify(JSON.parse(PlanBLocal.request('GET','/api/cards','')).data).includes('synthetic-token')")),"query secret not stored");
        android.util.Log.i("PlanBSmoke","PASS: browser focus, explicit recovery cancellation, streaming continuity, multitasking, independent drafts, split and collapse, both panes isolated, active pane capture");
    }
    private void favoriteResult(Activity panel,int request,File file)throws Exception{
        java.lang.reflect.Method m=panel.getClass().getDeclaredMethod("onActivityResult",int.class,int.class,Intent.class);m.setAccessible(true);
        ui(()->{m.invoke(panel,request,Activity.RESULT_OK,new Intent().setData(android.net.Uri.fromFile(file)));return null;});
    }
    private void waitFavoriteBackupDialog(Activity panel)throws Exception{
        waitFor(()->ui(()->{AlertDialog d=dialog(panel,"favoriteBackupDialog");return d!=null&&d.isShowing();}),"favorite backup preview");
    }
    private void answerFavoriteBackup(Activity panel,boolean confirm)throws Exception{
        ui(()->{AlertDialog d=dialog(panel,"favoriteBackupDialog");must(d!=null&&d.isShowing(),"preview visible");
            must(d.getButton(confirm?DialogInterface.BUTTON_POSITIVE:DialogInterface.BUTTON_NEGATIVE).performClick(),"answer real favorite preview");return null;});
    }
    private static JSONObject fixtureFavorite(String id,String name,String url,String engine)throws Exception{
        return new JSONObject().put("id",id).put("name",name).put("url",url).put("engine",engine);
    }
    private void checkFavoriteBackup(Activity panel)throws Exception{
        SharedPreferences fp=getTargetContext().getSharedPreferences("browser-favorite-apps",0);
        String original=fp.getString("apps",null);must(original!=null,"existing favorites fixture");
        File exported=new File(getTargetContext().getCacheDir(),"pb153-export.json"),incoming=new File(getTargetContext().getCacheDir(),"pb153-import.json");
        try{
            favoriteResult(panel,124,exported);waitFor(()->has(panel,"Favoritos exportados"),"native favorite export");
            JSONObject backup=new JSONObject(new String(Files.readAllBytes(exported.toPath()),StandardCharsets.UTF_8));
            must(backup.length()==2&&"plan-b-favoritos-v1".equals(backup.getString("formato")),"scoped backup format");
            must(backup.getJSONArray("apps").toString().equals(new JSONArray(original).toString()),"all existing favorites and engines exported exactly");
            must(!backup.toString().contains("synthetic-sidebar-secret"),"query secret excluded");
            JSONArray apps=new JSONArray(original);
            apps.getJSONObject(0).put("name","conflicting remote name");
            apps.put(fixtureFavorite("pb153-import","PB153 backup","https://backup.example/","chrome"));
            backup.put("apps",apps);Files.write(incoming.toPath(),backup.toString().getBytes(StandardCharsets.UTF_8));
            favoriteResult(panel,123,incoming);waitFavoriteBackupDialog(panel);
            must(ui(()->search(dialog(panel,"favoriteBackupDialog").getWindow().getDecorView(),"1 novos atalhos",TextView.class,true)!=null),"merge preview counts");
            answerFavoriteBackup(panel,false);must(original.equals(fp.getString("apps",null)),"cancel leaves favorites unchanged");
            favoriteResult(panel,123,incoming);waitFavoriteBackupDialog(panel);answerFavoriteBackup(panel,true);
            waitFor(()->has(panel,"1 importados"),"merge confirmed");
            String merged=fp.getString("apps",null);JSONArray after=new JSONArray(merged);must(after.length()==apps.length(),"one new favorite");
            must(after.getJSONObject(0).getString("name").equals(new JSONArray(original).getJSONObject(0).getString("name")),"local conflict preserved");
            must("chrome".equals(after.getJSONObject(after.length()-1).getString("engine")),"preferred engine restored");
            favoriteResult(panel,123,incoming);waitFavoriteBackupDialog(panel);answerFavoriteBackup(panel,true);
            waitFor(()->has(panel,"0 importados"),"idempotent retry");must(merged.equals(fp.getString("apps",null)),"no duplicates");
            // A distinct writer changes the list after preview; stale confirmation must do nothing.
            JSONArray stale=new JSONArray(merged);stale.put(fixtureFavorite("pb153-race","Race fixture","https://race.example/","opera"));backup.put("apps",stale);
            Files.write(incoming.toPath(),backup.toString().getBytes(StandardCharsets.UTF_8));favoriteResult(panel,123,incoming);waitFavoriteBackupDialog(panel);
            JSONArray changed=new JSONArray(merged);changed.getJSONObject(0).put("name","Local edit during preview");
            must(fp.edit().putString("apps",changed.toString()).commit(),"simulate edit");answerFavoriteBackup(panel,true);
            waitFor(()->has(panel,"Restauração não concluída"),"stale confirmation denied");
            must(changed.toString().equals(fp.getString("apps",null)),"concurrent edit preserved");
            must(fp.edit().putString("apps",merged).commit(),"restore fixture");
            // Reject a URL that would leak a query token; no write and no navigation.
            stale.getJSONObject(stale.length()-1).put("url","https://race.example/?secret=fixture");
            Files.write(incoming.toPath(),backup.toString().getBytes(StandardCharsets.UTF_8));favoriteResult(panel,123,incoming);
            waitFor(()->has(panel,"Backup de favoritos inválido"),"unsafe backup denied");must(merged.equals(fp.getString("apps",null)),"invalid backup no writes");
            // Duplicate IDs/URLs and over-capacity sets must be rejected before any write.
            Class<?> favoritesClass=Class.forName(PKG+".FavoriteApps");
            java.lang.reflect.Constructor<?> constructor=favoritesClass.getDeclaredConstructor(android.content.Context.class);constructor.setAccessible(true);
            Object favorites=constructor.newInstance(getTargetContext());
            java.lang.reflect.Method preview=favoritesClass.getDeclaredMethod("previewBackup",JSONObject.class);preview.setAccessible(true);
            JSONArray duplicate=new JSONArray(merged);duplicate.put(duplicate.getJSONObject(0));
            try{preview.invoke(favorites,new JSONObject().put("formato","plan-b-favoritos-v1").put("apps",duplicate));throw new AssertionError("duplicate backup accepted");}
            catch(java.lang.reflect.InvocationTargetException expected){}
            JSONArray tooMany=new JSONArray();for(int i=0;i<32;i++)tooMany.put(fixtureFavorite("pb153-limit-"+i,"Limit "+i,"https://limit.example/"+i,"opera"));
            try{preview.invoke(favorites,new JSONObject().put("formato","plan-b-favoritos-v1").put("apps",tooMany));throw new AssertionError("over-limit merge accepted");}
            catch(java.lang.reflect.InvocationTargetException expected){}
            must(merged.equals(fp.getString("apps",null)),"duplicate and overflow leave data unchanged");
            // Simulate a new phone without personalized favorites; exact restoration of the backed-up list.
            must(fp.edit().remove("apps").commit(),"pristine CI fixture");
            JSONObject exact=new JSONObject().put("formato","plan-b-favoritos-v1").put("apps",new JSONArray(merged));
            Files.write(incoming.toPath(),exact.toString().getBytes(StandardCharsets.UTF_8));favoriteResult(panel,123,incoming);waitFavoriteBackupDialog(panel);
            must(ui(()->search(dialog(panel,"favoriteBackupDialog").getWindow().getDecorView(),"fábrica",TextView.class,true)!=null),"pristine restore preview");
            answerFavoriteBackup(panel,true);waitFor(()->has(panel,"Favoritos restaurados"),"restore on clean device");
            must(merged.equals(fp.getString("apps",null)),"round-trip preserves all favorites");
            must("true".equals(js(panel,"JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.title==='PB150 core')")),"SQLite unchanged by browser restore");
        }finally{exported.delete();incoming.delete();}
    }
    private Activity openPairing(Activity panel)throws Exception{
        Instrumentation.ActivityMonitor monitor=addMonitor(PKG+".DevicePairingActivity",null,false);
        click(panel,"Dispositivos");Activity a=waitForMonitorWithTimeout(monitor,15000);removeMonitor(monitor);
        must(a!=null,"separate device pairing activity");waitFor(()->has(a,"Impressão digital deste aparelho"),"Android Keystore identity");return a;
    }
    private Object pairing()throws Exception{
        Class<?> c=Class.forName(PKG+".DevicePairing");java.lang.reflect.Constructor<?> ctor=c.getDeclaredConstructor(android.content.Context.class);ctor.setAccessible(true);return ctor.newInstance(getTargetContext());
    }
    private Object pairingCall(Object p,String method,Class<?>[] types,Object... args)throws Exception{
        java.lang.reflect.Method m=p.getClass().getDeclaredMethod(method,types);m.setAccessible(true);return m.invoke(p,args);
    }
    private static String b64(byte[] bytes){return java.util.Base64.getEncoder().encodeToString(bytes);}
    private static String sign(java.security.PrivateKey key,String payload)throws Exception{
        java.security.Signature s=java.security.Signature.getInstance("SHA256withECDSA");s.initSign(key);s.update(payload.getBytes(StandardCharsets.UTF_8));return b64(s.sign());
    }
    private static String fingerprint(java.security.PublicKey key)throws Exception{
        StringBuilder s=new StringBuilder();for(byte b:java.security.MessageDigest.getInstance("SHA-256").digest(key.getEncoded()))s.append(String.format(java.util.Locale.ROOT,"%02x",b&255));return s.toString();
    }
    private JSONObject signedResponse(JSONObject invite,java.security.KeyPair key,String name)throws Exception{
        String hub=invite.getString("hub"),nonce=invite.getString("nonce"),pub=b64(key.getPublic().getEncoded());long expires=invite.getLong("expires");
        String data="plan-b-pair-response-v1\n"+hub+"\n"+nonce+"\n"+expires+"\n"+pub+"\n"+b64(name.getBytes(StandardCharsets.UTF_8));
        return new JSONObject().put("format","plan-b-pair-response-v1").put("hub",hub).put("nonce",nonce).put("expires",expires).put("key",pub).put("name",name).put("signature",sign(key.getPrivate(),data));
    }
    private void pairingResult(Activity a,int code,File file)throws Exception{
        java.lang.reflect.Method m=a.getClass().getDeclaredMethod("onActivityResult",int.class,int.class,Intent.class);m.setAccessible(true);
        ui(()->{m.invoke(a,code,Activity.RESULT_OK,new Intent().setData(android.net.Uri.fromFile(file)));return null;});
    }
    private void mustReject(Object p,String method,Class<?>[] types,Object... args)throws Exception{
        try{pairingCall(p,method,types,args);throw new AssertionError("accepted invalid pairing: "+method);}
        catch(java.lang.reflect.InvocationTargetException expected){}
    }
    private java.security.KeyPair probeKey(String alias,boolean create)throws Exception{
        java.security.KeyStore ks=java.security.KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(create){if(ks.containsAlias(alias))ks.deleteEntry(alias);
            java.security.KeyPairGenerator g=java.security.KeyPairGenerator.getInstance("EC","AndroidKeyStore");
            g.initialize(new android.security.keystore.KeyGenParameterSpec.Builder(alias,android.security.keystore.KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(new java.security.spec.ECGenParameterSpec("secp256r1")).setDigests(android.security.keystore.KeyProperties.DIGEST_SHA256).build());
            return g.generateKeyPair();}
        return new java.security.KeyPair(ks.getCertificate(alias).getPublicKey(),(java.security.PrivateKey)ks.getKey(alias,null));
    }
    private Object probeMaterial(String alias)throws Exception{
        java.security.KeyStore ks=java.security.KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        Class<?> type=Class.forName(PKG+".AuthenticatedLink");
        java.lang.reflect.Method c=type.getDeclaredMethod("material",java.security.PrivateKey.class,java.security.cert.X509Certificate.class);c.setAccessible(true);
        return c.invoke(null,ks.getKey(alias,null),ks.getCertificate(alias));
    }
    private void probe(Object material,java.net.InetAddress addr,int port,String pin,boolean accepted)throws Exception{
        Class<?> type=Class.forName(PKG+".AuthenticatedLink$Probe");
        java.lang.reflect.Constructor<?> c=type.getDeclaredConstructor(material.getClass(),java.net.InetAddress.class,int.class,String.class);c.setAccessible(true);
        Object probe=c.newInstance(material,addr,port,pin);
        try{pairingCall(probe,"run",new Class<?>[0]);must(accepted,"unexpectedly accepted TLS probe");}
        catch(java.lang.reflect.InvocationTargetException e){if(accepted)throw new Exception("authorized TLS probe failed",e.getCause());}
        finally{((java.io.Closeable)probe).close();}
    }
    private void checkBackupLink(Activity pairingScreen,Object p,Object hubMaterial,Object client,java.net.InetAddress loop,String hub,String peer)throws Exception{
        Class<?> portable=Class.forName(PKG+".PortableBackup"),serverType=Class.forName(PKG+".AuthenticatedLink$BackupServer"),
            receiveType=Class.forName(PKG+".AuthenticatedLink$BackupReceive"),sinkType=Class.forName(PKG+".AuthenticatedLink$BackupSink");
        char[] password="synthetic wireless backup".toCharArray();
        byte[] packed=(byte[])archiveMethod(portable,"seal",byte[].class,char[].class).invoke(null,new byte[]{9,8,7},password);
        Arrays.fill(password,'\0');
        java.lang.reflect.Constructor<?> sc=serverType.getDeclaredConstructor(hubMaterial.getClass(),p.getClass(),java.net.InetAddress.class,String.class,byte[].class),
            rc=receiveType.getDeclaredConstructor(client.getClass(),java.net.InetAddress.class,int.class,String.class);
        sc.setAccessible(true);rc.setAccessible(true);
        Object server=sc.newInstance(hubMaterial,p,loop,peer,packed);
        File dest=File.createTempFile("pb-backup-received",".pbbak",getTargetContext().getCacheDir());AtomicReference<Integer> writes=new AtomicReference<>(0);
        Object sink=java.lang.reflect.Proxy.newProxyInstance(sinkType.getClassLoader(),new Class<?>[]{sinkType},(proxy,method,args)->{
            if(!method.getName().equals("saveVerified"))throw new UnsupportedOperationException();
            byte[] received=(byte[])args[0];must(Arrays.equals(received,packed),"TLS protected bytes exact");
            Files.write(dest.toPath(),received);must(Arrays.equals(Files.readAllBytes(dest.toPath()),packed),"destination readback exact");writes.set(writes.get()+1);return null;
        });
        try{
            int port=(Integer)pairingCall(server,"port",new Class<?>[0]);
            String wrong=(hub.startsWith("0")?"1":"0")+hub.substring(1);Object bad=rc.newInstance(client,loop,port,wrong);
            try{pairingCall(bad,"run",new Class<?>[]{sinkType},sink);throw new AssertionError("wrong pin transferred backup");}catch(java.lang.reflect.InvocationTargetException expected){}finally{((java.io.Closeable)bad).close();}
            Object unknown=probeMaterial("pb155-ci-untrusted"),badPeer=rc.newInstance(unknown,loop,port,hub);
            try{pairingCall(badPeer,"run",new Class<?>[]{sinkType},sink);throw new AssertionError("unapproved peer transferred backup");}catch(java.lang.reflect.InvocationTargetException expected){}finally{((java.io.Closeable)badPeer).close();}
            must(writes.get()==0,"no file written by unauthorized attempts");
            Object receive=rc.newInstance(client,loop,port,hub);
            try{pairingCall(receive,"run",new Class<?>[]{sinkType},sink);}finally{((java.io.Closeable)receive).close();}
            waitFor(()->(Boolean)pairingCall(server,"confirmed",new Class<?>[0]),"receiver acknowledgement after exact readback");
            waitFor(()->!(Boolean)pairingCall(server,"running",new Class<?>[0]),"one-shot transfer listener closes");
            must(writes.get()==1,"exactly one confirmed file");
            Object again=rc.newInstance(client,loop,port,hub);
            try{pairingCall(again,"run",new Class<?>[]{sinkType},sink);throw new AssertionError("second transfer unexpectedly allowed");}catch(java.lang.reflect.InvocationTargetException expected){}finally{((java.io.Closeable)again).close();}
            Object failedServer=sc.newInstance(hubMaterial,p,loop,peer,packed);
            int failedPort=(Integer)pairingCall(failedServer,"port",new Class<?>[0]);
            Object failedReceive=rc.newInstance(client,loop,failedPort,hub);
            Object badSink=java.lang.reflect.Proxy.newProxyInstance(sinkType.getClassLoader(),new Class<?>[]{sinkType},(proxy,method,args)->{throw new java.io.IOException("synthetic destination failure");});
            try{
                try{pairingCall(failedReceive,"run",new Class<?>[]{sinkType},badSink);throw new AssertionError("failed destination acknowledged");}catch(java.lang.reflect.InvocationTargetException expected){}
                waitFor(()->!(Boolean)pairingCall(failedServer,"running",new Class<?>[0]),"failed sink closes one-shot listener");
                must(!(Boolean)pairingCall(failedServer,"confirmed",new Class<?>[0]),"no success without verified destination");
            }finally{((java.io.Closeable)failedReceive).close();((java.io.Closeable)failedServer).close();}
        }finally{((java.io.Closeable)server).close();dest.delete();Arrays.fill(packed,(byte)0);}
        Instrumentation.ActivityMonitor m=addMonitor(PKG+".BackupTransferActivity",null,false);
        click(pairingScreen,"Transferir backup protegido");Activity screen=waitForMonitorWithTimeout(m,15000);removeMonitor(m);
        must(screen!=null&&has(screen,"Nenhuma transferência iniciada."),"backup transfer idle by default");close(screen);
        android.util.Log.i("PlanBSmoke","PASS: mutual TLS protected backup transfer, wrong pin, unapproved peer, exact readback, one-shot acknowledgement, idle screen");
    }
    private void checkAuthLink(Activity pairingScreen,Object p,String hub,boolean revoke,String peer)throws Exception{
        Class<?> auth=Class.forName(PKG+".AuthenticatedLink");
        java.lang.reflect.Method parse=auth.getDeclaredMethod("parseAddress",String.class);parse.setAccessible(true);
        for(String bad:new String[]{"0.0.0.0","8.8.8.8","example.org","192.168.001.2","::1","100.64.1.2"}){
            try{parse.invoke(null,bad);throw new AssertionError("accepted invalid bind address");}catch(java.lang.reflect.InvocationTargetException expected){}
        }
        java.net.InetAddress loop=(java.net.InetAddress)parse.invoke(null,"127.0.0.1");
        Object hubMaterial=pairingCall(p,"tlsMaterial",new Class<?>[0]),client=probeMaterial("pb155-ci-client");
        Class<?> serverClass=Class.forName(PKG+".AuthenticatedLink$Server");
        java.lang.reflect.Constructor<?> c=serverClass.getDeclaredConstructor(hubMaterial.getClass(),p.getClass(),java.net.InetAddress.class);c.setAccessible(true);
        Object server=c.newInstance(hubMaterial,p,loop);
        int port=(Integer)pairingCall(server,"port",new Class<?>[0]);
        try{
            probe(client,loop,port,hub,true);
            if(revoke){
                pairingCall(p,"revoke",new Class<?>[]{String.class},peer);probe(client,loop,port,hub,false);
                must(((JSONObject)pairingCall(p,"status",new Class<?>[0])).getJSONArray("peers").length()==0,"revocation removes trust");
            }else{
                String wrong=(hub.startsWith("0")?"1":"0")+hub.substring(1);probe(client,loop,port,wrong,false);
                probeKey("pb155-ci-untrusted",true);Object unknown=probeMaterial("pb155-ci-untrusted");probe(unknown,loop,port,hub,false);
                // A delegated certificate signed by an untrusted root cannot borrow the approved root.
                java.lang.reflect.Field chain=client.getClass().getDeclaredField("chain"),key=unknown.getClass().getDeclaredField("key");
                chain.setAccessible(true);key.setAccessible(true);
                java.security.cert.X509Certificate[] goodChain=(java.security.cert.X509Certificate[])chain.get(client),badChain=(java.security.cert.X509Certificate[])chain.get(unknown);
                java.lang.reflect.Constructor<?> materialCtor=client.getClass().getDeclaredConstructor(java.security.PrivateKey.class,java.security.cert.X509Certificate[].class);materialCtor.setAccessible(true);
                Object forged=materialCtor.newInstance(key.get(unknown),new java.security.cert.X509Certificate[]{badChain[0],goodChain[1]});
                probe(forged,loop,port,hub,false);
            }
            must((Integer)pairingCall(server,"successes",new Class<?>[0])==1,"only authenticated probe succeeds");
        }finally{((java.io.Closeable)server).close();}
        must(!(Boolean)pairingCall(server,"running",new Class<?>[0]),"listener stopped");
        probe(client,loop,port,hub,false);
        if(!revoke){
            Instrumentation.ActivityMonitor m=addMonitor(PKG+".ConnectionTestActivity",null,false);
            click(pairingScreen,"Teste de conexão (TLS)");Activity a=waitForMonitorWithTimeout(m,15000);removeMonitor(m);
            must(a!=null&&has(a,"Nenhuma conexão iniciada."),"connection screen idle by default");close(a);
            checkBackupLink(pairingScreen,p,hubMaterial,client,loop,hub,peer);
        }
        android.util.Log.i("PlanBSmoke","PASS: mutual TLS probe, "+(revoke?"revoked peer refused":"unapproved peer and wrong pin refused")+", listener closed");
    }
    private void checkPairing(Activity panel,boolean reopen)throws Exception{
        Activity a=openPairing(panel);Object p=pairing();Class<?>[] none=new Class<?>[0],json={JSONObject.class};
        JSONObject initial=(JSONObject)pairingCall(p,"status",none);
        SharedPreferences fixture=getTargetContext().getSharedPreferences("pb154-smoke",0);
        if(reopen){
            must(initial.getString("hub").equals(fixture.getString("hub","")),"identity persists after restart");
            JSONArray peers=initial.getJSONArray("peers");must(peers.length()==1&&peers.getJSONObject(0).getString("id").equals(fixture.getString("peer","")),"authorized client persists");
            must(has(a,"PB154 client"),"authorized client visible");
            checkAuthLink(a,p,initial.getString("hub"),true,fixture.getString("peer",""));
            close(a);return;
        }
        must(initial.getJSONArray("peers").length()==0,"fresh device list");
        File inviteFile=new File(getTargetContext().getCacheDir(),"pb154-invite.json"),responseFile=new File(getTargetContext().getCacheDir(),"pb154-response.json");
        try{
            pairingResult(a,201,inviteFile);waitFor(()->has(a,"Convite exportado"),"signed invitation exported");
            JSONObject invite=new JSONObject(new String(Files.readAllBytes(inviteFile.toPath()),StandardCharsets.UTF_8));
            must(invite.getString("hub").equals(initial.getString("hub")),"invitation bound to identity");
            java.security.PublicKey hubKey=java.security.KeyFactory.getInstance("EC").generatePublic(new java.security.spec.X509EncodedKeySpec(java.util.Base64.getDecoder().decode(invite.getString("key"))));
            must(fingerprint(hubKey).equals(invite.getString("hub")),"hub fingerprint");
            java.security.Signature verifier=java.security.Signature.getInstance("SHA256withECDSA");verifier.initVerify(hubKey);
            verifier.update(("plan-b-pair-invite-v1\n"+invite.getString("hub")+"\n"+invite.getString("key")+"\n"+invite.getString("nonce")+"\n"+invite.getLong("expires")).getBytes(StandardCharsets.UTF_8));
            must(verifier.verify(java.util.Base64.getDecoder().decode(invite.getString("signature"))),"Android Keystore invitation signature valid");
            mustReject(p,"respond",new Class<?>[]{JSONObject.class,String.class},invite,"Self");
            java.security.KeyPairGenerator gen=java.security.KeyPairGenerator.getInstance("EC");gen.initialize(new java.security.spec.ECGenParameterSpec("secp256r1"));
            java.security.KeyPair otherHub=gen.generateKeyPair();
            String otherId=fingerprint(otherHub.getPublic()),otherKey=b64(otherHub.getPublic().getEncoded());
            byte[] otherNonce=new byte[32];new java.security.SecureRandom().nextBytes(otherNonce);
            String otherChallenge=b64(otherNonce);long otherExpiry=System.currentTimeMillis()+300000L;
            String invitePayload="plan-b-pair-invite-v1\n"+otherId+"\n"+otherKey+"\n"+otherChallenge+"\n"+otherExpiry;
            JSONObject otherInvite=new JSONObject().put("format","plan-b-pair-invite-v1").put("hub",otherId).put("key",otherKey).put("nonce",otherChallenge).put("expires",otherExpiry).put("signature",sign(otherHub.getPrivate(),invitePayload));
            JSONObject ownResponse=(JSONObject)pairingCall(p,"respond",new Class<?>[]{JSONObject.class,String.class},otherInvite,"Other Android");
            must(ownResponse.getString("hub").equals(otherId)&&ownResponse.getString("key").equals(invite.getString("key")),"client uses persistent Android identity");
            verifier.initVerify(hubKey);
            verifier.update(("plan-b-pair-response-v1\n"+otherId+"\n"+otherChallenge+"\n"+otherExpiry+"\n"+ownResponse.getString("key")+"\n"+b64("Other Android".getBytes(StandardCharsets.UTF_8))).getBytes(StandardCharsets.UTF_8));
            must(verifier.verify(java.util.Base64.getDecoder().decode(ownResponse.getString("signature"))),"Android client response signed");
            must(((JSONObject)pairingCall(p,"status",none)).getJSONArray("peers").length()==0,"responding never grants local trust");
            java.security.KeyPair client=probeKey("pb155-ci-client",true);
            JSONObject response=signedResponse(invite,client,"PB154 client"),tampered=new JSONObject(response.toString()).put("name","Tampered");
            mustReject(p,"preview",json,tampered);
            JSONObject wrongHub=new JSONObject(response.toString()).put("hub",fingerprint(client.getPublic()));mustReject(p,"preview",json,wrongHub);
            JSONObject expired=new JSONObject(invite.toString()).put("expires",System.currentTimeMillis()-1);
            mustReject(p,"verifyInvite",json,expired);
            JSONObject old=(JSONObject)pairingCall(p,"preview",json,response);must(old.getString("id").equals(fingerprint(client.getPublic())),"valid response preview");
            must(((JSONObject)pairingCall(p,"status",none)).getJSONArray("peers").length()==0,"preview grants no trust");
            pairingCall(p,"cancel",none);mustReject(p,"approve",new Class<?>[]{JSONObject.class,String.class},response,old.getString("id"));
            // New invitation invalidates the old one. Use actual UI result and confirmation on the new response.
            JSONObject current=(JSONObject)pairingCall(p,"issue",none);mustReject(p,"preview",json,response);
            JSONObject finalResponse=signedResponse(current,client,"PB154 client");
            Files.write(responseFile.toPath(),finalResponse.toString().getBytes(StandardCharsets.UTF_8));pairingResult(a,202,responseFile);
            waitFor(()->ui(()->{AlertDialog d=dialog(a,"review");return d!=null&&d.isShowing();}),"pair review");
            ui(()->{must(dialog(a,"review").getButton(DialogInterface.BUTTON_NEGATIVE).performClick(),"cancel authorization");return null;});
            must(((JSONObject)pairingCall(p,"status",none)).getJSONArray("peers").length()==0,"cancel leaves no trust");
            pairingResult(a,202,responseFile);
            waitFor(()->ui(()->{AlertDialog d=dialog(a,"review");return d!=null&&d.isShowing();}),"pair review again");
            ui(()->{must(dialog(a,"review").getButton(DialogInterface.BUTTON_POSITIVE).performClick(),"confirm fingerprint");return null;});
            waitFor(()->has(a,"Aparelho autorizado"),"approval persisted");
            JSONObject approved=(JSONObject)pairingCall(p,"status",none);
            must(approved.getJSONArray("peers").length()==1&&!approved.getBoolean("pending"),"trust registered and invite consumed");
            mustReject(p,"preview",json,finalResponse);
            must(fixture.edit().putString("hub",approved.getString("hub")).putString("peer",fingerprint(client.getPublic())).commit(),"persist CI fixture");
            checkAuthLink(a,p,approved.getString("hub"),false,fingerprint(client.getPublic()));
        }finally{inviteFile.delete();responseFile.delete();}
        close(a);must("true".equals(js(panel,"JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.title==='PB150 core')")),"pairing does not alter local records");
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
    private AlertDialog modelDialog(Activity a)throws Exception{
        java.lang.reflect.Field f=a.getClass().getDeclaredField("model");f.setAccessible(true);Object m=f.get(a);
        java.lang.reflect.Field d=m.getClass().getDeclaredField("dialog");d.setAccessible(true);return (AlertDialog)d.get(m);
    }
    private static String httpLine(java.io.InputStream in)throws Exception{
        java.io.ByteArrayOutputStream b=new java.io.ByteArrayOutputStream();int c;
        while((c=in.read())!=-1&&c!=10){if(c!=13)b.write(c);if(b.size()>8192)throw new java.io.IOException("line");}
        return b.toString("US-ASCII");
    }
    private void checkModel(Activity a)throws Exception{
        // A protocol fixture, NOT a real language model. Exercise native confirmation and actual HTTP.
        must("true".equals(js(a,"Boolean(document.querySelector('[data-testid=android-model-panel]'))")),"model panel exists");
        must("true".equals(js(a,"(()=>{window.pb164Event=null;window.addEventListener('pb:native-model',e=>window.pb164Event=e.detail);PlanBLocal.modelAsk('bad164','https://remote','foo');return true;})()")),"invalid bridge request");
        waitFor(()->"true".equals(js(a,"window.pb164Event?.id==='bad164'&&window.pb164Event.kind==='error'")),"invalid model denied");
        must("true".equals(js(a,"(()=>{PlanBLocal.modelAsk('cancel164','fixture:latest','cancel test');return true;})()")),"cancel request");
        waitFor(()->ui(()->modelDialog(a)!=null),"native model consent");
        ui(()->{modelDialog(a).getButton(DialogInterface.BUTTON_NEGATIVE).performClick();return null;});
        waitFor(()->"true".equals(js(a,"window.pb164Event?.id==='cancel164'&&window.pb164Event.kind==='cancel'")),"native cancellation");
        AtomicReference<Throwable> error=new AtomicReference<>();CountDownLatch done=new CountDownLatch(1);
        try(java.net.ServerSocket server=new java.net.ServerSocket(11434,4,java.net.InetAddress.getByName("127.0.0.1"))){
            server.setSoTimeout(15000);
            Thread fixture=new Thread(()->{try{
                for(String path:new String[]{"/api/tags","/api/show","/api/generate"})try(java.net.Socket socket=server.accept()){
                    socket.setSoTimeout(5000);java.io.InputStream in=socket.getInputStream();String line=httpLine(in);must(line.startsWith((path.equals("/api/tags")?"GET ":"POST ")+path+" "),"fixed local route "+line);
                    int len=0;while(!(line=httpLine(in)).isEmpty()){if(line.toLowerCase(java.util.Locale.ROOT).startsWith("content-length:"))len=Integer.parseInt(line.substring(15).trim());}
                    must(len>=0&&len<=20000,"fixture request size");byte[] body=new byte[len];new java.io.DataInputStream(in).readFully(body);
                    JSONObject payload=len==0?new JSONObject():new JSONObject(new String(body,StandardCharsets.UTF_8));
                    String result;
                    if(path.equals("/api/tags"))result="{\"models\":[{\"name\":\"fixture:latest\",\"size\":100,\"digest\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\"}]}";
                    else if(path.equals("/api/show")){must("fixture:latest".equals(payload.optString("model")),"selected model");result="{\"details\":{\"format\":\"gguf\"},\"capabilities\":[\"completion\"]}";}
                    else{must(payload.optString("prompt").contains("Trecho original fictício")&&payload.optString("prompt").contains("Resumo")&&!payload.optBoolean("stream",true)&&!payload.has("tools"),"bounded context and no tools");result="{\"done\":true,\"response\":\"PB164 resposta simulada\"}";}
                    byte[] bytes=result.getBytes(StandardCharsets.UTF_8);java.io.OutputStream out=socket.getOutputStream();out.write(("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: "+bytes.length+"\r\n\r\n").getBytes(StandardCharsets.US_ASCII));out.write(bytes);out.flush();
                }
            }catch(Throwable e){error.set(e);}finally{done.countDown();}});fixture.setDaemon(true);fixture.start();
            must("true".equals(js(a,"(()=>{const el=document.querySelector('textarea[aria-label=\"Escrever mensagem ao Núcleo\"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'IA local com memória: fixture:latest | ficticio | Resumo');el.dispatchEvent(new Event('input',{bubbles:true}));return true;})()")),"write model request");
            waitFor(()->"true".equals(js(a,"!document.querySelector('[data-testid=central-nucleo] button[aria-label=Enviar]').disabled")),"model send enabled");
            must("true".equals(js(a,"(()=>{document.querySelector('[data-testid=central-nucleo] button[aria-label=Enviar]').click();return true;})()")),"ask from Central");
            waitFor(()->ui(()->modelDialog(a)!=null),"context consent dialog");
            ui(()->{AlertDialog d=modelDialog(a);must(d.isShowing()&&search(d.getWindow().getDecorView(),"Trecho original fictício",TextView.class,true)!=null,"explicit preview of memory");d.getButton(DialogInterface.BUTTON_POSITIVE).performClick();return null;});
            must(done.await(15,TimeUnit.SECONDS)&&error.get()==null,"fixture received confined model requests: "+error.get());
            waitFor(()->"true".equals(js(a,"JSON.parse(PlanBLocal.request('GET','/api/messages','')).data.some(x=>x.meta?.modelConnector===true&&x.content.includes('PB164 resposta simulada')&&x.meta.memorySources?.some(s=>s.title==='PB161 conversa fictícia'))")),"generated fixture reply persisted with sources");
            must("true".equals(js(a,"window.pb163Cards===JSON.stringify(JSON.parse(PlanBLocal.request('GET','/api/cards','')).data)")),"generation did not modify cards");
        }
    }
    private void checkPreparedModels(Activity panel,boolean reopen)throws Exception{
        Instrumentation.ActivityMonitor monitor=addMonitor(PKG+".ModelPreparationActivity",null,false);
        click(panel,"Preparar IA");Activity a=waitForMonitorWithTimeout(monitor,15000);removeMonitor(monitor);must(a!=null,"model preparation activity");
        must(has(a,"RAM total:")&&has(a,"Armazenamento livre:")&&has(a,"motor embarcado ainda não está disponível"),"diagnostics and clear limitation");
        waitFor(()->has(a,reopen?"Modelos preparados: 1":"Modelos preparados: 0"),"safe model inventory");
        if(!reopen){
            // Header fixture only, never infer or load the data. Invoke actual private depot.
            java.lang.reflect.Field f=a.getClass().getDeclaredField("depot");f.setAccessible(true);Object d=f.get(a);
            Class<?> stop=Class.forName(PKG+".ModelDepot$Stop"),progress=Class.forName(PKG+".ModelDepot$Progress");
            Object noStop=java.lang.reflect.Proxy.newProxyInstance(stop.getClassLoader(),new Class<?>[]{stop},(p,m,args)->false);
            Object noProgress=java.lang.reflect.Proxy.newProxyInstance(progress.getClassLoader(),new Class<?>[]{progress},(p,m,args)->null);
            byte[] bytes=java.nio.ByteBuffer.allocate(512).order(java.nio.ByteOrder.LITTLE_ENDIAN).put(new byte[]{'G','G','U','F'}).putInt(3).putLong(1).putLong(1).array();
            java.lang.reflect.Method stage=d.getClass().getDeclaredMethod("stage",java.io.InputStream.class,long.class,String.class,stop,progress);stage.setAccessible(true);
            stage.invoke(d,new java.io.ByteArrayInputStream(bytes),512L,"",noStop,noProgress);
            click(a,"Atualizar diagnóstico");waitFor(()->has(a,"Modelos preparados: 1"),"private model visible after stage");
        }
        close(a);
    }
    private void checkReleaseControl(Activity panel)throws Exception{
        Instrumentation.ActivityMonitor monitor=addMonitor(PKG+".ReleaseControlActivity",null,false);
        click(panel,"Atualizações");
        Activity a=waitForMonitorWithTimeout(monitor,15000);removeMonitor(monitor);must(a!=null,"release control internal activity");
        must(expectedVersion!=null&&expectedVersion.matches("[0-9]+"),"expected build version");
        must(Integer.toString(getTargetContext().getPackageManager().getPackageInfo(PKG,0).versionCode).equals(expectedVersion),"installed package version matches manifest");
        must(has(a,"Versão instalada: Alpha "+expectedVersion),"installed version from package manager");
        must(has(a,"Nenhum manifesto selecionado"),"empty safe state");
        must(!has(a,"Abrir biblioteca fora do Plan-B")&&!has(a,"Copiar endereço da biblioteca"),"no external library dependency");
        must(a.getTaskId()==panel.getTaskId(),"native updates stay in same Plan-B task");
        must(has(a,"Voltar ao Plan-B")&&has(a,"Opções avançadas"),"simple internal update screen");
        must(ui(()->!search(root(a),"Selecionar manifesto assinado",Button.class,false).isShown()),"manual controls hidden by default");
        click(a,"Opções avançadas");
        must(ui(()->search(root(a),"Selecionar manifesto assinado",Button.class,false).isShown()),"manual recovery controls preserved");
        click(a,"Ocultar opções avançadas");
        java.lang.reflect.Method available=a.getClass().getDeclaredMethod("availabilityText",long.class,long.class);available.setAccessible(true);
        must(((String)available.invoke(null,175L,175L)).contains("já está atualizado"),"same version has a clear success status");
        must(((String)available.invoke(null,175L,176L)).contains("disponível"),"newer version available");
        must(((String)available.invoke(null,175L,174L)).contains("mais recente"),"older channel does not downgrade");
        must(((String)available.invoke(null,0L,175L)).contains("Nenhum APK"),"unknown installation fails closed");
        must(ui(()->findWeb(root(a))==null),"native update control has no WebView");
        must(ui(()->{View v=search(root(a),"Consultar ao abrir esta central",android.widget.CheckBox.class,false);return v instanceof android.widget.CheckBox&&!((android.widget.CheckBox)v).isChecked();}),"network check opt-in disabled by default");
        must(ui(()->{View v=search(root(a),"Buscar atualização",Button.class,false);return v!=null&&v.isEnabled();}),"explicit network check available");
        must(ui(()->{View b=search(root(a),"Conferir arquivo APK",Button.class,false);return b!=null&&!b.isEnabled();}),"APK verification disabled without manifest");
        must(ui(()->{View v=search(root(a),"Salvar APK verificado",Button.class,false);return v!=null&&!v.isEnabled();}),"export disabled without prepared APK");
        must(ui(()->{View b=search(root(a),"Atualizar agora",Button.class,false);return b!=null&&!b.isEnabled();}),"internal download disabled without manifest");
        must(ui(()->{View b=search(root(a),"Instalar APK verificado",Button.class,false);return b!=null&&!b.isEnabled();}),"installer disabled without verified APK");
        android.content.pm.ProviderInfo provider=getTargetContext().getPackageManager().resolveContentProvider(PKG+".release",0);
        must(provider!=null&&!provider.exported&&provider.grantUriPermissions,"installer provider private with narrow grants");
        File dir=new File(getTargetContext().getCacheDir(),"release-install");must(dir.isDirectory()||dir.mkdirs(),"private release cache");
        File sample=File.createTempFile("planb-release-",".apk",dir);
        try{
            Files.write(sample.toPath(),new byte[]{42});
            android.net.Uri uri=new android.net.Uri.Builder().scheme("content").authority(PKG+".release").appendPath(sample.getName()).build();
            try(java.io.InputStream in=getTargetContext().getContentResolver().openInputStream(uri)){must(in!=null&&in.read()==42&&in.read()==-1,"installer URI read");}
            boolean blocked=false;try(android.os.ParcelFileDescriptor ignored=getTargetContext().getContentResolver().openFileDescriptor(uri,"w")){}catch(Exception e){blocked=true;}must(blocked,"installer URI read only");
            blocked=false;try(java.io.InputStream ignored=getTargetContext().getContentResolver().openInputStream(android.net.Uri.parse("content://"+PKG+".release/..%2Fsecret.apk"))){}catch(Exception e){blocked=true;}must(blocked,"installer URI rejects traversal");
        }finally{sample.delete();}
        Class<?> archive=Class.forName(PKG+".ReleaseArchive",true,a.getClassLoader());
        java.lang.reflect.Method compatible=archive.getDeclaredMethod("compatible",PackageManager.class,String.class,File.class,long.class);
        compatible.setAccessible(true);
        File installedApk=new File(getTargetContext().getApplicationInfo().sourceDir);
        long version=Long.parseLong(expectedVersion);
        must(Boolean.TRUE.equals(compatible.invoke(null,getTargetContext().getPackageManager(),PKG,installedApk,version)),"real installed APK certificate and version");
        must(Boolean.FALSE.equals(compatible.invoke(null,getTargetContext().getPackageManager(),PKG,installedApk,version+1)),"reject wrong APK version");
        File invalid=new File(getTargetContext().getCacheDir(),"pb171-invalid.apk");
        try{Files.write(invalid.toPath(),new byte[]{1,2,3});must(Boolean.FALSE.equals(compatible.invoke(null,getTargetContext().getPackageManager(),PKG,invalid,version)),"reject invalid APK structure");}
        finally{invalid.delete();}
        close(a);
        android.util.Log.i("PlanBSmoke","PASS: native release control opens offline, installed version, APK disabled without signed manifest, export disabled, real archive identity verified");
    }
    private void checkPerformance(Activity panel)throws Exception{
        Instrumentation.ActivityMonitor monitor=addMonitor(PKG+".PerformanceActivity",null,false);
        click(panel,"Desempenho");Activity d=waitForMonitorWithTimeout(monitor,15000);removeMonitor(monitor);
        must(d!=null&&ui(()->findWeb(root(d))==null),"native diagnostics available without WebView");
        waitFor(()->has(d,"RAM total informada pelo Android")&&has(d,"Processo Plan-B (PSS aproximado)")&&has(d,"WebView:"),"local snapshot");
        click(d,"Medir agora");waitFor(()->has(d,"Tempo de coleta:"),"on-demand second snapshot");
        must(ui(()->search(root(d),"Copiar diagnóstico",Button.class,false).isEnabled()),"copy explicit");
        close(d);
    }
    private void checkSystemHome(Activity panel)throws Exception{
        android.content.pm.PackageManager pm=getTargetContext().getPackageManager();
        Intent homeIntent=new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        android.content.pm.ResolveInfo before=pm.resolveActivity(homeIntent,android.content.pm.PackageManager.MATCH_DEFAULT_ONLY);
        String original=before==null||before.activityInfo==null?"":before.activityInfo.packageName+"/"+before.activityInfo.name;
        must(pm.queryIntentActivities(homeIntent,0).stream().anyMatch(r->r.activityInfo!=null&&PKG.equals(r.activityInfo.packageName)&&r.activityInfo.name.endsWith(".SystemHomeActivity")),"Plan-B is an eligible Android home");
        Intent launchIntent=new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(PKG);
        java.util.List<android.content.pm.ResolveInfo> entries=pm.queryIntentActivities(launchIntent,0);
        must(entries.size()==1&&entries.get(0).activityInfo.name.endsWith(".LocalWorkspaceActivity"),"one Plan-B launcher icon");
        must(ui(()->search(root(panel),"Modo sistema",Button.class,false).isShown()&&search(root(panel),"Atualizações",Button.class,false).isShown()),"system and update buttons immediately visible");
        Intent h=new Intent(homeIntent).setComponent(new ComponentName(PKG,PKG+".SystemHomeActivity")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        Activity home=startActivitySync(h);
        must(home!=null&&home.getClass().getName().endsWith(".SystemHomeActivity"),"native home launches");
        must(ui(()->findWeb(root(home))==null),"home independent of WebView");
        must(has(home,"Abrir Plan-B")&&has(home,"Atualizações")&&has(home,"Voltar ao Android / trocar tela inicial")&&has(home,"Configurações do Android"),"home essential escape and recovery controls");
        click(home,"Mostrar aplicativos");must(has(home,"Ocultar aplicativos"),"app list accessible");
        click(home,"Ocultar aplicativos");
        click(home,"Voltar ao Android / trocar tela inicial");
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK);waitForIdleSync();
        android.content.pm.ResolveInfo after=pm.resolveActivity(homeIntent,android.content.pm.PackageManager.MATCH_DEFAULT_ONLY);
        String current=after==null||after.activityInfo==null?"":after.activityInfo.packageName+"/"+after.activityInfo.name;
        must(original.equals(current),"preview and canceled selection never change Android default home");
        Instrumentation.ActivityMonitor monitor=addMonitor(PKG+".ReleaseControlActivity",null,false);
        click(home,"Atualizações");Activity r=waitForMonitorWithTimeout(monitor,15000);removeMonitor(monitor);
        must(r!=null&&has(r,"Buscar atualização")&&ui(()->findWeb(root(r))==null),"native home launches independent signed update control");close(r);close(home);
        android.util.Log.i("PlanBSmoke","PASS: native optional home, default unchanged by preview, escape controls, app drawer, single launcher entry and internal update screen");
    }
    private static java.lang.reflect.Method archiveMethod(Class<?> type,String name,Class<?>... args)throws Exception{
        java.lang.reflect.Method m=type.getDeclaredMethod(name,args);m.setAccessible(true);return m;
    }
    private Object isolatedStore(File file)throws Exception{
        android.content.Context context=new android.content.ContextWrapper(getTargetContext()){
            @Override public File getDatabasePath(String name){return file;}
            @Override public android.database.sqlite.SQLiteDatabase openOrCreateDatabase(String name,int mode,android.database.sqlite.SQLiteDatabase.CursorFactory factory,android.database.DatabaseErrorHandler errorHandler){
                return android.database.sqlite.SQLiteDatabase.openDatabase(file.getAbsolutePath(),factory,android.database.sqlite.SQLiteDatabase.CREATE_IF_NECESSARY,errorHandler);
            }
        };
        java.lang.reflect.Constructor<?> c=Class.forName(PKG+".LocalStore").getDeclaredConstructor(android.content.Context.class);c.setAccessible(true);return c.newInstance(context);
    }
    private void checkArchive(Activity panel,Object store)throws Exception{
        Class<?> type=store.getClass();
        java.lang.reflect.Method put=archiveMethod(type,"archivePut",String.class,String.class,byte[].class),get=archiveMethod(type,"archiveGet",String.class),list=archiveMethod(type,"archiveList"),
            protectedExport=archiveMethod(type,"exportProtectedData"),plainExport=archiveMethod(type,"exportData"),validate=archiveMethod(type,"validateProtected",JSONObject.class,boolean.class),
            restore=archiveMethod(type,"importProtected",JSONObject.class),close=archiveMethod(type,"close");
        byte[] data=new byte[700123];for(int i=0;i<data.length;i++)data[i]=(byte)(i*31);
        JSONObject stored=(JSONObject)put.invoke(store,"documento-ficticio.pdf","application/pdf",data);
        String digest=stored.getString("digest");must(!stored.getBoolean("duplicate"),"first archive insertion");
        must(((JSONObject)put.invoke(store,"nome alternativo.pdf","application/pdf",data)).getBoolean("duplicate"),"byte-level deduplication");
        must(((JSONArray)list.invoke(store)).length()==1&&Arrays.equals(data,(byte[])get.invoke(store,digest)),"chunked archive byte identity");
        JSONObject old=(JSONObject)plainExport.invoke(store);must(!old.has("androidArchive"),"legacy JSON does not expose archive bytes");
        JSONObject backup=(JSONObject)protectedExport.invoke(store);
        must("plan-b-protected-v3".equals(backup.getString("formato"))&&backup.getJSONArray("androidArchive").length()==1,"protected archive snapshot format");
        must(((Integer)validate.invoke(store,backup,false))>0,"protected archive validates");
        Class<?> portable=Class.forName(PKG+".PortableBackup");
        java.lang.reflect.Method seal=archiveMethod(portable,"seal",byte[].class,char[].class),open=archiveMethod(portable,"open",byte[].class,char[].class);
        char[] pass="portable archive fixture".toCharArray();byte[] raw=backup.toString().getBytes(StandardCharsets.UTF_8);
        byte[] clear=(byte[])open.invoke(null,(byte[])seal.invoke(null,raw,pass),pass);
        JSONObject recovered=new JSONObject(new String(clear,StandardCharsets.UTF_8));
        Arrays.fill(pass,'\0');Arrays.fill(raw,(byte)0);Arrays.fill(clear,(byte)0);
        File temp=Files.createTempDirectory(getTargetContext().getCacheDir().toPath(),"archive-restore").toFile();
        File freshFile=new File(temp,"fresh.sqlite"),legacyFile=new File(temp,"legacy.sqlite"),invalidFile=new File(temp,"invalid.sqlite");
        Object fresh=null,legacy=null,invalid=null;
        try{
            fresh=isolatedStore(freshFile);
            must(((Integer)restore.invoke(fresh,recovered))>0,"protected restoration on fresh database");
            must(Arrays.equals(data,(byte[])get.invoke(fresh,digest))&&((JSONArray)list.invoke(fresh)).length()==1,"restored exact bytes");
            must(((JSONObject)plainExport.invoke(fresh)).getJSONArray("cards").length()==old.getJSONArray("cards").length(),"records restored with files");
            try{restore.invoke(fresh,recovered);throw new AssertionError("modified database overwritten");}catch(java.lang.reflect.InvocationTargetException expected){}
            close.invoke(fresh);fresh=null;
            fresh=isolatedStore(freshFile);must(Arrays.equals(data,(byte[])get.invoke(fresh,digest)),"archive persisted on reopening isolated DB");
            legacy=isolatedStore(legacyFile);must(((Integer)restore.invoke(legacy,old))>0&&((JSONArray)list.invoke(legacy)).length()==0,"legacy backup remains readable");
            invalid=isolatedStore(invalidFile);
            JSONObject tampered=new JSONObject(recovered.toString());tampered.getJSONArray("androidArchive").getJSONObject(0).put("digest","aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
            try{restore.invoke(invalid,tampered);throw new AssertionError("tampered archive accepted");}catch(java.lang.reflect.InvocationTargetException expected){}
            must(((JSONArray)list.invoke(invalid)).length()==0&&((JSONObject)plainExport.invoke(invalid)).getJSONArray("spaces").length()==3,"bad hash leaves initial database intact");
            JSONObject badRef=new JSONObject(recovered.toString());
            badRef.getJSONArray("cards").getJSONObject(0).put("spaceId",900001);
            try{restore.invoke(invalid,badRef);throw new AssertionError("invalid record reference accepted");}catch(java.lang.reflect.InvocationTargetException expected){}
            must(((JSONObject)plainExport.invoke(invalid)).getJSONArray("spaces").length()==3&&((JSONArray)list.invoke(invalid)).length()==0,"transaction rolls back invalid links");
            must(((Integer)restore.invoke(invalid,recovered))>0,"failed restore does not dirty pristine DB");
            java.lang.reflect.Method mergePreview=archiveMethod(type,"previewArchiveMerge",JSONObject.class),merge=archiveMethod(type,"mergeArchive",JSONObject.class,java.util.Set.class);
            must(((JSONArray)mergePreview.invoke(fresh,recovered)).getJSONObject(0).getBoolean("duplicate"),"merge preview recognizes existing file");
            String recordsBefore=((JSONObject)plainExport.invoke(legacy)).getJSONArray("cards").toString();
            byte[] second="segundo documento fictício".getBytes(StandardCharsets.UTF_8);
            String secondDigest=((JSONObject)put.invoke(store,"segundo.txt","text/plain",second)).getString("digest");
            JSONObject expanded=(JSONObject)protectedExport.invoke(store);
            must(((JSONArray)mergePreview.invoke(legacy,expanded)).length()==2,"merge preview shows both candidate files");
            final Object previewTarget=legacy;final JSONArray previewItems=(JSONArray)mergePreview.invoke(legacy,expanded);
            java.lang.reflect.Method show=archiveMethod(panel.getClass(),"showArchiveMerge",type,JSONObject.class,JSONArray.class);
            ui(()->{show.invoke(panel,previewTarget,expanded,previewItems);return null;});
            ui(()->{
                AlertDialog choice=dialog(panel,"protectedDialog");must(choice!=null&&choice.isShowing()&&choice.getListView().getCount()==2,"native selective preview opens");
                must(!choice.getListView().isItemChecked(0)&&!choice.getListView().isItemChecked(1),"selection initially empty");
                must(choice.getButton(DialogInterface.BUTTON_NEGATIVE).performClick(),"cancel selective preview");
                return null;
            });
            waitForIdleSync();must(((JSONArray)list.invoke(legacy)).length()==0,"cancelled selection leaves archive untouched");

            java.util.Set<String> only=new java.util.HashSet<>();only.add(digest);
            must(((JSONObject)merge.invoke(legacy,expanded,only)).getInt("added")==1,"selective merge allowed on modified DB");
            must(((JSONArray)list.invoke(legacy)).length()==1,"unselected file not imported");
            try{get.invoke(legacy,secondDigest);throw new AssertionError("unselected file accessible");}catch(java.lang.reflect.InvocationTargetException expected){}
            must(((JSONObject)plainExport.invoke(legacy)).getJSONArray("cards").toString().equals(recordsBefore),"merge does not alter records");
            must(Arrays.equals(data,(byte[])get.invoke(legacy,digest)),"merged exact bytes");
            must(((JSONObject)merge.invoke(legacy,recovered,only)).getInt("skipped")==1,"merge retry idempotent");
            java.util.Set<String> absent=new java.util.HashSet<>();absent.add("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
            try{merge.invoke(legacy,recovered,absent);throw new AssertionError("absent digest accepted");}catch(java.lang.reflect.InvocationTargetException expected){}
            try{merge.invoke(legacy,tampered,only);throw new AssertionError("tampered merge accepted");}catch(java.lang.reflect.InvocationTargetException expected){}
            must(((JSONArray)list.invoke(legacy)).length()==1&&Arrays.equals(data,(byte[])get.invoke(legacy,digest)),"bad merge leaves previous file intact");
            java.util.Set<String> both=new java.util.HashSet<>(only);both.add(secondDigest);
            JSONObject mergeResult=(JSONObject)merge.invoke(legacy,expanded,both);
            must(mergeResult.getInt("added")==1&&mergeResult.getInt("skipped")==1&&Arrays.equals(second,(byte[])get.invoke(legacy,secondDigest)),"new selected file merged, existing duplicate skipped");
            must(((JSONObject)plainExport.invoke(legacy)).getJSONArray("cards").toString().equals(recordsBefore),"records preserved after multiple merges");


        }finally{
            if(fresh!=null)close.invoke(fresh);if(legacy!=null)close.invoke(legacy);if(invalid!=null)close.invoke(invalid);
            for(File f:temp.listFiles())f.delete();temp.delete();
        }
        android.util.Log.i("PlanBSmoke","PASS: private archive deduplication, chunked integrity, encrypted backup, clean restore, legacy compatibility, tamper rejection, atomic rollback, persistence and selective merge");
    }
    private void checkPanel(boolean reopen)throws Exception{
        Activity a=openPanel();waitFor(()->"true".equals(js(a,"Boolean(document.body&&document.body.innerText.includes('Central')&&typeof PlanBLocal!=='undefined')")),"bundled React startup");
        if(!reopen){
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=tarot-deck]')&&document.documentElement.dataset.pbTheme==='tarot')")),"tarot default");
            waitFor(()->"true".equals(js(a,"(()=>{const cards=[...document.querySelectorAll('.arcana-card')],imgs=cards.map(c=>c.querySelector('img.arcana-art'));return cards.length===18&&imgs.every(i=>i&&i.complete&&i.naturalWidth===320&&i.naturalHeight===320)&&new Set(imgs.map(i=>i.src)).size===18&&cards.every(c=>c.dataset.module===c.querySelector('img').dataset.art&&!c.querySelector('.arcana-orbit'));})()")),"18 independent decoded offline engravings");
            must("true".equals(js(a,"(()=>{const cards=[...document.querySelectorAll('.arcana-card')];return cards.every(c=>{const r=c.getBoundingClientRect(),parts=[...c.children].map(x=>x.getBoundingClientRect());return parts.length===4&&parts.every((p,i)=>p.left>=r.left-1&&p.right<=r.right+1&&p.top>=r.top-1&&p.bottom<=r.bottom+1&&(i===0||p.top>=parts[i-1].bottom-1));});})()")),"ordered card labels and art without overlap");


            must("true".equals(js(a,"(()=>{document.querySelector('[data-module=mapas]').click();return true;})()")),"tap Mapas card");
            waitFor(()->"true".equals(js(a,"Boolean(location.hash.startsWith('#/mapas')&&document.querySelector('.mod-mapas'))")),"card opens real module");
            must("true".equals(js(a,"(()=>{document.querySelector('.brand').click();return true;})()")),"return to Central");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=tarot-deck]'))")),"Central reopened");
            must("true".equals(js(a,"(()=>{document.querySelector('[data-testid=theme-toggle]').click();return true;})()")),"switch classic");
            waitFor(()->"true".equals(js(a,"Boolean(!document.querySelector('[data-testid=tarot-deck]')&&document.documentElement.dataset.pbTheme==='classic')")),"classic layout restored");
            must("true".equals(js(a,"(()=>{document.querySelector('[data-testid=theme-toggle]').click();return true;})()")),"switch tarot");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=tarot-deck]')&&localStorage.getItem('pb.visual-theme.v1')==='tarot')")),"tarot preference saved");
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
            // Real React form against the imported Android SQLite, never fixtures in production data.
            must("true".equals(js(a,"(()=>{document.querySelector('[data-module=espiritualidade]').click();return true;})()")),"open spiritual card");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=spiritual-form]')&&document.querySelector('[data-testid=spiritual-form] select[required]')?.value==='100')")),"spiritual journal opens with valid map");
            must("true".equals(js(a,"(()=>{for(const [id,value] of [['spiritual-title','PB160 diário fictício'],['spiritual-body','Reflexão de teste'],['spiritual-reference','Referência fictícia']]){const el=document.querySelector('[data-testid='+id+']');Object.getOwnPropertyDescriptor(el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));}return true;})()")),"fill spiritual form");
            waitFor(()->"true".equals(js(a,"Boolean(!document.querySelector('[data-testid=spiritual-save]').disabled)")),"spiritual save enabled");
            must("true".equals(js(a,"(()=>{document.querySelector('[data-testid=spiritual-save]').click();return true;})()")),"save journal from UI");
            waitFor(()->"true".equals(js(a,"Boolean([...document.querySelectorAll('[data-testid=spiritual-entry]')].some(x=>x.innerText.includes('PB160 diário fictício'))&&JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.title==='PB160 diário fictício'&&x.body==='Reflexão de teste'&&x.data.spirituality==='pb-spirituality-v1'&&x.data.spiritualReference==='Referência fictícia'))")),"journal stored in SQLite and shown");
            java.lang.reflect.Method export=store.getClass().getDeclaredMethod("exportData");export.setAccessible(true);
            JSONObject journalBackup=(JSONObject)export.invoke(store);
            JSONArray journalCards=journalBackup.getJSONArray("cards");boolean diaryInBackup=false;
            for(int i=0;i<journalCards.length();i++){JSONObject c=journalCards.getJSONObject(i);if("PB160 diário fictício".equals(c.optString("title"))&&"pb-spirituality-v1".equals(c.optJSONObject("data").optString("spirituality")))diaryInBackup=true;}
            must(diaryInBackup,"spiritual note included in ordinary backup");
            Class<?> portable=Class.forName(PKG+".PortableBackup");
            java.lang.reflect.Method seal=portable.getDeclaredMethod("seal",byte[].class,char[].class),unseal=portable.getDeclaredMethod("open",byte[].class,char[].class),summary=store.getClass().getDeclaredMethod("storageSummary"),validate=store.getClass().getDeclaredMethod("validateBackup",JSONObject.class);
            seal.setAccessible(true);unseal.setAccessible(true);summary.setAccessible(true);validate.setAccessible(true);
            char[] password="emulator fixture only".toCharArray();byte[] snapshot=journalBackup.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
            byte[] packed=(byte[])seal.invoke(null,snapshot,password),restored=(byte[])unseal.invoke(null,packed,password);
            must(java.util.Arrays.equals(snapshot,restored),"portable backup real SQLite snapshot round trip");
            must(((Integer)validate.invoke(store,new JSONObject(new String(restored,java.nio.charset.StandardCharsets.UTF_8))))>0,"portable backup valid schema");
            must(((JSONObject)summary.invoke(store)).getInt("Cartões")==journalCards.length(),"storage map counts actual SQLite records");
            try{preview.invoke(store,new JSONObject(new String(restored,java.nio.charset.StandardCharsets.UTF_8)));throw new AssertionError("protected backup overwrites modified DB");}catch(java.lang.reflect.InvocationTargetException expected){}
            java.util.Arrays.fill(password,'\0');java.util.Arrays.fill(snapshot,(byte)0);java.util.Arrays.fill(restored,(byte)0);
            android.util.Log.i("PlanBSmoke","PASS: Android cryptography, real SQLite protected snapshot, counts, non-destructive guard");
            checkArchive(a,store);

            must("true".equals(js(a,"(()=>{document.querySelector('.brand').click();return true;})()")),"Central after journal");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=tarot-deck]'))")),"Central ready again");
            // Verify the same persistent conversation in Central, native bridge error and real SQLite reply offline.
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=central-nucleo]')&&document.querySelector('[aria-label=\"Falar com o Núcleo\"]')&&typeof PlanBLocal.voiceListen==='function'&&typeof PlanBLocal.voiceSpeak==='function'&&!document.querySelector('.nucleo-desktop-toolbar'))")),"central assistant with native voice");
            waitFor(()->"true".equals(js(a,"(()=>{const c=document.querySelector('[data-testid=central-nucleo]'),p=c.nextElementSibling,f=c.querySelector('.nucleo-form'),n=document.querySelector('.bottom-nav');return c.getBoundingClientRect().bottom<=p.getBoundingClientRect().top+1&&f.getBoundingClientRect().bottom<=c.getBoundingClientRect().bottom+1&&(getComputedStyle(n).display==='none'||document.querySelector('.main').getBoundingClientRect().bottom<=n.getBoundingClientRect().top+1);})()")),"assistant composer and cards do not overlap; navigation has separate track");
            java.lang.reflect.Method voiceError=Class.forName(PKG+".NativeVoice").getDeclaredMethod("recognitionError",int.class);
            voiceError.setAccessible(true);
            must(((String)voiceError.invoke(null,android.speech.SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS)).contains("microfone"),"voice permission error actionable");
            must(((String)voiceError.invoke(null,android.speech.SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE)).contains("Português"),"voice language error actionable");
            must("true".equals(js(a,"(()=>{window.pb162VoiceError=false;window.addEventListener('pb:native-voice',e=>{if(e.detail.id==='pb162-invalid'&&e.detail.kind==='error')window.pb162VoiceError=true;});PlanBLocal.voiceSpeak('pb162-invalid','',1);return true;})()")),"native voice invalid request");
            waitFor(()->"true".equals(js(a,"window.pb162VoiceError===true")),"native voice rejects empty speech");
            must("true".equals(js(a,"(()=>{const voice=[...document.querySelectorAll('[data-testid=central-nucleo] button')].find(b=>b.textContent.trim()==='Voz: sim');if(voice)voice.click();const el=document.querySelector('textarea[aria-label=\"Escrever mensagem ao Núcleo\"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'Olá');el.dispatchEvent(new Event('input',{bubbles:true}));return true;})()")),"typed greeting");
            waitFor(()->"true".equals(js(a,"!document.querySelector('[data-testid=central-nucleo] button[aria-label=Enviar]').disabled")),"send enabled");
            must("true".equals(js(a,"(()=>{document.querySelector('[data-testid=central-nucleo] button[aria-label=Enviar]').click();return true;})()")),"send real central greeting");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=central-nucleo] .bubble-assistant')?.innerText.includes('Estou aqui')&&document.querySelector('[aria-label=\"Ouvir resposta\"]')&&JSON.parse(PlanBLocal.request('GET','/api/messages','')).data.some(x=>x.role==='assistant'&&x.content.includes('Estou aqui')))")),"reply displayed and persisted with replay control");
            must("true".equals(js(a,"(()=>{document.querySelector('.central-voice-expand').click();return true;})()")),"expand same assistant");
            waitFor(()->"true".equals(js(a,"Boolean(location.hash.startsWith('#/nucleo')&&document.querySelector('.bubble-assistant')?.innerText.includes('Estou aqui'))")),"same reply in full chat");
            must("true".equals(js(a,"(()=>{document.querySelector('.brand').click();return true;})()")),"return to Central after assistant");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=central-nucleo] .bubble-assistant')&&document.querySelector('[data-testid=tarot-deck]'))")),"central assistant and tarot preserved");
            must("true".equals(js(a,"(()=>{document.querySelector('[data-module=conversas]').click();return true;})()")),"open conversations tarot card");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=conversation-form] select[required]')?.value==='100')")),"conversation map ready");
            must("true".equals(js(a,"(()=>{document.querySelector('[data-testid=conversation-json-mode]').click();return true;})()")),"JSON import mode");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=conversation-json]'))")),"JSON editor");
            must("true".equals(js(a,"(()=>{const el=document.querySelector('[data-testid=conversation-json]');const sample=[{id:'pb161',title:'PB161 conversa fictícia',plan_b_copy:true,mapping:{text:{message:{content:{parts:['Trecho original fictício']}}}}}];Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,JSON.stringify(sample));el.dispatchEvent(new Event('input',{bubbles:true}));return true;})()")),"paste legacy JSON");
            waitFor(()->"true".equals(js(a,"!document.querySelector('[data-testid=conversation-preview]').disabled")),"preview enabled");
            must("true".equals(js(a,"(()=>{document.querySelector('[data-testid=conversation-preview]').click();return true;})()")),"preview JSON");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=conversation-preview-result]')?.innerText.includes('PB161 conversa fictícia')&&!JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.title==='PB161 conversa fictícia'))")),"preview has no SQLite side effect");
            must("true".equals(js(a,"(()=>{document.querySelector('[data-testid=conversation-save]').click();return true;})()")),"save reviewed conversation");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=conversation-draft]')&&JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.title==='PB161 conversa fictícia'&&x.body==='Trecho original fictício'&&x.data.conversationArchive==='pb-conversation-v1'))")),"archive in SQLite and UI");
            must("true".equals(js(a,"(()=>{window.pb161MessageCount=JSON.parse(PlanBLocal.request('GET','/api/messages','')).data.length;document.querySelector('[data-testid=conversation-draft]').click();return true;})()")),"prepare draft without send");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('textarea[aria-label=\"Escrever mensagem ao Núcleo\"]')?.value.includes('Trecho original fictício')&&JSON.parse(PlanBLocal.request('GET','/api/messages','')).data.length===window.pb161MessageCount)")),"draft only, no message sent");
            must("true".equals(js(a,"(()=>{document.querySelector('.nucleo-drawer header button[aria-label=Fechar]').click();return true;})()")),"close draft drawer");
            JSONArray conversationCards=((JSONObject)export.invoke(store)).getJSONArray("cards");boolean conversationInBackup=false;
            for(int i=0;i<conversationCards.length();i++){JSONObject c=conversationCards.getJSONObject(i);if("PB161 conversa fictícia".equals(c.optString("title"))&&"pb-conversation-v1".equals(c.optJSONObject("data").optString("conversationArchive")))conversationInBackup=true;}
            must(conversationInBackup,"conversation included in normal backup");
            must("true".equals(js(a,"(()=>{document.querySelector('.brand').click();return true;})()")),"Central after conversation");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=tarot-deck]'))")),"Central after archive ready");
            // Query the actual imported conversation through the bounded read-only SQLite endpoint.
            must("true".equals(js(a,"(()=>{window.pb163Cards=JSON.stringify(JSON.parse(PlanBLocal.request('GET','/api/cards','')).data);const r=JSON.parse(PlanBLocal.request('GET','/api/nucleo-memory?kind=conversation&q=FICT%C3%8DCIO',''));return r.status===200&&r.data.total===1&&r.data.items[0].title==='PB161 conversa fictícia'&&r.data.items[0].excerpt==='Trecho original fictício'&&!r.data.partial;})()")),"case/accent-insensitive memory query");
            must("true".equals(js(a,"(()=>{const r=JSON.parse(PlanBLocal.request('GET','/api/nucleo-memory?kind=spirituality&q=reflexao',''));return r.status===200&&r.data.items.some(x=>x.title==='PB160 diário fictício')&&JSON.parse(PlanBLocal.request('POST','/api/nucleo-memory?kind=all&q=reflexao','{}')).status===405&&JSON.parse(PlanBLocal.request('GET','/api/nucleo-memory?kind=all&q=','')).status===400;})()")),"spiritual filter, invalid query and writes rejected");
            must("true".equals(js(a,"(()=>{const el=document.querySelector('textarea[aria-label=\"Escrever mensagem ao Núcleo\"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'O que conversamos sobre ficticio?');el.dispatchEvent(new Event('input',{bubbles:true}));return true;})()")),"type conversational recall");
            waitFor(()->"true".equals(js(a,"!document.querySelector('[data-testid=central-nucleo] button[aria-label=Enviar]').disabled")),"recall send enabled");
            must("true".equals(js(a,"(()=>{document.querySelector('[data-testid=central-nucleo] button[aria-label=Enviar]').click();return true;})()")),"send recall query via UI");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=memory-source]')&&[...document.querySelectorAll('.bubble-assistant')].some(x=>x.innerText.includes('Trecho original fictício'))&&JSON.parse(PlanBLocal.request('GET','/api/messages','')).data.some(x=>x.role==='assistant'&&x.meta?.memorySources?.some(s=>s.title==='PB161 conversa fictícia')))")),"local reply with durable source");
            must("true".equals(js(a,"window.pb163Cards===JSON.stringify(JSON.parse(PlanBLocal.request('GET','/api/cards','')).data)")),"recall did not mutate cards");
            must("true".equals(js(a,"(()=>{document.querySelector('[data-testid=memory-source]').click();return true;})()")),"open source from reply");
            waitFor(()->"true".equals(js(a,"Boolean(location.hash.startsWith('#/mapas?')&&location.hash.includes('cartao=')&&document.querySelector('.drawer .title-input')?.value==='PB161 conversa fictícia')")),"original card opened");
            must("true".equals(js(a,"(()=>{document.querySelector('.brand').click();return true;})()")),"Central after recall source");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=tarot-deck]')&&document.querySelector('[data-testid=memory-source]'))")),"retained reply and Central");
            checkModel(a);checkPreparedModels(a,false);checkReleaseControl(a);checkBrowser(a);checkPerformance(a);checkFavoriteBackup(a);checkPairing(a,false);
            must("true".equals(js(a,"(()=>{document.querySelector('[data-testid=theme-toggle]').click();return true;})()")),"save classic preference before restart");
            waitFor(()->"true".equals(js(a,"localStorage.getItem('pb.visual-theme.v1')==='classic'")),"classic preference saved");
            checkSystemHome(a);
        }else{
            // Both toggle directions were exercised in the normal phase. Verify the
            // persisted classic layout, real control and existing SQLite together.
            waitFor(()->"true".equals(js(a,"Boolean(document.documentElement.dataset.pbTheme==='classic'&&localStorage.getItem('pb.visual-theme.v1')==='classic'&&!document.querySelector('[data-testid=tarot-deck]')&&document.querySelector('[data-testid=theme-toggle]')&&JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.title==='PB150 core')&&JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.title==='PB160 diário fictício'&&x.data.spirituality==='pb-spirituality-v1')&&JSON.parse(PlanBLocal.request('GET','/api/cards','')).data.some(x=>x.title==='PB161 conversa fictícia'&&x.data.conversationArchive==='pb-conversation-v1'))")),"classic preference, diary and core SQLite survive process restart");
            waitFor(()->"true".equals(js(a,"Boolean(document.querySelector('[data-testid=memory-source]')&&JSON.parse(PlanBLocal.request('GET','/api/messages','')).data.some(x=>x.meta?.memorySources?.some(s=>s.title==='PB161 conversa fictícia')))")),"memory source remains after restart");
            checkPreparedModels(a,true);Activity b=openBrowser(a);checkFavorites(b,true);click(b,"Meus apps");must(has(b,"PB153 backup"),"restored favorite survives process restart");click(b,"Fechar aplicativos");close(b);checkPairing(a,true);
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
                result.putString("stream","PASS: prepared model persists, memory source persists, conversation archive persists, classic theme, spiritual journal and core SQLite persist, device identity and approved key persist, revoke trust, restored favorite and engine persist, SQLite core persists, corruption bytes preserved and recovered, process restart, encrypted notes, corrupt storage preserved, manual retry restored data\n");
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
                result.putString("stream","PASS: prepared model fixture and hardware diagnostics, local model protocol fixture, confirmation, source and no card mutation, local memory query, source opened, no card mutation, Central assistant layout geometry, real text reply, native voice actionable errors and invalid-request guard, conversation preview, SQLite, draft only and backup, spiritual journal UI and SQLite, tarot navigation and reversible classic theme, performance snapshot, explicit work-page release preserves chat, native optional home and single launcher entry and internal updates, default launcher unchanged, native release control offline, network check opt-in, actual installed version, APK disabled without manifest, export disabled, real archive identity and wrong-version rejection, browser focus, stale recovery rejection and hidden-pane pause, Android Keystore signed invitation and client response, fingerprint, tamper and self rejection, expiry, cancellation, replay rejection, explicit approval, unchanged SQLite, favorite backup export, preview cancellation, conflict-safe merge, duplicate retry, stale preview rejection, unsafe URL rejection, duplicate and overflow rejection, pristine restore, unchanged SQLite, Opera preparation dialog, no automatic Opera download, only user-confirmed install permission, favorite app creation and URL sanitization, explicit Opera-unavailable fallback, bundled React, actual SQLite import and local card creation, assistant undo, two independent browser panes, in-memory drafts, split and collapse, both panes isolated, photo/document picker filters and cancellation, unsafe URI rejected, and confirmed sanitized active-pane capture, denied destructive overwrite, cold start offline, explicit save, encrypted storage, relaunch, reviewed share, protected archive recovery, selective merge and authenticated one-shot backup transfer\n");
            }
            finish(Activity.RESULT_OK,result);
        }catch(Throwable e){java.io.StringWriter trace=new java.io.StringWriter();e.printStackTrace(new java.io.PrintWriter(trace));result.putString("stream","FAIL: "+trace.toString()+"\n");finish(Activity.RESULT_CANCELED,result);}
    }
}
