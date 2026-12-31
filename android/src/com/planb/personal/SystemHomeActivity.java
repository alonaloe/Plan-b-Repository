package com.planb.personal;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.os.Bundle;
import android.provider.Settings;
import android.view.WindowInsets;
import android.widget.*;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Locale;

/** Optional, native Android launcher. This safety surface never opens a WebView or database. */
public final class SystemHomeActivity extends Activity {
    private TextView status;
    private LinearLayout apps;
    private Button appsToggle;
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        getWindow().setStatusBarColor(0xff151310);getWindow().setNavigationBarColor(0xff151310);
        ScrollView scroll=new ScrollView(this);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(dp(20),dp(20),dp(20),dp(20));root.setBackgroundColor(0xff151310);
        scroll.setOnApplyWindowInsetsListener((v,i)->{if(android.os.Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(s.left,s.top,s.right,s.bottom);}else v.setPadding(0,i.getSystemWindowInsetTop(),0,i.getSystemWindowInsetBottom());return i;});
        scroll.addView(root);setContentView(scroll);
        label(root,"Plan-B",32,0xffe6ae62);
        status=label(root,"",16,0xffded6ca);
        button(root,"Abrir Plan-B",()->startActivity(new Intent(this,LocalWorkspaceActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)));
        button(root,"Atualizações",()->HomeMode.openRecovery(this));
        button(root,"Desempenho",()->startActivity(new Intent(this,PerformanceActivity.class)));
        button(root,"Voltar ao Android / trocar tela inicial",()->HomeMode.choose(this));
        button(root,"Configurações do Android",()->{try{startActivity(new Intent(Settings.ACTION_SETTINGS));}catch(RuntimeException e){Toast.makeText(this,"Configurações indisponíveis.",Toast.LENGTH_LONG).show();}});
        appsToggle=button(root,"Mostrar aplicativos",this::toggleApps);
        apps=new LinearLayout(this);apps.setOrientation(LinearLayout.VERTICAL);apps.setVisibility(android.view.View.GONE);root.addView(apps);
        label(root,"Tela inicial opcional · Android permanece ativo · Alpha "+BuildVersion.ALPHA,13,0xffc1b19b);
    }
    private void toggleApps(){
        if(apps.getVisibility()==android.view.View.VISIBLE){apps.setVisibility(android.view.View.GONE);appsToggle.setText("Mostrar aplicativos");return;}
        renderApps();apps.setVisibility(android.view.View.VISIBLE);appsToggle.setText("Ocultar aplicativos");
    }
    private void renderApps(){
        apps.removeAllViews();
        Intent launcher=new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        ArrayList<ResolveInfo> entries=new ArrayList<>();
        try{
            for(ResolveInfo r:getPackageManager().queryIntentActivities(launcher,0)){
                if(r.activityInfo!=null&&r.activityInfo.exported&&r.activityInfo.enabled&&!getPackageName().equals(r.activityInfo.packageName))entries.add(r);
            }
        }catch(RuntimeException ignored){}
        entries.sort((a,b)->a.loadLabel(getPackageManager()).toString().toLowerCase(Locale.ROOT).compareTo(b.loadLabel(getPackageManager()).toString().toLowerCase(Locale.ROOT)));
        HashSet<ComponentName> seen=new HashSet<>();
        for(ResolveInfo r:entries){
            ComponentName c=new ComponentName(r.activityInfo.packageName,r.activityInfo.name);
            if(!seen.add(c))continue;
            Button app=button(apps,r.loadLabel(getPackageManager()).toString(),()->{
                try{startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setComponent(c).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED));}
                catch(RuntimeException e){Toast.makeText(this,"Aplicativo indisponível.",Toast.LENGTH_SHORT).show();renderApps();}
            });
            app.setContentDescription(r.loadLabel(getPackageManager()).toString());
        }
        if(seen.isEmpty())label(apps,"Nenhum outro aplicativo visível neste perfil.",15,0xffded6ca);
    }
    private int dp(int value){return Math.round(value*getResources().getDisplayMetrics().density);}
    private TextView label(LinearLayout parent,String text,int size,int color){TextView v=new TextView(this);v.setText(text);v.setTextSize(size);v.setTextColor(color);v.setPadding(0,dp(8),0,dp(8));parent.addView(v);return v;}
    private Button button(LinearLayout parent,String text,Runnable action){Button b=new Button(this);b.setAllCaps(false);b.setText(text);b.setMinHeight(dp(48));b.setOnClickListener(v->action.run());parent.addView(b,new LinearLayout.LayoutParams(-1,-2));return b;}
    @Override protected void onResume(){super.onResume();if(status!=null)status.setText(HomeMode.isSelected(this)?"Modo sistema ativo · tela inicial Plan-B":"Plan-B não é a tela inicial selecionada.");if(apps!=null&&apps.getVisibility()==android.view.View.VISIBLE)renderApps();}
}
