package com.planb.personal;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.*;

public final class LocalWorkspaceActivity extends Activity {
    static final String ORIGIN="https://planb.local";
    private static final int IMPORT=120,EXPORT=121,BROWSER=122,FAVORITES_IMPORT=123,FAVORITES_EXPORT=124;
    private volatile LocalStore store;
    private WebView web;
    private NativeVoice voice;
    private NativeLocalModel model;
    private TextView status;
    private AlertDialog favoriteBackupDialog;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private boolean dead=false,resumed=false;
    @Override public void onCreate(Bundle state){
        super.onCreate(state);getWindow().setStatusBarColor(0xff151310);getWindow().setNavigationBarColor(0xff151310);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(0xff151310);
        root.setOnApplyWindowInsetsListener((v,i)->{if(android.os.Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(s.left,s.top,s.right,s.bottom);}else v.setPadding(0,i.getSystemWindowInsetTop(),0,i.getSystemWindowInsetBottom());return i;});
        LinearLayout primaryActions=new LinearLayout(this);primaryActions.setOrientation(LinearLayout.HORIZONTAL);
        addPrimaryButton(primaryActions,"Modo sistema",()->HomeMode.choose(this));
        addPrimaryButton(primaryActions,"Atualizações",()->HomeMode.openRecovery(this));
        root.addView(primaryActions,new LinearLayout.LayoutParams(-1,-2));
        HorizontalScrollView sc=new HorizontalScrollView(this);sc.setHorizontalScrollBarEnabled(false);
        LinearLayout bar=new LinearLayout(this);bar.setOrientation(LinearLayout.HORIZONTAL);sc.addView(bar);
        addButton(bar,"Navegador",this::openBrowser);addButton(bar,"Captura",()->{if(web!=null&&store!=null)web.evaluateJavascript("location.hash='#/captura'",null);else openCapture();});addButton(bar,"Dados",this::dataMenu);addButton(bar,"Dispositivos",()->startActivity(new Intent(this,DevicePairingActivity.class)));addButton(bar,"Desempenho",()->startActivity(new Intent(this,PerformanceActivity.class)));addButton(bar,"Preparar IA",()->startActivity(new Intent(this,ModelPreparationActivity.class)));root.addView(sc);
        status=new TextView(this);status.setTextColor(0xffe6ae62);status.setPadding(12,7,12,7);status.setText("Preparando Plan-B no telefone…");root.addView(status);
        setContentView(root);
        voice=new NativeVoice(this,this::voiceEvent);model=new NativeLocalModel(this,this::modelEvent);
        try{web=new WebView(this);web.setBackgroundColor(0xff151310);root.addView(web,new LinearLayout.LayoutParams(-1,0,1));}
        catch(RuntimeException e){dropPanel("WebView indisponível. Use Atualizações, Dados ou Captura; os dados foram preservados.");}
        worker.execute(()->{
            LocalStore created=null;try{created=new LocalStore(getApplicationContext());}catch(Exception ignored){}
            LocalStore ready=created;runOnUiThread(()->{if(dead){if(ready!=null)ready.close();return;}store=ready;
                if(store==null){status.setText("Banco local indisponível. Nenhum dado foi apagado. Feche e tente novamente; a captura continua disponível.");return;}
                if(web!=null)try{installPanel();}catch(RuntimeException e){dropPanel("Painel indisponível. Use Atualizações, Dados ou Captura; os dados foram preservados.");}
            });
        });
    }
    private void addPrimaryButton(LinearLayout row,String title,Runnable action){Button b=new Button(this);b.setAllCaps(false);b.setText(title);b.setOnClickListener(v->action.run());row.addView(b,new LinearLayout.LayoutParams(0,-2,1));}
    private void addButton(LinearLayout bar,String title,Runnable action){Button b=new Button(this);b.setText(title);b.setOnClickListener(v->action.run());bar.addView(b);}
    private void dropPanel(String message){
        WebView failed=web;web=null;
        if(failed!=null){
            if(failed.getParent() instanceof android.view.ViewGroup)((android.view.ViewGroup)failed.getParent()).removeView(failed);
            try{failed.destroy();}catch(RuntimeException ignored){}
        }
        status.setText(message);
    }
    private void installPanel(){
        WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setSupportMultipleWindows(false);s.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.addJavascriptInterface(new PanelBridge(),"PlanBLocal");
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onJsAlert(WebView v,String url,String message,JsResult result){if(!trusted(Uri.parse(url))){result.cancel();return true;}new AlertDialog.Builder(LocalWorkspaceActivity.this).setTitle("Plan-B").setMessage(message).setPositiveButton("OK",(d,w)->result.confirm()).setOnCancelListener(d->result.cancel()).show();return true;}
            @Override public boolean onJsConfirm(WebView v,String url,String message,JsResult result){if(!trusted(Uri.parse(url))){result.cancel();return true;}new AlertDialog.Builder(LocalWorkspaceActivity.this).setTitle("Confirmar no Plan-B").setMessage(message).setPositiveButton("Confirmar",(d,w)->result.confirm()).setNegativeButton("Cancelar",(d,w)->result.cancel()).setOnCancelListener(d->result.cancel()).show();return true;}
            @Override public void onPermissionRequest(PermissionRequest request){request.deny();}
        });
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return !trusted(r.getUrl())||!"/index.html".equals(r.getUrl().getPath())||!r.isForMainFrame();}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest request){
                Uri u=request.getUrl();String path=u.getPath();
                if(!trusted(u)||!"GET".equals(request.getMethod())||path==null)return denied();
                if(!path.equals("/index.html")&&!path.matches("/assets/[A-Za-z0-9_.-]+\\.(js|css|woff2?|png|svg|webp)")&&!path.matches("/icon(-192|-512)?\\.(png|svg)"))return denied();
                String mime=path.endsWith(".js")?"text/javascript":path.endsWith(".css")?"text/css":path.endsWith(".svg")?"image/svg+xml":path.endsWith(".png")?"image/png":path.endsWith(".woff2")?"font/woff2":path.endsWith(".webp")?"image/webp":"text/html";
                Map<String,String> headers=new HashMap<>();
                headers.put("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'none'; frame-src 'none'; child-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'; media-src 'self' blob: data:");
                headers.put("X-Content-Type-Options","nosniff");headers.put("Cache-Control","no-store");
                try{return new WebResourceResponse(mime,mime.startsWith("image/")||mime.startsWith("font/")?null:"UTF-8",200,"OK",headers,getAssets().open("panel"+path));}catch(IOException e){return denied();}
            }
            @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){if(r.isForMainFrame())status.setText("Painel local indisponível. Abra Captura e preserve seus dados.");}
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail detail){
                if(v!=web)return false;
                dropPanel("Painel interrompido pelo Android. Abra Atualizações ou Dados; feche e reabra para tentar recuperar o painel.");return true;
            }
            @Override public void onPageFinished(WebView v,String url){if(trusted(Uri.parse(url))&&status.getText().toString().startsWith("Preparando"))status.setText("Plan-B Alpha "+BuildVersion.ALPHA+" · SQLite do telefone");}
        });
        web.loadUrl(ORIGIN+"/index.html");
    }
    private static boolean trusted(Uri u){return u!=null&&"https".equals(u.getScheme())&&"planb.local".equals(u.getHost())&&u.getPort()==-1&&u.getUserInfo()==null&&u.getQuery()==null;}
    private static WebResourceResponse denied(){return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",new HashMap<>(),new ByteArrayInputStream(new byte[0]));}
    private final class PanelBridge {
        @JavascriptInterface public String request(String method,String path,String body){LocalStore s=store;return s==null?"{\"status\":503,\"data\":{\"error\":\"Motor indisponível\"}}":s.request(method,path,body);}
        @JavascriptInterface public void openBrowser(){runOnUiThread(()->LocalWorkspaceActivity.this.openBrowser());}
        @JavascriptInterface public void voiceListen(String id){runOnUiThread(()->{if(voiceAllowed()){if(resumed)voice.listen(id);else voiceEvent(id,"error","Abra o Plan-B para usar o microfone.");}});}
        @JavascriptInterface public void voiceCancel(String id){runOnUiThread(()->{if(voiceAllowed())voice.cancelListen(id);});}
        @JavascriptInterface public void voiceSpeak(String id,String text,double rate){runOnUiThread(()->{if(voiceAllowed()){if(resumed)voice.speak(id,text,rate);else voiceEvent(id,"error","Abra o Plan-B para ouvir a resposta.");}});}
        @JavascriptInterface public void voiceStop(){runOnUiThread(()->{if(voice!=null)voice.stopSpeech();});}
        @JavascriptInterface public void modelAsk(String id,String name,String prompt){runOnUiThread(()->{if(voiceAllowed()&&model!=null){if(resumed)model.ask(id,name,prompt);else modelEvent(id,"error","Abra o Plan-B antes de consultar.");}});}
        @JavascriptInterface public void modelCancel(String id){runOnUiThread(()->{if(model!=null)model.cancel(id);});}
        @JavascriptInterface public void openCapture(){runOnUiThread(()->LocalWorkspaceActivity.this.openCapture());}
    }
    private boolean voiceAllowed(){return !dead&&voice!=null&&web!=null&&trusted(Uri.parse(web.getUrl()==null?"":web.getUrl()));}
    private void voiceEvent(String id,String kind,String text){
        if(!voiceAllowed())return;
        try{JSONObject detail=new JSONObject().put("id",id).put("kind",kind).put("text",text);
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('pb:native-voice',{detail:"+detail.toString()+"}))",null);
        }catch(Exception ignored){}
    }
    private void modelEvent(String id,String kind,String text){
        if(!voiceAllowed())return;
        try{JSONObject detail=new JSONObject().put("id",id).put("kind",kind).put("text",text);
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('pb:native-model',{detail:"+detail.toString()+"}))",null);
        }catch(Exception ignored){}
    }
    private void openCapture(){if(!dead)startActivity(new Intent(this,MainActivity.class).setAction("com.planb.OPEN_CAPTURE"));}
    private void openBrowser(){if(dead)return;String url=Policy.CHATGPT;try{String s=new Vault(this).load().optString("thread");if(Policy.thread(s)!=null)url=Policy.thread(s);}catch(Exception ignored){}startActivityForResult(new Intent(this,InternalBrowserActivity.class).putExtra("url",url),BROWSER);}
    private void dataMenu(){
        new AlertDialog.Builder(this).setTitle("Dados do telefone").setItems(new String[]{"Importar backup de registros do PC","Exportar registros do Android","Copiar notas antigas para o painel","Exportar favoritos e navegador","Importar / restaurar favoritos"},(d,w)->{
            if(w==3){
                new AlertDialog.Builder(this).setTitle("Exportar favoritos?").setMessage("O JSON contém nomes, URLs e o navegador preferido de cada atalho. Não inclui cookies, senhas, sessões ou a conversa vinculada da captura. Proteja o arquivo: caminhos de URLs podem conter informações privadas.").setNegativeButton("Cancelar",null).setPositiveButton("Exportar",(a,b)->{
                    Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,"plan-b-android-favoritos.json");startActivityForResult(i,FAVORITES_EXPORT);
                }).show();return;
            }
            if(w==4){Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE);startActivityForResult(i,FAVORITES_IMPORT);return;}
            if(store==null){status.setText("Banco local indisponível");return;}
            if(w==0){Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE);startActivityForResult(i,IMPORT);}
            if(w==1)new AlertDialog.Builder(this).setTitle("Exportar dados privados?").setMessage("O JSON contém registros pessoais em texto. Escolha um destino privado. Anexos e credenciais não estão incluídos.").setNegativeButton("Cancelar",null).setPositiveButton("Exportar",(a,b)->{Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,"plan-b-android-registros.json");startActivityForResult(i,EXPORT);}).show();
            if(w==2)new AlertDialog.Builder(this).setTitle("Copiar notas antigas?").setMessage("As notas protegidas anteriores serão copiadas para cartões no banco do telefone, sem apagar a origem. IDs já copiados serão ignorados. Importe o backup do PC primeiro, se necessário.").setNegativeButton("Cancelar",null).setPositiveButton("Copiar",(a,b)->worker.execute(()->{try{JSONObject old=new Vault(getApplicationContext()).load();int n=store.copyNotes(old.getJSONArray("notes"));message(n+" notas copiadas. A origem foi preservada.",true);}catch(Exception e){message("Não foi possível copiar as notas.",false);}})).show();
        }).show();
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);if(result!=RESULT_OK||data==null||dead)return;
        if(request==FAVORITES_IMPORT||request==FAVORITES_EXPORT){
            Uri uri=data.getData();if(uri!=null)worker.execute(()->favoriteBackup(request,uri));return;
        }
        if(store==null)return;
        if(request==BROWSER){
            String url=data.getStringExtra("captureUrl"),title=data.getStringExtra("captureTitle");
            worker.execute(()->{try{JSONObject captured=store.capturePage(url,title);message(captured.optBoolean("duplicate")?"Página já registrada; nenhuma duplicata criada.":"Página guardada no banco do telefone.",true);}catch(Exception e){message("Não foi possível guardar a página.",false);}});
            return;
        }
        if(data.getData()==null)return;Uri uri=data.getData();
        if(request==IMPORT)worker.execute(()->{
            try{JSONObject b=new JSONObject(LocalStore.read(getContentResolver().openInputStream(uri),LocalStore.MAX_BACKUP));int count=store.preview(b);
                runOnUiThread(()->{if(dead)return;new AlertDialog.Builder(this).setTitle("Migrar "+count+" registros?").setMessage("A importação substitui apenas os mapas iniciais (banco ainda sem alterações). Anexos, vínculos de memória especializados e credenciais não são importados nesta versão. O arquivo original não será alterado.").setNegativeButton("Cancelar",null).setPositiveButton("Importar",(d,w)->worker.execute(()->{try{message(store.importData(b)+" registros importados no SQLite do telefone.",true);}catch(Exception e){message("Importação cancelada; nenhum registro foi sobrescrito.",false);}})).show();});
            }catch(Exception e){message(e instanceof LocalStore.Failure?e.getMessage():"Backup inválido ou grande demais; dados preservados.",false);}
        });
        else if(request==EXPORT)worker.execute(()->{try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){if(out==null)throw new IOException();out.write(store.exportData().toString(2).getBytes(StandardCharsets.UTF_8));message("Registros exportados.",false);}catch(Exception e){message("Não foi possível exportar.",false);}});
    }
    private void favoriteBackup(int request,Uri uri){
        FavoriteApps favorites=new FavoriteApps(getApplicationContext());
        if(request==FAVORITES_EXPORT){
            try{
                byte[] bytes=favorites.exportBackup().toString(2).getBytes(StandardCharsets.UTF_8);
                if(bytes.length>FavoriteApps.MAX_BACKUP)throw new IOException("Backup grande demais");
                try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){if(out==null)throw new IOException();out.write(bytes);}
                message("Favoritos exportados. Guarde o arquivo em local privado.",false);
            }catch(Exception e){message("Não foi possível exportar favoritos. Verifique o arquivo de destino.",false);}
            return;
        }
        try{
            String raw=LocalStore.read(getContentResolver().openInputStream(uri),FavoriteApps.MAX_BACKUP);
            if(raw.indexOf('\uFFFD')>=0)throw new IOException("Codificação inválida");
            JSONTokener tokener=new JSONTokener(raw);Object value=tokener.nextValue();
            if(!(value instanceof JSONObject)||tokener.nextClean()!=0)throw new IOException("JSON inválido");
            FavoriteApps.ImportPlan plan=favorites.previewBackup((JSONObject)value);
            runOnUiThread(()->{
                if(dead)return;
                if(favoriteBackupDialog!=null)favoriteBackupDialog.dismiss();
                favoriteBackupDialog=new AlertDialog.Builder(this).setTitle("Restaurar favoritos?").setMessage(plan.description()+"\n\nAtalhos do arquivo não serão abertos automaticamente. Verifique os endereços antes de usar. Os dados de login não são importados.")
                    .setNegativeButton("Cancelar",null).setPositiveButton("Confirmar",(d,w)->worker.execute(()->{
                        try{favorites.applyBackup(plan);message("Favoritos restaurados: "+plan.imported+" importados, "+plan.unchanged+" iguais, "+plan.conflicts+" conflitos mantidos.",false);}
                        catch(Exception e){message("Restauração não concluída. Confira os favoritos e abra o arquivo novamente.",false);}
                    })).show();
            });
        }catch(Exception e){message("Backup de favoritos inválido, grande demais ou incompatível com a lista atual. Nenhum favorito foi importado.",false);}
    }
    private void message(String text,boolean reload){runOnUiThread(()->{if(dead)return;status.setText(text);if(reload&&web!=null)web.reload();});}
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grants){
        super.onRequestPermissionsResult(request,permissions,grants);
        if(request==NativeVoice.MICROPHONE_PERMISSION&&voice!=null)voice.permissionResult(grants.length>0&&grants[0]==android.content.pm.PackageManager.PERMISSION_GRANTED);
    }
    @Override protected void onStop(){if(voice!=null)voice.stopListening();super.onStop();}
    @Override protected void onPause(){resumed=false;if(model!=null)model.pause();if(voice!=null){voice.pause();voice.stopSpeech();}if(web!=null)web.onPause();super.onPause();}
    @Override protected void onResume(){super.onResume();resumed=true;if(web!=null)web.onResume();}
    @Override protected void onDestroy(){dead=true;if(model!=null){model.close();model=null;}if(voice!=null){voice.close();voice=null;}if(favoriteBackupDialog!=null){favoriteBackupDialog.dismiss();favoriteBackupDialog=null;}if(web!=null){web.removeJavascriptInterface("PlanBLocal");web.stopLoading();web.destroy();web=null;}LocalStore s=store;store=null;if(s!=null)worker.execute(s::close);worker.shutdown();super.onDestroy();}
}
