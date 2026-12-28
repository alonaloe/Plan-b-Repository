package com.planb.personal;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;
import java.net.URI;

/** Separate browser surface. No PlanBLocal bridge, no account/cookie extraction, no app-link intents. */
public final class InternalBrowserActivity extends Activity {
    private WebView browser;
    private EditText address;
    private TextView notice;
    private AlertDialog captureDialog;
    private static boolean valid(String url){
        try{URI u=new URI(url);String h=u.getHost();return "https".equals(u.getScheme())&&h!=null&&u.getUserInfo()==null&&!h.equalsIgnoreCase("planb.local")&&!h.equalsIgnoreCase("localhost")&&!h.endsWith(".localhost")&&u.getPort()==-1;}
        catch(Exception e){return false;}
    }
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(0xff151310);
        root.setOnApplyWindowInsetsListener((v,i)->{if(android.os.Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(s.left,s.top,s.right,s.bottom);}else v.setPadding(0,i.getSystemWindowInsetTop(),0,i.getSystemWindowInsetBottom());return i;});
        HorizontalScrollView sc=new HorizontalScrollView(this);LinearLayout actions=new LinearLayout(this);sc.addView(actions);root.addView(sc);
        button(actions,"Plan-B",this::finish);button(actions,"Voltar",()->{if(browser.canGoBack())browser.goBack();});button(actions,"Recarregar",()->browser.reload());
        button(actions,"Opera",()->external(false));button(actions,"Chrome",()->external(true));
        LinearLayout nav=new LinearLayout(this);address=new EditText(this);address.setSingleLine(true);address.setHint("Endereço HTTPS");address.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);nav.addView(address,new LinearLayout.LayoutParams(0,-2,1));button(nav,"Ir",()->navigate(address.getText().toString().trim()));root.addView(nav);
        LinearLayout capture=new LinearLayout(this);button(capture,"Guardar página",this::capturePage);root.addView(capture);
        notice=new TextView(this);notice.setTextColor(0xffe6ae62);notice.setPadding(12,6,12,6);notice.setText("Navegador interno Plan-B · sessão própria, sem acesso ao banco");root.addView(notice);
        browser=new WebView(this);root.addView(browser,new LinearLayout.LayoutParams(-1,0,1));setContentView(root);
        WebSettings s=browser.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setSupportMultipleWindows(false);s.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(browser,false);
        browser.setWebChromeClient(new WebChromeClient(){@Override public void onPermissionRequest(PermissionRequest request){request.deny();}});
        browser.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){if(valid(r.getUrl().toString()))return false;if(r.isForMainFrame())notice.setText("Abertura de aplicativo externo bloqueada. Use Opera ou Chrome explicitamente.");return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){String host=r.getUrl().getHost();if("planb.local".equalsIgnoreCase(host))return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",new java.util.HashMap<>(),new java.io.ByteArrayInputStream(new byte[0]));return null;}
            @Override public void onReceivedSslError(WebView v,SslErrorHandler h,android.net.http.SslError e){h.cancel();notice.setText("Certificado HTTPS inválido. Conexão bloqueada.");}
            @Override public void onPageFinished(WebView v,String url){if(valid(url))address.setText(url);}
        });
        String requested=getIntent().getStringExtra("url");getIntent().removeExtra("url");navigate(valid(requested)?requested:Policy.CHATGPT);
    }
    private void button(LinearLayout row,String name,Runnable click){Button b=new Button(this);b.setText(name);b.setOnClickListener(v->click.run());row.addView(b);}
    private void navigate(String url){if(!valid(url)){notice.setText("Informe um endereço HTTPS válido.");return;}address.setText(url);browser.loadUrl(url);}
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
    @Override public void onBackPressed(){if(browser!=null&&browser.canGoBack())browser.goBack();else super.onBackPressed();}
    @Override protected void onDestroy(){if(captureDialog!=null){captureDialog.dismiss();captureDialog=null;}if(browser!=null){browser.stopLoading();browser.destroy();browser=null;}super.onDestroy();}
}
