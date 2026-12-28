package com.planb.personal;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.graphics.Color;
import android.net.Uri;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;
import java.io.ByteArrayInputStream;
import java.util.HashMap;
import java.util.Map;

/** Displays the very same PC React bundle. Never hosts ChatGPT or injects credentials into pages. */
public final class WorkspaceActivity extends Activity {
    private WebView web;
    private TextView status;
    private String origin,token;
    private boolean openingChat=false;
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        origin=getIntent().getStringExtra("origin");token=getIntent().getStringExtra("token");
        getIntent().removeExtra("token");
        if(!Policy.origin(origin)||!Policy.token(token)){finish();return;}
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(0xff151310);
        root.setOnApplyWindowInsetsListener((v,i)->{
            if(android.os.Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(s.left,s.top,s.right,s.bottom);}
            else v.setPadding(0,i.getSystemWindowInsetTop(),0,i.getSystemWindowInsetBottom());return i;
        });
        Button back=new Button(this);back.setText("Voltar · captura offline / ChatGPT");back.setOnClickListener(v->finish());root.addView(back);
        Button chat=new Button(this);chat.setText("ChatGPT · abrir conversa do PC no Opera");chat.setOnClickListener(v->openChat());root.addView(chat);
        status=new TextView(this);status.setTextColor(0xffe6ae62);status.setPadding(12,8,12,8);status.setText("Conectando ao painel do PC…");root.addView(status);
        web=new WebView(this);web.setBackgroundColor(0xff151310);root.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(root);
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);settings.setJavaScriptCanOpenWindowsAutomatically(false);settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        // React uses confirmation dialogs for destructive edits. Keep those real
        // confirmations available; never grant microphone/camera or popups implicitly.
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onJsAlert(WebView v,String url,String message,JsResult result){
                if(!allowed(Uri.parse(url))){result.cancel();return true;}
                new AlertDialog.Builder(WorkspaceActivity.this).setTitle("Plan-B").setMessage(message)
                    .setPositiveButton("OK",(d,w)->result.confirm()).setOnCancelListener(d->result.cancel()).show();return true;
            }
            @Override public boolean onJsConfirm(WebView v,String url,String message,JsResult result){
                if(!allowed(Uri.parse(url))){result.cancel();return true;}
                new AlertDialog.Builder(WorkspaceActivity.this).setTitle("Confirmar no Plan-B").setMessage(message)
                    .setPositiveButton("Confirmar",(d,w)->result.confirm()).setNegativeButton("Cancelar",(d,w)->result.cancel())
                    .setOnCancelListener(d->result.cancel()).show();return true;
            }
            @Override public boolean onJsPrompt(WebView v,String url,String message,String defaultValue,JsPromptResult result){
                if(!allowed(Uri.parse(url))){result.cancel();return true;}
                EditText editor=new EditText(WorkspaceActivity.this);editor.setText(defaultValue);
                new AlertDialog.Builder(WorkspaceActivity.this).setTitle("Plan-B").setMessage(message).setView(editor)
                    .setPositiveButton("Confirmar",(d,w)->result.confirm(editor.getText().toString())).setNegativeButton("Cancelar",(d,w)->result.cancel())
                    .setOnCancelListener(d->result.cancel()).show();return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request){request.deny();}
        });
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){if(r.isForMainFrame()&&allowed(r.getUrl())&&"/chatgpt-workspace.html".equals(r.getUrl().getPath())){openChat();return true;}return !allowed(r.getUrl())||r.isForMainFrame()&&!"/workspace".equals(r.getUrl().getPath());}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                if(!allowed(r.getUrl()))return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",new HashMap<>(),new ByteArrayInputStream(new byte[0]));
                return null;
            }
            @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){if(r.isForMainFrame())unavailable("PC indisponível. Confira o Tailscale e a ponte, ou volte à captura offline.");}
            @Override public void onReceivedHttpError(WebView v,WebResourceRequest r,WebResourceResponse response){if(r.isForMainFrame())unavailable("Painel recusado. No Desktop, autorize o painel compartilhado e gere outro vínculo.");}
            @Override public void onReceivedSslError(WebView v,SslErrorHandler handler,android.net.http.SslError err){handler.cancel();unavailable("Certificado HTTPS não confiável. Verifique a ponte privada.");}
            @Override public void onPageFinished(WebView v,String url){if(status.getText().toString().startsWith("Conectando")){status.setText("Banco central do PC · acesso privado");}}
        });
        Map<String,String> headers=new HashMap<>();headers.put("Authorization","Bearer "+token);
        web.loadUrl(origin+"/workspace",headers);
    }
    private void openChat(){
        if(openingChat)return;openingChat=true;
        status.setText("Consultando conversa vinculada no PC…");
        new Thread(()->{String url=null;try{url=Bridge.workspaceThread(origin,token);}catch(Exception ignored){}
            final String target=url;runOnUiThread(()->{
                if(isFinishing()||isDestroyed())return;openingChat=false;
                if(target==null){status.setText("Não consegui consultar o vínculo do PC. Confira a ponte ou volte à captura offline.");return;}
                status.setText("Banco central do PC · acesso privado");
                Browser.open(this,target);
            });
        },"planb-chatgpt-link").start();
    }
    private boolean allowed(Uri u){return u!=null&&"https".equals(u.getScheme())&&u.getPort()==-1&&u.getUserInfo()==null&&origin.equals("https://"+u.getHost());}
    private void unavailable(String message){status.setText(message);web.setVisibility(View.GONE);}
    @Override protected void onDestroy(){if(web!=null){web.stopLoading();web.destroy();web=null;}super.onDestroy();}
}
