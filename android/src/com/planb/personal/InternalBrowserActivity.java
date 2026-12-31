package com.planb.personal;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Bundle;
import android.content.res.Configuration;
import android.view.WindowInsets;
import android.view.View;
import android.text.InputType;
import java.util.List;
import android.webkit.*;
import android.widget.*;
import java.net.URI;

/** Separate browser surface. No PlanBLocal bridge, no account/cookie extraction, no app-link intents. */
public final class InternalBrowserActivity extends Activity {
    private WebView browser,primary,chatPanel;
    private LinearLayout paneHost;
    private Button primaryTab,chatTab,splitButton;
    private boolean split=false,focused=false,foreground=false;
    private final java.util.Set<WebView> pausedPanes=java.util.Collections.newSetFromMap(new java.util.IdentityHashMap<WebView,Boolean>());
    private View topActions,navControls,captureControls;
    private Button focusButton;
    private EditText address;
    private TextView notice,networkNotice;
    private ConnectivityManager connectivity;
    private ConnectivityManager.NetworkCallback networkCallback;
    private boolean destroyed;
    private final BrowserContinuity.NetworkStatus networkStatus=new BrowserContinuity.NetworkStatus();
    private final android.os.Handler networkHandler=new android.os.Handler(android.os.Looper.getMainLooper());
    private final java.util.concurrent.atomic.AtomicBoolean networkRefreshQueued=new java.util.concurrent.atomic.AtomicBoolean();
    private final Runnable networkRefresh=()->{networkRefreshQueued.set(false);if(!destroyed)refreshNetworkNotice();};
    private void queueNetworkRefresh(){
        if(networkRefreshQueued.compareAndSet(false,true))networkHandler.post(networkRefresh);
    }
    private final java.util.Map<WebView,String> lastThread=new java.util.IdentityHashMap<>();
    private final java.util.Map<WebView,String> lastSafePage=new java.util.IdentityHashMap<>();
    private final java.util.Map<WebView,String> paneErrors=new java.util.IdentityHashMap<>();
    private final java.util.Map<WebView,String> recoveryTargets=new java.util.IdentityHashMap<>();
    private AlertDialog releasePageDialog,captureDialog,favoriteDialog,providerDialog,setupDialog,recoveryDialog;
    private Button prepareButton;
    private OperaSetup operaSetup;
    private FavoriteApps favorites;
    private LinearLayout favoriteList;
    private ScrollView sidebar;
    private String linkedChat;
    private static boolean reservedHost(String host){
        if(host==null)return false;String h=host.toLowerCase(java.util.Locale.ROOT);while(h.endsWith("."))h=h.substring(0,h.length()-1);
        return h.equals("planb.local")||h.equals("localhost")||h.endsWith(".localhost");
    }
    private static boolean valid(String url){
        try{URI u=new URI(url);String h=u.getHost();return "https".equals(u.getScheme())&&h!=null&&u.getUserInfo()==null&&!reservedHost(h)&&u.getPort()==-1;}
        catch(Exception e){return false;}
    }
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(0xff151310);
        root.setOnApplyWindowInsetsListener((v,i)->{if(android.os.Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(s.left,s.top,s.right,s.bottom);}else v.setPadding(0,i.getSystemWindowInsetTop(),0,i.getSystemWindowInsetBottom());return i;});
        HorizontalScrollView sc=new HorizontalScrollView(this);LinearLayout actions=new LinearLayout(this);sc.addView(actions);root.addView(sc);topActions=sc;
        button(actions,"Plan-B",this::finish);button(actions,"Atualizações",()->HomeMode.openRecovery(this));button(actions,"Desempenho",()->startActivity(new Intent(this,PerformanceActivity.class)));button(actions,"Voltar",()->{if(browser.canGoBack())browser.goBack();});button(actions,"Recarregar",this::confirmRecovery);
        button(actions,"Opera integrado",()->openOpera(currentUrl(),true));button(actions,"Opera completo",()->openOpera(currentUrl(),false));button(actions,"Chrome",()->external(true));
        LinearLayout panes=new LinearLayout(this);panes.setOrientation(LinearLayout.HORIZONTAL);
        primaryTab=paneButton(panes,"Página",()->selectPane(false));
        chatTab=paneButton(panes,"Painel ChatGPT",()->selectPane(true));
        splitButton=paneButton(panes,"Dividir",this::toggleSplit);root.addView(panes);
        LinearLayout focusRow=new LinearLayout(this);focusButton=paneButton(focusRow,"Modo foco",()->{focused=!focused;applyFocus();});paneButton(focusRow,"Recuperar conexão",this::confirmRecovery);root.addView(focusRow);
        LinearLayout nav=new LinearLayout(this);address=new EditText(this);address.setSingleLine(true);address.setHint("Endereço HTTPS");address.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);nav.addView(address,new LinearLayout.LayoutParams(0,-2,1));button(nav,"Ir",()->navigate(address.getText().toString().trim()));root.addView(nav);navControls=nav;
        LinearLayout capture=new LinearLayout(this);button(capture,"Meus apps",this::toggleFavorites);button(capture,"Guardar página",this::capturePage);button(capture,"Liberar página",this::confirmReleasePage);HorizontalScrollView captureScroll=new HorizontalScrollView(this);captureScroll.setHorizontalScrollBarEnabled(false);captureScroll.addView(capture);root.addView(captureScroll);captureControls=captureScroll;
        operaSetup=new OperaSetup(this);
        prepareButton=new Button(this);prepareButton.setText("Preparar Opera");prepareButton.setAllCaps(false);prepareButton.setOnClickListener(v->prepareOpera(currentUrl()));
        root.addView(prepareButton,new LinearLayout.LayoutParams(-1,-2));
        prepareButton.setVisibility(Browser.isOperaDetected(this)?View.GONE:View.VISIBLE);
        notice=new TextView(this);notice.setTextColor(0xffe6ae62);notice.setPadding(12,6,12,6);notice.setText("Plan-B Browser · páginas independentes, sessão WebView compartilhada; sem acesso direto ao banco");root.addView(notice);
        networkNotice=new TextView(this);networkNotice.setTextColor(0xffc1b19b);networkNotice.setTextSize(12);networkNotice.setPadding(12,2,12,4);root.addView(networkNotice);
        favorites=new FavoriteApps(this);
        LinearLayout content=new LinearLayout(this);content.setOrientation(LinearLayout.HORIZONTAL);
        sidebar=new ScrollView(this);sidebar.setFillViewport(true);sidebar.setBackgroundColor(0xff26211b);
        favoriteList=new LinearLayout(this);favoriteList.setOrientation(LinearLayout.VERTICAL);favoriteList.setPadding(dp(8),dp(8),dp(8),dp(8));sidebar.addView(favoriteList);
        content.addView(sidebar,new LinearLayout.LayoutParams(dp(216),-1));sidebar.setVisibility(View.GONE);
        paneHost=new LinearLayout(this);content.addView(paneHost,new LinearLayout.LayoutParams(0,-1,1));
        try{primary=createPane();browser=primary;paneHost.addView(primary,new LinearLayout.LayoutParams(-1,-1));}
        catch(RuntimeException unavailable){
            // Do not keep controls which require a WebView when the system component is unavailable.
            root.removeAllViews();
            notice.setText("Navegador indisponível. Abra as atualizações nativas ou volte ao Plan-B. Não foi feita nenhuma alteração nos dados.");
            root.addView(notice);
            Button updates=new Button(this);updates.setText("Atualizações");updates.setOnClickListener(v->HomeMode.openRecovery(this));root.addView(updates);
            Button back=new Button(this);back.setText("Voltar ao Plan-B");back.setOnClickListener(v->finish());root.addView(back);
            setContentView(root);return;
        }
        root.addView(content,new LinearLayout.LayoutParams(-1,0,1));setContentView(root);
        String requested=getIntent().getStringExtra("url");getIntent().removeExtra("url");linkedChat=Policy.thread(requested);navigate(valid(requested)?requested:Policy.CHATGPT);layoutPanes();applyFocus();startNetworkMonitor();
    }
    private static final int ATTACHMENT_REQUEST=1728;
    private boolean attachmentPickerOpen;
    private WebView attachmentOwner;
    private String attachmentPage;
    private ValueCallback<Uri[]> attachmentCallback;
    private boolean attachmentMultiple;
    private void cancelAttachment(WebView owner){
        if(attachmentCallback==null||(owner!=null&&owner!=attachmentOwner))return;
        ValueCallback<Uri[]> cb=attachmentCallback;
        attachmentCallback=null;attachmentOwner=null;attachmentPage=null;
        cb.onReceiveValue(null);
        // Keep the request reserved until Android returns, even if its page was destroyed.
    }
    private boolean chooseAttachments(WebView view,ValueCallback<Uri[]> cb,WebChromeClient.FileChooserParams params){
        if(cb==null)return true;
        if(destroyed||attachmentPickerOpen||view!=browser||!view.isShown()||!valid(view.getUrl())||
          (params.getMode()!=WebChromeClient.FileChooserParams.MODE_OPEN&&params.getMode()!=WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)){
            cb.onReceiveValue(null);return true;
        }
        java.util.LinkedHashSet<String> types=new java.util.LinkedHashSet<>();
        String[] accepted=params.getAcceptTypes();
        if(accepted!=null)for(String group:accepted)if(group!=null)for(String token:group.split(",")){
            String type=token.trim().toLowerCase(java.util.Locale.ROOT);
            if(type.startsWith("."))type=MimeTypeMap.getSingleton().getMimeTypeFromExtension(type.substring(1));
            if(type!=null&&type.matches("(?:[a-z0-9!#$&^_.+-]+|\\*)/(?:[a-z0-9!#$&^_.+-]+|\\*)"))types.add(type);
        }
        Intent picker=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if(types.isEmpty()||types.contains("*/*"))picker.setType("*/*");
        else if(types.size()==1)picker.setType(types.iterator().next());
        else {picker.setType("*/*");picker.putExtra(Intent.EXTRA_MIME_TYPES,types.toArray(new String[0]));}
        attachmentMultiple=params.getMode()==WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,attachmentMultiple);
        attachmentPickerOpen=true;attachmentOwner=view;attachmentPage=view.getUrl();attachmentCallback=cb;
        try{startActivityForResult(picker,ATTACHMENT_REQUEST);}
        catch(RuntimeException failure){attachmentPickerOpen=false;cancelAttachment(view);Toast.makeText(this,"Seletor de arquivos indisponível no Android.",Toast.LENGTH_LONG).show();}
        return true;
    }
    private boolean validAttachment(Uri uri){
        if(uri==null||!"content".equals(uri.getScheme())||uri.getAuthority()==null||uri.getAuthority().contains("@"))return false;
        try{
            android.content.pm.ProviderInfo provider=getPackageManager().resolveContentProvider(uri.getAuthority(),0);
            return provider!=null&&provider.applicationInfo!=null&&provider.applicationInfo.uid!=android.os.Process.myUid()
                &&checkUriPermission(uri,android.os.Process.myPid(),android.os.Process.myUid(),Intent.FLAG_GRANT_READ_URI_PERMISSION)==android.content.pm.PackageManager.PERMISSION_GRANTED;
        }catch(RuntimeException failure){return false;}
    }
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){
        super.onActivityResult(requestCode,resultCode,data);
        if(requestCode!=ATTACHMENT_REQUEST||!attachmentPickerOpen)return;
        attachmentPickerOpen=false;
        ValueCallback<Uri[]> cb=attachmentCallback;WebView owner=attachmentOwner;String page=attachmentPage;
        attachmentCallback=null;attachmentOwner=null;attachmentPage=null;
        if(cb==null)return;
        Uri[] selected=null;
        if(!destroyed&&owner==browser&&owner.isShown()&&page!=null&&page.equals(owner.getUrl())&&resultCode==RESULT_OK&&data!=null){
            java.util.LinkedHashSet<Uri> uris=new java.util.LinkedHashSet<>();
            android.content.ClipData clip=data.getClipData();
            if(clip!=null&&clip.getItemCount()<=20&&(attachmentMultiple||clip.getItemCount()==1)){
                for(int i=0;i<clip.getItemCount();i++)uris.add(clip.getItemAt(i).getUri());
            }else if(clip==null&&data.getData()!=null)uris.add(data.getData());
            if(!uris.isEmpty()&&uris.stream().allMatch(this::validAttachment))selected=uris.toArray(new Uri[0]);
            else Toast.makeText(this,"Anexo não selecionado ou sem acesso autorizado. Tente novamente.",Toast.LENGTH_LONG).show();
        }
        cb.onReceiveValue(selected);
    }
    private WebView createPane(){
        WebView view=new WebView(this);
        WebSettings s=view.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setSupportMultipleWindows(false);s.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view,false);
        view.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request){request.deny();}
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params){return chooseAttachments(v,cb,params);}
        });
        view.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){if(valid(r.getUrl().toString()))return false;if(v==browser&&r.isForMainFrame())notice.setText("Abertura de aplicativo externo bloqueada. Use Opera ou Chrome explicitamente.");return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){String host=r.getUrl().getHost();if(reservedHost(host))return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",new java.util.HashMap<>(),new java.io.ByteArrayInputStream(new byte[0]));return null;}
            @Override public void onReceivedSslError(WebView v,SslErrorHandler h,android.net.http.SslError e){h.cancel();if(v==browser)notice.setText("Certificado HTTPS inválido. Conexão bloqueada.");}
            @Override public void doUpdateVisitedHistory(WebView v,String url,boolean reload){if(v==attachmentOwner&&!java.util.Objects.equals(url,attachmentPage))cancelAttachment(v);rememberThread(v,url);updatePaneLifecycle();}
            @Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon){cancelAttachment(v);paneErrors.remove(v);rememberThread(v,url);updatePaneLifecycle();refreshNetworkNotice();}
            @Override public void onPageFinished(WebView v,String url){rememberThread(v,url);if(v==browser&&valid(url)&&!address.hasFocus())setAddress(url);refreshNetworkNotice();}
            @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){if(r.isForMainFrame()){paneErrors.put(v,"Falha ao abrir a página. Recupere a conexão quando estiver pronto.");refreshNetworkNotice();}}
            @Override public void onReceivedHttpError(WebView v,WebResourceRequest r,WebResourceResponse e){if(r.isForMainFrame()&&e.getStatusCode()>=500){paneErrors.put(v,"Servidor indisponível. Aguarde ou recupere a conexão.");refreshNetworkNotice();}}
            @Override public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail detail){return replaceDeadPane(v);}
        });
        // Touch or focus selects the pane without consuming the webpage's event.
        view.setOnTouchListener((v,e)->{if(e.getAction()==android.view.MotionEvent.ACTION_DOWN&&split&&browser!=view)activate(view);return false;});
        return view;
    }
    private Button paneButton(LinearLayout row,String label,Runnable action){
        Button b=new Button(this);b.setAllCaps(false);b.setText(label);b.setOnClickListener(v->action.run());row.addView(b,new LinearLayout.LayoutParams(0,-2,1));return b;
    }
    private boolean ensureChat(){
        if(chatPanel!=null)return true;
        if(primary==null||destroyed)return false;
        // Allocate before changing any pane identity. Low-memory WebView creation
        // failure must not lose or duplicate the live conversation.
        final boolean reuse=BrowserContinuity.canReuseChat(primary.getUrl(),lastSafePage.get(primary))&&!recoveryTargets.containsKey(primary);
        WebView fresh=null;
        try{
            fresh=createPane();
            if(reuse){
                paneHost.addView(fresh,0,new LinearLayout.LayoutParams(-1,-1));
                chatPanel=primary;primary=fresh;
                // New work pane stays blank; the original ChatGPT WebView continues.
            }else{
                paneHost.addView(fresh,new LinearLayout.LayoutParams(-1,-1));
                fresh.loadUrl(linkedChat==null?Policy.CHATGPT:linkedChat);
                chatPanel=fresh;
            }
            return true;
        }catch(RuntimeException unavailable){
            if(fresh!=null){
                paneHost.removeView(fresh);pausedPanes.remove(fresh);lastThread.remove(fresh);lastSafePage.remove(fresh);paneErrors.remove(fresh);recoveryTargets.remove(fresh);
                try{fresh.destroy();}catch(RuntimeException ignored){}
            }
            notice.setText("Não foi possível abrir outra página. A página e a sessão atuais foram preservadas. Tente novamente.");
            return false;
        }
    }
    private void confirmReleasePage(){
        final WebView work=primary;
        if(work==null||chatPanel==null||work==chatPanel||(BrowserContinuity.isChatUrl(work.getUrl())||BrowserContinuity.isChatUrl(lastSafePage.get(work)))||!lastSafePage.containsKey(work)){
            notice.setText("Nenhuma página comum para liberar. A conversa ChatGPT será preservada.");return;
        }
        releasePageDialog=new AlertDialog.Builder(this).setTitle("Liberar página de trabalho?")
            .setMessage("Fecha apenas a página comum e libera seu conteúdo da memória. Rascunhos não enviados nessa página podem ser perdidos. A conversa ChatGPT, cookies e dados do Plan-B não serão apagados.")
            .setNegativeButton("Cancelar",null).setPositiveButton("Liberar página",(d,w)->releaseWorkPage(work)).show();
    }
    private void releaseWorkPage(WebView work){
        if(destroyed||work!=primary||work==chatPanel||chatPanel==null||(BrowserContinuity.isChatUrl(work.getUrl())||BrowserContinuity.isChatUrl(lastSafePage.get(work))))return;
        WebView free;
        try{free=createPane();}catch(RuntimeException e){notice.setText("Não foi possível liberar a página. A sessão atual permanece.");return;}
        cancelAttachment(work);paneHost.removeView(work);work.stopLoading();work.destroy();
        pausedPanes.remove(work);lastThread.remove(work);lastSafePage.remove(work);paneErrors.remove(work);recoveryTargets.remove(work);
        primary=free;paneHost.addView(primary,0,new LinearLayout.LayoutParams(-1,-1));
        split=false;activate(chatPanel);layoutPanes();
        notice.setText("Página comum liberada. Conversa ChatGPT preservada.");
    }
    private void setAddress(String value){
        if(!android.text.TextUtils.equals(address.getText(),value))address.setText(value);
    }
    private void activate(WebView selected){
        if(attachmentOwner!=null&&attachmentOwner!=selected)cancelAttachment(attachmentOwner);browser=selected;String url=selected.getUrl();
        String pending=lastSafePage.get(selected);
        setAddress(valid(url)?url:(valid(pending)?pending:(selected==chatPanel?(linkedChat==null?Policy.CHATGPT:linkedChat):"")));
        if(selected==primary&&!valid(url)&&!valid(pending)&&!recoveryTargets.containsKey(selected)&&focused){focused=false;applyFocus();}
        primaryTab.setSelected(selected==primary);chatTab.setSelected(selected==chatPanel);
        primaryTab.setTextColor(selected==primary?0xffe6ae62:0xfff0e4d0);chatTab.setTextColor(selected==chatPanel?0xffe6ae62:0xfff0e4d0);
        refreshNetworkNotice();
        notice.setText(selected==chatPanel?"Painel ChatGPT ativo · sessão WebView compartilhada; sem acesso direto ao banco":(!valid(url)&&!valid(pending)?"Página livre · digite um endereço HTTPS":"Página ativa · sessão WebView compartilhada; sem acesso direto ao banco"));
    }
    private void selectPane(boolean chat){
        hideFavorites();if(chat&&!ensureChat())return;activate(chat?chatPanel:primary);layoutPanes();
    }
    private void toggleSplit(){
        hideFavorites();if(!split){if(!ensureChat())return;activate(browser);}split=!split;layoutPanes();
    }
    private void layoutPanes(){
        if(paneHost==null||primary==null)return;
        boolean wide=getResources().getConfiguration().screenWidthDp>=600;
        paneHost.setOrientation(wide?LinearLayout.HORIZONTAL:LinearLayout.VERTICAL);
        for(WebView w:new WebView[]{primary,chatPanel})if(w!=null){
            w.setVisibility(split||w==browser?View.VISIBLE:View.GONE);
            w.setLayoutParams(split?(wide?new LinearLayout.LayoutParams(0,-1,1):new LinearLayout.LayoutParams(-1,0,1)):new LinearLayout.LayoutParams(-1,-1));
        }
        updatePaneLifecycle();
        splitButton.setText(split?"Uma página":"Dividir");splitButton.setSelected(split);
        primaryTab.setSelected(browser==primary);chatTab.setSelected(browser==chatPanel);
        primaryTab.setTextColor(browser==primary?0xffe6ae62:0xfff0e4d0);chatTab.setTextColor(browser==chatPanel?0xffe6ae62:0xfff0e4d0);
    }
    private void applyFocus(){
        if(focused)hideFavorites();
        for(View v:new View[]{topActions,navControls,captureControls})if(v!=null)v.setVisibility(focused?View.GONE:View.VISIBLE);
        if(prepareButton!=null)prepareButton.setVisibility(!focused&&!Browser.isOperaDetected(this)?View.VISIBLE:View.GONE);
        focusButton.setText(focused?"Mostrar controles":"Modo foco");
        focusButton.setSelected(focused);
    }
    private void updatePaneLifecycle(){
        for(WebView w:new WebView[]{primary,chatPanel})if(w!=null){
            // A streaming ChatGPT conversation must not be explicitly suspended
            // merely because a second pane or a transient Android overlay takes focus.
            boolean visible=BrowserContinuity.keepResumed(w==chatPanel,w.getUrl()==null?lastSafePage.get(w):w.getUrl(),lastThread.get(w),foreground,w.getVisibility()==View.VISIBLE);
            if(visible&&pausedPanes.remove(w))w.onResume();
            else if(!visible&&pausedPanes.add(w))w.onPause();
        }
    }
    private void rememberThread(WebView view,String url){
        String thread=Policy.thread(url);
        if(thread!=null)lastThread.put(view,thread);
        else if(url!=null&&valid(url))lastThread.remove(view);
        String safe=captureUrl(url);if(safe!=null)lastSafePage.put(view,safe);
    }
    private void startNetworkMonitor(){
        connectivity=(ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
        if(connectivity!=null){
            networkCallback=new ConnectivityManager.NetworkCallback(){
                private void changed(){queueNetworkRefresh();}
                @Override public void onAvailable(Network network){changed();}
                @Override public void onLost(Network network){changed();}
                @Override public void onCapabilitiesChanged(Network network,NetworkCapabilities caps){changed();}
            };
            try{connectivity.registerDefaultNetworkCallback(networkCallback);}catch(RuntimeException e){networkCallback=null;}
        }
        refreshNetworkNotice();
    }
    private void refreshNetworkNotice(){
        if(networkNotice==null||destroyed)return;
        String error=paneErrors.get(browser);
        BrowserContinuity.NetworkState state=BrowserContinuity.NetworkState.UNKNOWN;
        try{
            if(connectivity!=null){
                Network n=connectivity.getActiveNetwork();
                NetworkCapabilities c=n==null?null:connectivity.getNetworkCapabilities(n);
                if(n==null)state=BrowserContinuity.NetworkState.OFFLINE;
                else if(c==null||!c.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))state=BrowserContinuity.NetworkState.UNVALIDATED;
                else state=BrowserContinuity.NetworkState.VALIDATED;
            }
        }catch(RuntimeException ignored){}
        networkStatus.observe(state);
        showNetworkState(networkStatus.message(error));
    }
    private void showNetworkState(String state){
        String text=state==null?"":state;
        int visibility=state==null?View.GONE:View.VISIBLE;
        if(!android.text.TextUtils.equals(networkNotice.getText(),text))networkNotice.setText(text);
        if(networkNotice.getVisibility()!=visibility)networkNotice.setVisibility(visibility);
    }
    private void confirmRecovery(){
        final WebView selected=browser;
        if(selected==null)return;
        if(selected==primary&&chatPanel!=null&&!valid(selected.getUrl())&&!lastSafePage.containsKey(selected)&&!recoveryTargets.containsKey(selected)){
            notice.setText("Página livre · informe um endereço HTTPS para navegar.");return;
        }
        final String current=selected.getUrl(),pending=lastSafePage.get(selected),deadTarget=recoveryTargets.get(selected);
        final String target=BrowserContinuity.recoveryAddress(current,lastThread.get(selected),pending,deadTarget,selected==chatPanel,linkedChat);
        if(target==null){notice.setText("Página livre · informe um endereço HTTPS para navegar.");return;}
        recoveryDialog=new AlertDialog.Builder(this).setTitle("Recuperar conexão?")
            .setMessage("Primeiro aguarde a resposta se o ChatGPT ainda estiver processando. Reabrir poderá interromper a resposta atual ou apagar um rascunho não enviado. O endereço será reaberto sem parâmetros de sessão. O Plan-B não reenviará mensagens, não limpará a sessão e não fará isso automaticamente.")
            .setNegativeButton("Aguardar",null).setPositiveButton("Reabrir página",(d,w)->{
                if(destroyed||selected!=browser)return;
                if(!java.util.Objects.equals(current,selected.getUrl())||!java.util.Objects.equals(pending,lastSafePage.get(selected))||!java.util.Objects.equals(deadTarget,recoveryTargets.get(selected))){
                    notice.setText("A página mudou enquanto você aguardava. Confira a conversa antes de recuperar.");return;
                }
                paneErrors.remove(selected);recoveryTargets.remove(selected);
                networkStatus.acknowledge();selected.loadUrl(target);
                refreshNetworkNotice();
            }).show();
    }
    private boolean replaceDeadPane(WebView dead){
        if(dead!=primary&&dead!=chatPanel)return false;
        boolean wasActive=dead==browser,wasChat=dead==chatPanel;
        String target=lastThread.remove(dead);
        String lastPage=lastSafePage.remove(dead);
        if(target==null)target=lastPage;
        paneErrors.remove(dead);recoveryTargets.remove(dead);pausedPanes.remove(dead);
        cancelAttachment(dead);int index=paneHost.indexOfChild(dead);paneHost.removeView(dead);dead.destroy();
        WebView replacement;
        try{replacement=createPane();}catch(RuntimeException failure){
            if(wasChat)chatPanel=null;else primary=null;
            if(wasActive)browser=null;
            Toast.makeText(this,"Navegador indisponível. Volte ao Plan-B e abra novamente.",Toast.LENGTH_LONG).show();
            finish();return true;
        }
        if(wasChat)chatPanel=replacement;else primary=replacement;
        if(wasActive)browser=replacement;
        paneHost.addView(replacement,Math.max(0,index),new LinearLayout.LayoutParams(-1,-1));
        String recover=BrowserContinuity.recoveryAddress(null,null,target,null,wasChat,linkedChat);
        if(recover!=null){
            recoveryTargets.put(replacement,recover);
            if(Policy.thread(recover)!=null)lastThread.put(replacement,recover);
            paneErrors.put(replacement,"Página interrompida pelo Android. Toque em Recuperar conexão para reabrir.");
        }else paneErrors.put(replacement,"Página interrompida pelo Android. Informe um endereço HTTPS para navegar.");
        // Other panes may share the failed renderer. Wait until its callbacks finish.
        paneHost.post(()->{if(!destroyed){layoutPanes();if(browser!=null)activate(browser);refreshNetworkNotice();}});
        return true;
    }
    @Override public void onConfigurationChanged(Configuration config){super.onConfigurationChanged(config);hideFavorites();layoutPanes();}
    private void button(LinearLayout row,String name,Runnable click){Button b=new Button(this);b.setText(name);b.setOnClickListener(v->click.run());row.addView(b);}
    private void navigate(String url){if(!valid(url)){notice.setText("Informe um endereço HTTPS válido.");return;}recoveryTargets.remove(browser);paneErrors.remove(browser);networkStatus.acknowledge();rememberThread(browser,url);setAddress(url);address.clearFocus();browser.loadUrl(url);refreshNetworkNotice();}
    private int dp(int value){return Math.round(getResources().getDisplayMetrics().density*value);}
    private String currentUrl(){String url=browser.getUrl();return valid(url)?url:Policy.CHATGPT;}
    private void hideFavorites(){sidebar.setVisibility(View.GONE);}
    private void toggleFavorites(){
        if(sidebar.getVisibility()==View.VISIBLE){hideFavorites();return;}
        renderFavorites();sidebar.setVisibility(View.VISIBLE);
        // Preserve a useful browser width; favorites are a full-width drawer on narrow phones.
        android.view.ViewGroup.LayoutParams layout=sidebar.getLayoutParams();
        layout.width=getResources().getConfiguration().screenWidthDp<600?getResources().getDisplayMetrics().widthPixels:dp(216);
        sidebar.setLayoutParams(layout);
    }
    private void menuButton(String text,Runnable action){Button b=new Button(this);b.setText(text);b.setAllCaps(false);b.setOnClickListener(v->action.run());favoriteList.addView(b,new LinearLayout.LayoutParams(-1,-2));}
    private void renderFavorites(){
        favoriteList.removeAllViews();
        TextView heading=new TextView(this);heading.setText("Meus aplicativos");heading.setTextSize(19);heading.setTextColor(0xffe6ae62);heading.setPadding(4,8,4,12);favoriteList.addView(heading);
        menuButton("Fechar aplicativos",this::hideFavorites);
        menuButton("Preparar Opera",()->{hideFavorites();prepareOpera(currentUrl());});
        try{
            List<FavoriteApps.App> apps=favorites.load();
            menuButton("+ Adicionar aplicativo",()->editFavorite(null,false));
            menuButton("Fixar página atual",()->editFavorite(null,true));
            for(FavoriteApps.App app:apps){
                LinearLayout row=new LinearLayout(this);row.setOrientation(LinearLayout.HORIZONTAL);
                Button launch=new Button(this);launch.setAllCaps(false);launch.setText(app.name);launch.setContentDescription(app.name+" · "+FavoriteApps.engineLabel(app.engine));launch.setOnClickListener(v->launchFavorite(app));
                row.addView(launch,new LinearLayout.LayoutParams(0,-2,1));
                Button settings=new Button(this);settings.setText("⋯");settings.setContentDescription("Editar "+app.name);settings.setOnClickListener(v->editFavorite(app,false));
                row.addView(settings,new LinearLayout.LayoutParams(dp(52),-2));favoriteList.addView(row);
                TextView mode=new TextView(this);mode.setText(FavoriteApps.engineLabel(app.engine));mode.setTextColor(0xffc1b19b);mode.setTextSize(12);mode.setPadding(dp(8),0,0,dp(4));favoriteList.addView(mode);
            }
        }catch(Exception e){TextView error=new TextView(this);error.setText("Favoritos indisponíveis. Dados preservados; feche e tente novamente.");error.setTextColor(0xffe6ae62);favoriteList.addView(error);}
    }
    private void launchFavorite(FavoriteApps.App app){
        String target=app.id.equals("chatgpt")&&app.url.equals("https://chatgpt.com/")&&linkedChat!=null?linkedChat:app.url;
        hideFavorites();
        if(FavoriteApps.OPERA.equals(app.engine))openOpera(target,true);
        else if(FavoriteApps.CHROME.equals(app.engine))Browser.openExternal(this,target,true);
        else navigate(target);
    }
    private void editFavorite(FavoriteApps.App existing,boolean pin){
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(dp(20),dp(8),dp(20),dp(12));
        EditText name=new EditText(this);name.setSingleLine(true);name.setHint("Nome do aplicativo");
        EditText url=new EditText(this);url.setSingleLine(true);url.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);url.setHint("Endereço HTTPS");
        if(existing!=null){name.setText(existing.name);url.setText(existing.url);}
        else if(pin){String clean=captureUrl(browser.getUrl());if(clean!=null)url.setText(clean);String title=browser.getTitle();if(title!=null)name.setText(title.substring(0,Math.min(60,title.length())));}
        final String[] modes={FavoriteApps.OPERA,FavoriteApps.INTERNAL,FavoriteApps.CHROME};
        Spinner engine=new Spinner(this);ArrayAdapter<String> adapter=new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"Opera integrado","Navegador interno","Chrome"});engine.setAdapter(adapter);
        if(existing!=null)for(int i=0;i<modes.length;i++)if(modes[i].equals(existing.engine))engine.setSelection(i);
        form.addView(name);form.addView(url);form.addView(engine);
        TextView info=new TextView(this);info.setText("Salva apenas nome, endereço e navegador; parâmetros e fragmentos são removidos. Não inclua senhas ou tokens no caminho.");form.addView(info);
        AlertDialog.Builder builder=new AlertDialog.Builder(this).setTitle(existing==null?"Adicionar aplicativo":"Editar aplicativo").setView(form).setNegativeButton("Cancelar",null).setPositiveButton("Salvar aplicativo",null);
        if(existing!=null)builder.setNeutralButton("Excluir",null);
        favoriteDialog=builder.create();favoriteDialog.show();
        favoriteDialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            try{favorites.save(existing==null?null:existing.id,name.getText().toString(),url.getText().toString(),modes[engine.getSelectedItemPosition()]);favoriteDialog.dismiss();renderFavorites();}
            catch(Exception e){info.setText(e instanceof IllegalArgumentException?e.getMessage():"Não foi possível salvar. Dados preservados.");}
        });
        if(existing!=null)favoriteDialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v->{
            favoriteDialog.dismiss();
            favoriteDialog=new AlertDialog.Builder(this).setTitle("Excluir "+existing.name+"?").setMessage("Apenas o atalho será removido. Sua conta e seus dados não serão alterados.").setNegativeButton("Cancelar",null).setPositiveButton("Excluir atalho",(d,w)->{try{favorites.remove(existing.id);renderFavorites();}catch(Exception e){notice.setText("Não foi possível excluir o atalho.");}}).show();
        });
    }
    private void openOpera(String target,boolean integrated){
        if(integrated&&Browser.openOperaTab(this,target)){notice.setText("Aba do Opera solicitada. Use Voltar para retornar ao Plan-B.");return;}
        if(!integrated&&Browser.openOperaFull(this,target)){notice.setText("Opera completo aberto. Use Voltar para retornar ao Plan-B.");return;}
        AlertDialog.Builder b=new AlertDialog.Builder(this).setTitle(integrated?"Opera integrado indisponível":"Opera completo indisponível")
            .setMessage(integrated?"O Opera instalado não anunciou suporte compatível a abas integradas, ou não está instalado. Escolha outra opção explicitamente.":"Instale o Opera oficial ou use o navegador interno. Nenhum outro aplicativo foi aberto.")
            .setNegativeButton("Cancelar",null).setPositiveButton("Navegador interno",(d,w)->navigate(target));
        if(!Browser.isOperaDetected(this))b.setNeutralButton("Preparar Opera",(d,w)->prepareOpera(target));
        else if(integrated)b.setNeutralButton("Abrir Opera completo",(d,w)->openOpera(target,false));
        providerDialog=b.show();
    }
    @Override protected void onResume(){
        super.onResume();foreground=true;updatePaneLifecycle();applyFocus();refreshNetworkNotice();
    }
    @Override protected void onPause(){foreground=false;updatePaneLifecycle();super.onPause();}
    private void prepareOpera(String target){
        if(operaSetup==null)return;
        AlertDialog.Builder b=new AlertDialog.Builder(this).setTitle("Preparar Opera").setNegativeButton("Fechar",null);
        if(Browser.isOperaDetected(this)){
            setupDialog=b.setMessage("Opera detectado no Android. A integração usa a sessão do aplicativo oficial quando há suporte a Custom Tabs.")
                .setPositiveButton("Opera integrado",(d,w)->openOpera(target,true))
                .setNeutralButton("Opera completo",(d,w)->openOpera(target,false)).show();return;
        }
        OperaSetup.Progress progress=operaSetup.progress();
        boolean direct=OperaSetup.directUrl()!=null,canEnqueue=OperaDownloadPolicy.canEnqueue(progress.state);
        String message="Você pode obter o Opera oficial sem a Play Store. O aplicativo será separado e o Android pedirá sua confirmação. O Plan-B não instalará nada automaticamente.\n\n"+progress.description();
        if(direct&&canEnqueue){
            message+="\n\nBaixar APK oficial de download.opera.com. Usa internet (inclusive dados móveis), sem roaming. Após baixar, toque na notificação do Android ou abra Downloads. Não instale se o Android indicar risco.";
            b.setPositiveButton("Baixar APK oficial",(d,w)->{notice.setText(operaSetup.enqueue());prepareOpera(target);});
            b.setNeutralButton("Site oficial",(d,w)->officialOperaSite());
        }else if(progress.state==OperaDownloadPolicy.State.UNKNOWN){
            b.setPositiveButton("Site oficial",(d,w)->officialOperaSite());
            b.setNeutralButton("Ver Downloads",(d,w)->{if(!operaSetup.openDownloads())notice.setText("Abra Downloads no gerenciador de arquivos do Android.");});
        }else if(progress.state!=OperaDownloadPolicy.State.NONE&&progress.state!=OperaDownloadPolicy.State.FAILED){
            b.setPositiveButton("Ver Downloads",(d,w)->{if(!operaSetup.openDownloads())notice.setText("Abra Downloads no gerenciador de arquivos do Android.");});
            b.setNeutralButton("Atualizar estado",(d,w)->prepareOpera(target));
            message+="\n\nVolte ao Plan-B depois da instalação e selecione Opera integrado.";
        }else{
            message+="\n\nO download direto validado pelo fornecedor é ARM64 e requer Android 10 ou superior neste fluxo. Para este aparelho, use o site oficial www.opera.com/download e escolha a opção sem Google Play.";
            b.setPositiveButton("Site oficial",(d,w)->officialOperaSite());
            b.setNeutralButton("Ver Downloads",(d,w)->{if(!operaSetup.openDownloads())notice.setText("Abra Downloads no gerenciador de arquivos do Android.");});
        }
        setupDialog=b.setMessage(message).show();
    }
    private void officialOperaSite(){
        if(!operaSetup.openOfficialPage())notice.setText("Acesse https://www.opera.com/download em um navegador e selecione o download Android oficial.");
    }
    // Drop query and fragment: they can contain OAuth/session tokens and other sensitive parameters.
    static String captureUrl(String raw){
        if(raw==null||raw.length()>4096||!valid(raw))return null;
        try{URI u=new URI(raw);String path=u.getRawPath();String clean="https://"+u.getHost()+(path==null||path.isEmpty()?"/":path);
            return clean.length()<=2048?clean:null;
        }catch(Exception e){return null;}
    }
    private void capturePage(){
        String url=captureUrl(browser.getUrl());
        if(url==null){notice.setText("Abra uma página HTTPS antes de guardar.");return;}
        String pageTitle=browser.getTitle();pageTitle=pageTitle==null?"":pageTitle.trim();final String title=pageTitle.substring(0,Math.min(160,pageTitle.length()));
        captureDialog=new AlertDialog.Builder(this).setTitle("Guardar página no Plan-B?")
            .setMessage((title.isEmpty()?"Página":title)+"\n\n"+url+"\n\nSomente título e endereço serão salvos; parâmetros e fragmentos são removidos. Nenhum cookie ou senha será lido.")
            .setNegativeButton("Cancelar",null).setPositiveButton("Guardar e voltar",(d,w)->{
                android.content.ComponentName caller=getCallingActivity();
                if(caller!=null&&caller.getClassName().equals("com.planb.personal.LocalWorkspaceActivity")){
                    setResult(RESULT_OK,new Intent().putExtra("captureUrl",url).putExtra("captureTitle",title));finish();
                }else startActivity(new Intent(this,MainActivity.class).setAction(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,url));
            }).show();
    }
    private void external(boolean chrome){String url=browser.getUrl();if(!valid(url))url=Policy.CHATGPT;final String target=url;new AlertDialog.Builder(this).setTitle(chrome?"Abrir no Chrome?":"Abrir no Opera?").setMessage("A sessão do navegador externo é separada. O site pode solicitar login novamente.").setNegativeButton("Cancelar",null).setPositiveButton("Abrir",(d,w)->Browser.openExternal(this,target,chrome)).show();}
    @Override public void onBackPressed(){if(sidebar!=null&&sidebar.getVisibility()==View.VISIBLE){hideFavorites();return;}if(browser!=null&&browser.canGoBack())browser.goBack();else super.onBackPressed();}
    @Override protected void onDestroy(){destroyed=true;cancelAttachment(null);networkHandler.removeCallbacks(networkRefresh);if(connectivity!=null&&networkCallback!=null){try{connectivity.unregisterNetworkCallback(networkCallback);}catch(RuntimeException ignored){}networkCallback=null;}if(releasePageDialog!=null){releasePageDialog.dismiss();releasePageDialog=null;}if(recoveryDialog!=null){recoveryDialog.dismiss();recoveryDialog=null;}if(captureDialog!=null){captureDialog.dismiss();captureDialog=null;}if(favoriteDialog!=null){favoriteDialog.dismiss();favoriteDialog=null;}if(providerDialog!=null){providerDialog.dismiss();providerDialog=null;}if(setupDialog!=null){setupDialog.dismiss();setupDialog=null;}for(WebView w:new WebView[]{primary,chatPanel})if(w!=null){w.stopLoading();paneHost.removeView(w);w.destroy();}pausedPanes.clear();lastThread.clear();lastSafePage.clear();paneErrors.clear();recoveryTargets.clear();browser=primary=chatPanel=null;super.onDestroy();}
}
