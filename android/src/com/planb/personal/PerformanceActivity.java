package com.planb.personal;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Debug;
import android.os.SystemClock;
import android.view.WindowInsets;
import android.webkit.WebView;
import android.widget.*;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** One-shot local measurements. No WebView creation, storage writes, telemetry or polling. */
public final class PerformanceActivity extends Activity {
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private TextView result;
    private Button refresh,copy;
    private boolean dead;
    private String snapshot="";
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        ScrollView scroll=new ScrollView(this);LinearLayout root=new LinearLayout(this);root.setOrientation(1);root.setPadding(24,24,24,24);scroll.addView(root);
        scroll.setOnApplyWindowInsetsListener((v,i)->{if(Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(s.left,s.top,s.right,s.bottom);}else v.setPadding(0,i.getSystemWindowInsetTop(),0,i.getSystemWindowInsetBottom());return i;});
        setContentView(scroll);
        label(root,"Desempenho do Plan-B",25,0xffe6ae62);
        label(root,"Amostra local sob demanda. Nenhum dado pessoal é coletado ou enviado. A RAM disponível varia, e o processo WebView pode usar memória separada.",16,0xffded6ca);
        result=label(root,"Preparando diagnóstico…",16,0xffded6ca);
        refresh=button(root,"Medir agora",this::measure);
        copy=button(root,"Copiar diagnóstico",()->{if(snapshot.isEmpty())return;ClipboardManager c=(ClipboardManager)getSystemService(CLIPBOARD_SERVICE);if(c!=null){c.setPrimaryClip(ClipData.newPlainText("Plan-B diagnóstico",snapshot));Toast.makeText(this,"Diagnóstico copiado.",Toast.LENGTH_SHORT).show();}});
        copy.setEnabled(false);
        button(root,"Atualizações",()->HomeMode.openRecovery(this));
        button(root,"Voltar",this::finish);
        label(root,"A memória expandida do aparelho não é RAM física. Estas medidas não são benchmark nem previsão da velocidade do ChatGPT.",14,0xffc1b19b);
        measure();
    }
    private TextView label(LinearLayout parent,String text,int size,int color){TextView t=new TextView(this);t.setText(text);t.setTextSize(size);t.setTextColor(color);t.setPadding(0,10,0,10);parent.addView(t);return t;}
    private Button button(LinearLayout parent,String text,Runnable action){Button b=new Button(this);b.setAllCaps(false);b.setText(text);b.setOnClickListener(v->action.run());parent.addView(b,new LinearLayout.LayoutParams(-1,-2));return b;}
    private static String mib(long bytes){return String.format(Locale.ROOT,"%.0f MiB",bytes/1048576.0);}
    private void measure(){
        refresh.setEnabled(false);copy.setEnabled(false);result.setText("Medindo…");
        worker.execute(()->{
            String summary;
            try{
                long start=SystemClock.elapsedRealtime();
                ActivityManager manager=(ActivityManager)getSystemService(ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo mi=new ActivityManager.MemoryInfo();manager.getMemoryInfo(mi);
                Debug.MemoryInfo process=new Debug.MemoryInfo();Debug.getMemoryInfo(process);
                Runtime jvm=Runtime.getRuntime();
                String web="indisponível";
                try{PackageInfo info=WebView.getCurrentWebViewPackage();if(info!=null)web=info.versionName;}catch(RuntimeException ignored){}
                summary="Plan-B Alpha "+BuildVersion.ALPHA+" · Android API "+Build.VERSION.SDK_INT
                    +"\nRAM total informada pelo Android: "+mib(mi.totalMem)
                    +"\nRAM disponível: "+mib(mi.availMem)
                    +"\nPressão de memória: "+(mi.lowMemory?"sim":"não detectada")
                    +"\nProcesso Plan-B (PSS aproximado): "+mib(process.getTotalPss()*1024L)
                    +"\nHeap Java usado / limite: "+mib(jvm.totalMemory()-jvm.freeMemory())+" / "+mib(jvm.maxMemory())
                    +"\nArmazenamento privado livre: "+mib(getFilesDir().getUsableSpace())
                    +"\nWebView: "+web
                    +"\nTempo de coleta: "+(SystemClock.elapsedRealtime()-start)+" ms"
                    +"\nPSS não inclui necessariamente os processos renderizadores separados.";
            }catch(RuntimeException e){summary="Diagnóstico indisponível. Tente medir novamente.";}
            final String ready=summary;
            runOnUiThread(()->{if(dead)return;snapshot=ready;result.setText(ready);refresh.setEnabled(true);copy.setEnabled(ready.startsWith("Plan-B Alpha"));});
        });
    }
    @Override protected void onDestroy(){dead=true;worker.shutdownNow();super.onDestroy();}
}
