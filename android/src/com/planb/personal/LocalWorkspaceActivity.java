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
    private static final int IMPORT=120,EXPORT=121,BROWSER=122,FAVORITES_IMPORT=123,FAVORITES_EXPORT=124,PROTECTED_EXPORT=180,PROTECTED_IMPORT=181,ARCHIVE_ADD=182,ARCHIVE_SAVE=183,PROTECTED_MERGE=184;
    private volatile LocalStore store;
    private WebView web;
    private NativeVoice voice;
    private NativeLocalModel model;
    private TextView status;
    private AlertDialog favoriteBackupDialog,protectedDialog;
    private boolean protectedBusy;
    private String archivePending;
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
        new AlertDialog.Builder(this).setTitle("Armazenamento Plan-B").setItems(new String[]{"Importar backup de registros do PC","Exportar registros do Android","Copiar notas antigas para o painel","Exportar favoritos e navegador","Importar / restaurar favoritos","Criar backup protegido","Restaurar backup protegido","Mapa do armazenamento","Adicionar arquivo ao acervo","Consultar acervo","Importar arquivos de backup protegido"},(d,w)->{
            if(w==3){
                new AlertDialog.Builder(this).setTitle("Exportar favoritos?").setMessage("O JSON contém nomes, URLs e o navegador preferido de cada atalho. Não inclui cookies, senhas, sessões ou a conversa vinculada da captura. Proteja o arquivo: caminhos de URLs podem conter informações privadas.").setNegativeButton("Cancelar",null).setPositiveButton("Exportar",(a,b)->{
                    Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,"plan-b-android-favoritos.json");startActivityForResult(i,FAVORITES_EXPORT);
                }).show();return;
            }
            if(w==4){Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE);startActivityForResult(i,FAVORITES_IMPORT);return;}
            if(store==null){status.setText("Banco local indisponível");return;}
            if(w==5||w==6){pickProtected(w==5);return;}
            if(w==7){storageMap();return;}
            if(w==8){pickArchive();return;}
            if(w==9){showArchive();return;}
            if(w==10){pickArchiveMerge();return;}
            if(w==0){Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE);startActivityForResult(i,IMPORT);}
            if(w==1)new AlertDialog.Builder(this).setTitle("Exportar dados privados?").setMessage("O JSON contém registros pessoais em texto. Escolha um destino privado. Anexos e credenciais não estão incluídos.").setNegativeButton("Cancelar",null).setPositiveButton("Exportar",(a,b)->{Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,"plan-b-android-registros.json");startActivityForResult(i,EXPORT);}).show();
            if(w==2)new AlertDialog.Builder(this).setTitle("Copiar notas antigas?").setMessage("As notas protegidas anteriores serão copiadas para cartões no banco do telefone, sem apagar a origem. IDs já copiados serão ignorados. Importe o backup do PC primeiro, se necessário.").setNegativeButton("Cancelar",null).setPositiveButton("Copiar",(a,b)->worker.execute(()->{try{JSONObject old=new Vault(getApplicationContext()).load();int n=store.copyNotes(old.getJSONArray("notes"));message(n+" notas copiadas. A origem foi preservada.",true);}catch(Exception e){message("Não foi possível copiar as notas.",false);}})).show();
        }).show();
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);if(result!=RESULT_OK||data==null||dead){if(request==ARCHIVE_SAVE)archivePending=null;return;}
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
        if(request==PROTECTED_EXPORT||request==PROTECTED_IMPORT||request==PROTECTED_MERGE){protectedPassword(uri,request==PROTECTED_EXPORT,request==PROTECTED_MERGE);return;}
        if(request==ARCHIVE_ADD){if("content".equals(uri.getScheme())){final LocalStore target=store;worker.execute(()->archiveAdd(target,uri));}return;}
        if(request==ARCHIVE_SAVE){String digest=archivePending;archivePending=null;if(digest!=null&&"content".equals(uri.getScheme())){final LocalStore target=store;worker.execute(()->archiveSave(target,digest,uri));}return;}
        if(request==IMPORT)worker.execute(()->{
            try{JSONObject b=new JSONObject(LocalStore.read(getContentResolver().openInputStream(uri),LocalStore.MAX_BACKUP));int count=store.preview(b);
                runOnUiThread(()->{if(dead)return;new AlertDialog.Builder(this).setTitle("Migrar "+count+" registros?").setMessage("A importação substitui apenas os mapas iniciais (banco ainda sem alterações). Anexos, vínculos de memória especializados e credenciais não são importados nesta versão. O arquivo original não será alterado.").setNegativeButton("Cancelar",null).setPositiveButton("Importar",(d,w)->worker.execute(()->{try{message(store.importData(b)+" registros importados no SQLite do telefone.",true);}catch(Exception e){message("Importação cancelada; nenhum registro foi sobrescrito.",false);}})).show();});
            }catch(Exception e){message(e instanceof LocalStore.Failure?e.getMessage():"Backup inválido ou grande demais; dados preservados.",false);}
        });
        else if(request==EXPORT)worker.execute(()->{try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){if(out==null)throw new IOException();out.write(store.exportData().toString(2).getBytes(StandardCharsets.UTF_8));message("Registros exportados.",false);}catch(Exception e){message("Não foi possível exportar.",false);}});
    }
    private void pickArchive(){
        new AlertDialog.Builder(this).setTitle("Adicionar arquivo ao acervo").setMessage("O Plan-B guardará uma cópia privada, sem alterar o original. Arquivos iguais não são duplicados. Limites iniciais: 5 MiB por arquivo e 12 MiB no total. O arquivo não será aberto nem enviado a uma IA.").setNegativeButton("Cancelar",null).setPositiveButton("Escolher arquivo",(d,w)->{
            try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),ARCHIVE_ADD);}
            catch(Exception e){message("Seletor de documentos indisponível.",false);}
        }).show();
    }
    private void archiveAdd(LocalStore target,Uri uri){
        byte[] bytes=null;
        try{
            String name="arquivo";
            try(android.database.Cursor c=getContentResolver().query(uri,new String[]{android.provider.OpenableColumns.DISPLAY_NAME},null,null,null)){
                if(c!=null&&c.moveToFirst())name=c.getString(0);
            }catch(Exception ignored){}
            bytes=ArchiveBlob.read(getContentResolver().openInputStream(uri));
            JSONObject result=target.archivePut(name,getContentResolver().getType(uri),bytes);
            message(result.optBoolean("duplicate")?"Arquivo idêntico já existe; nenhuma duplicata criada.":"Arquivo guardado no acervo privado.",false);
        }catch(Exception e){message(e instanceof LocalStore.Failure?e.getMessage():"Não foi possível importar o arquivo. Verifique o limite de 5 MiB e o acesso ao original.",false);}
        finally{if(bytes!=null)Arrays.fill(bytes,(byte)0);}
    }
    private void showArchive(){
        final LocalStore target=store;
        worker.execute(()->{try{
            JSONArray snapshot=target.archiveList();
            runOnUiThread(()->{if(dead)return;
                if(snapshot.length()==0){new AlertDialog.Builder(this).setTitle("Acervo privado").setMessage("Nenhum arquivo incluído. Use Dados > Adicionar arquivo ao acervo.").setPositiveButton("Fechar",null).show();return;}
                LinearLayout layout=new LinearLayout(this);layout.setOrientation(LinearLayout.VERTICAL);layout.setPadding(18,4,18,4);
                EditText query=new EditText(this);query.setSingleLine(true);query.setHint("Buscar por nome ou tipo");
                layout.addView(query);ListView list=new ListView(this);layout.addView(list,new LinearLayout.LayoutParams(-1,Math.min(420,(int)(300*getResources().getDisplayMetrics().density))));
                ArrayList<JSONObject> filtered=new ArrayList<>();ArrayAdapter<String> adapter=new ArrayAdapter<>(this,android.R.layout.simple_list_item_1,new ArrayList<String>());list.setAdapter(adapter);
                Runnable filter=()->{
                    String term=query.getText().toString().toLowerCase(Locale.ROOT).trim();filtered.clear();adapter.clear();
                    for(int i=0;i<snapshot.length();i++){JSONObject f=snapshot.optJSONObject(i);if(f==null)continue;
                        if((f.optString("name")+" "+f.optString("mime")).toLowerCase(Locale.ROOT).contains(term)){filtered.add(f);adapter.add(f.optString("name")+" • "+f.optInt("bytes")+" bytes");}
                    }adapter.notifyDataSetChanged();
                };
                query.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int start,int count,int after){}public void onTextChanged(CharSequence s,int start,int before,int count){filter.run();}public void afterTextChanged(android.text.Editable e){}});
                AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Acervo privado • "+snapshot.length()).setView(layout).setNegativeButton("Fechar",null).create();
                list.setOnItemClickListener((parent,v,pos,id)->{if(pos<0||pos>=filtered.size())return;JSONObject item=filtered.get(pos);dialog.dismiss();confirmArchiveSave(item);});
                filter.run();dialog.show();
            });
        }catch(Exception e){message("Não foi possível consultar o acervo.",false);}});
    }
    private void confirmArchiveSave(JSONObject item){
        new AlertDialog.Builder(this).setTitle("Salvar uma cópia?").setMessage(item.optString("name")+"\n"+item.optString("mime")+"\n"+item.optInt("bytes")+" bytes\n\nEscolha um destino privado; esta cópia não terá a proteção do backup por senha.").setNegativeButton("Cancelar",null).setPositiveButton("Escolher destino",(d,w)->{
            archivePending=item.optString("digest");
            try{startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/octet-stream").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,item.optString("name")),ARCHIVE_SAVE);}
            catch(Exception e){archivePending=null;message("Seletor de documentos indisponível.",false);}
        }).show();
    }
    private void archiveSave(LocalStore target,String digest,Uri uri){
        byte[] data=null,copy=null;
        try{
            data=target.archiveGet(digest);
            try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){if(out==null)throw new IOException();out.write(data);}
            copy=ArchiveBlob.read(getContentResolver().openInputStream(uri));
            if(!java.security.MessageDigest.isEqual(data,copy))throw new IOException("Cópia divergente");
            message("Arquivo salvo e conferido. Original preservado no acervo.",false);
        }catch(Exception e){message("Cópia não conferida. Não use o arquivo parcial.",false);}
        finally{if(data!=null)Arrays.fill(data,(byte)0);if(copy!=null)Arrays.fill(copy,(byte)0);}
    }
    private static final String BACKUP_SCOPE="Inclui registros, configurações do painel SQLite e arquivos do acervo (quando presentes no backup). Não inclui outros anexos, notas antigas ainda não copiadas, favoritos, cookies, sessões ou credenciais.";
    private void storageMap(){
        final LocalStore target=store;
        worker.execute(()->{try{
            JSONObject summary=target.storageSummary();StringBuilder info=new StringBuilder("Registros gerenciados pelo Plan-B:\n");
            for(Iterator<String> keys=summary.keys();keys.hasNext();){String k=keys.next();info.append(k).append(": ").append(summary.getInt(k)).append("\n");}
            long date=getPreferences(MODE_PRIVATE).getLong("verified_backup_at",0);
            info.append("\nÚltima cópia protegida conferida neste aparelho: ").append(date==0?"nenhuma registrada":java.text.DateFormat.getDateTimeInstance().format(new Date(date)));
            info.append("\nA cópia pode estar desatualizada. ").append(BACKUP_SCOPE).append("\nSincronização automática ainda não disponível.");
            runOnUiThread(()->{if(!dead)new AlertDialog.Builder(this).setTitle("Mapa do armazenamento").setMessage(info.toString()).setPositiveButton("Fechar",null).show();});
        }catch(Exception e){message("Não foi possível consultar o armazenamento.",false);}});
    }
    private void pickProtected(boolean export){
        if(protectedBusy){status.setText("Aguarde a operação de backup.");return;}
        if(export)new AlertDialog.Builder(this).setTitle("Backup portátil protegido").setMessage(BACKUP_SCOPE+"\n\nEscolha uma pasta privada ou um provedor de armazenamento de sua escolha. Use uma senha exclusiva de pelo menos 12 caracteres; sem ela não é possível recuperar a cópia. Não substitua sua única cópia anterior.").setNegativeButton("Cancelar",null).setPositiveButton("Escolher destino",(d,w)->{
            Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/octet-stream").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,"Plan-B-protegido-"+java.time.LocalDate.now()+".pbbak");
            try{startActivityForResult(i,PROTECTED_EXPORT);}catch(Exception e){message("Nenhum seletor de arquivos disponível.",false);}
        }).show();
        else{try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),PROTECTED_IMPORT);}catch(Exception e){message("Nenhum seletor de arquivos disponível.",false);}}
    }
    private EditText passwordInput(String hint){
        EditText field=new EditText(this);field.setHint(hint);field.setSingleLine(true);
        field.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        field.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(256)});
        if(android.os.Build.VERSION.SDK_INT>=26)field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        return field;
    }
    private static char[] passwordChars(EditText e){char[] chars=new char[e.length()];e.getText().getChars(0,e.length(),chars,0);return chars;}
    private void pickArchiveMerge(){
        if(protectedBusy){status.setText("Aguarde a operação de backup.");return;}
        new AlertDialog.Builder(this).setTitle("Importar arquivos de backup").setMessage("Escolha um backup protegido produzido pelo Plan-B com acervo. Apenas arquivos selecionados poderão ser copiados. Registros, configurações e arquivos já existentes serão preservados. Nenhum conteúdo será enviado pela rede.").setNegativeButton("Cancelar",null).setPositiveButton("Escolher backup",(d,w)->{
            try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),PROTECTED_MERGE);}
            catch(Exception e){message("Seletor de documentos indisponível.",false);}
        }).show();
    }
    private void showArchiveMerge(LocalStore target,JSONObject backup,JSONArray plan){
        ArrayList<String> labels=new ArrayList<>(),digests=new ArrayList<>();int duplicates=0;
        for(int i=0;i<plan.length();i++){JSONObject item=plan.optJSONObject(i);if(item==null)continue;if(item.optBoolean("duplicate")){duplicates++;continue;}
            labels.add(item.optString("name")+" • "+item.optInt("bytes")+" bytes");digests.add(item.optString("digest"));
        }
        if(labels.isEmpty()){message("Nenhum arquivo novo no backup. "+duplicates+" arquivo(s) já existente(s).",false);return;}
        final Set<String> selection=new HashSet<>();
        if(protectedDialog!=null)protectedDialog.dismiss();
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Selecionar "+labels.size()+" arquivos novos • "+duplicates+" iguais")
            .setMultiChoiceItems(labels.toArray(new String[0]),new boolean[labels.size()],(d,pos,checked)->{if(checked)selection.add(digests.get(pos));else selection.remove(digests.get(pos));})
            .setNegativeButton("Cancelar",null).setPositiveButton("Importar selecionados",null).create();
        protectedDialog=dialog;
        dialog.setOnDismissListener(d->{if(protectedDialog==dialog)protectedDialog=null;});
        dialog.setOnShowListener(d->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            if(selection.isEmpty()){Toast.makeText(this,"Selecione pelo menos um arquivo.",Toast.LENGTH_SHORT).show();return;}
            Set<String> chosen=new HashSet<>(selection);dialog.dismiss();
            worker.execute(()->{try{JSONObject result=target.mergeArchive(backup,chosen);message(result.getInt("added")+" arquivo(s) importado(s); "+result.getInt("skipped")+" já existente(s). Registros preservados.",false);}
            catch(Exception e){message(e instanceof LocalStore.Failure?e.getMessage():"Importação cancelada; acervo anterior preservado.",false);}});
        }));
        dialog.show();if(dialog.getWindow()!=null)dialog.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
    }
    private void protectedPassword(Uri uri,boolean export,boolean merge){
        if(protectedBusy||!"content".equals(uri.getScheme())||store==null)return;
        if(protectedDialog!=null)protectedDialog.dismiss();
        LinearLayout fields=new LinearLayout(this);fields.setOrientation(LinearLayout.VERTICAL);fields.setPadding(20,0,20,0);
        EditText password=passwordInput("Senha do backup"),confirm=export?passwordInput("Repita a senha"):null;
        fields.addView(password);if(confirm!=null)fields.addView(confirm);
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle(export?"Proteger registros":"Desbloquear backup").setMessage(export?"Use uma senha exclusiva de 12 a 256 caracteres. Guarde-a separadamente.":"A senha não será armazenada. Nenhum dado será alterado sem sua confirmação.").setView(fields).setNegativeButton("Cancelar",null).setPositiveButton(export?"Salvar":"Verificar",null).create();
        protectedDialog=dialog;
        dialog.setOnDismissListener(d->{password.setText("");if(confirm!=null)confirm.setText("");if(protectedDialog==dialog)protectedDialog=null;});
        dialog.setOnShowListener(d->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            char[] secret=passwordChars(password),repeat=confirm==null?null:passwordChars(confirm);
            boolean match=repeat==null||Arrays.equals(secret,repeat);if(repeat!=null)Arrays.fill(repeat,'\0');
            if(!PortableBackup.validPassword(secret)||!match){Arrays.fill(secret,'\0');password.setError(match?"Use de 12 a 256 caracteres":"As senhas não coincidem");return;}
            protectedBusy=true;final LocalStore target=store;dialog.dismiss();status.setText("Verificando backup protegido…");
            worker.execute(()->protectedBackup(target,uri,export,merge,secret));
        }));dialog.show();if(dialog.getWindow()!=null)dialog.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
    }
    private void protectedBackup(LocalStore target,Uri uri,boolean export,boolean merge,char[] secret){
        byte[] plain=null;
        try{
            if(export){
                JSONObject snapshot=target.exportProtectedData();target.validateProtected(snapshot,false);
                plain=snapshot.toString().getBytes(StandardCharsets.UTF_8);
                byte[] packed=PortableBackup.seal(plain,secret);
                try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){if(out==null)throw new IOException();out.write(packed);}
                PortableBackup.verifyCopy(packed,getContentResolver().openInputStream(uri));
                getPreferences(MODE_PRIVATE).edit().putLong("verified_backup_at",System.currentTimeMillis()).apply();
                message("Backup protegido salvo e conferido. Guarde a senha separadamente.",false);
            }else{
                plain=PortableBackup.open(PortableBackup.read(getContentResolver().openInputStream(uri)),secret);
                JSONObject backup=new JSONObject(new String(plain,StandardCharsets.UTF_8));
                if(merge){JSONArray plan=target.previewArchiveMerge(backup);runOnUiThread(()->{if(!dead)showArchiveMerge(target,backup,plan);});return;}
                int count=target.validateProtected(backup,true);JSONArray files=backup.optJSONArray("androidArchive");int fileCount=files==null?0:files.length();
                runOnUiThread(()->{if(dead)return;
                    if(protectedDialog!=null)protectedDialog.dismiss();
                    AlertDialog restoreDialog=new AlertDialog.Builder(this).setTitle("Restaurar "+count+" registros e "+fileCount+" arquivos?").setMessage(BACKUP_SCOPE+"\n\nA restauração só é permitida em banco novo e sem alterações. Nenhum registro existente será sobrescrito.").setNegativeButton("Cancelar",null).setPositiveButton("Restaurar",(d,w)->worker.execute(()->{
                        try{message(target.importProtected(backup)+" registros restaurados, incluindo o acervo disponível.",true);}catch(Exception e){message("Restauração cancelada; registros preservados.",false);}
                    })).create();
                    protectedDialog=restoreDialog;restoreDialog.setOnDismissListener(d->{if(protectedDialog==restoreDialog)protectedDialog=null;});restoreDialog.show();
                    if(restoreDialog.getWindow()!=null)restoreDialog.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
                });
            }
        }catch(Exception e){message(export?"Backup não conferido. Não use o arquivo parcial; tente outro destino.":e instanceof LocalStore.Failure?e.getMessage():"Senha incorreta, backup inválido ou indisponível. Registros preservados.",false);}
        finally{Arrays.fill(secret,'\0');if(plain!=null)Arrays.fill(plain,(byte)0);runOnUiThread(()->protectedBusy=false);}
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
    @Override protected void onDestroy(){dead=true;if(protectedDialog!=null){protectedDialog.dismiss();protectedDialog=null;}if(model!=null){model.close();model=null;}if(voice!=null){voice.close();voice=null;}if(favoriteBackupDialog!=null){favoriteBackupDialog.dismiss();favoriteBackupDialog=null;}if(web!=null){web.removeJavascriptInterface("PlanBLocal");web.stopLoading();web.destroy();web=null;}LocalStore s=store;store=null;if(s!=null)worker.execute(s::close);worker.shutdown();super.onDestroy();}
}
