package com.planb.personal;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.WindowInsets;
import android.widget.*;
import java.io.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Fetches a fixed public signed manifest or checks local documents. Does not install APKs. */
public final class ReleaseControlActivity extends Activity {
    private static final int MANIFEST=171,APK=172,EXPORT=173;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private TextView status,details;
    private Button importManifest,verifyApk,openBuild,checkChannel,exportApk;
    private CheckBox autoCheck;
    private ReleaseManifest selected;
    private long installed;
    private volatile boolean dead;
    private File staged;
    private boolean working;
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        try{installed=getPackageManager().getPackageInfo(getPackageName(),0).versionCode;}catch(Exception e){installed=0;}
        ScrollView scroll=new ScrollView(this);LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(22,20,22,22);scroll.addView(root);
        scroll.setOnApplyWindowInsetsListener((v,i)->{if(android.os.Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(s.left,s.top,s.right,s.bottom);}else v.setPadding(0,i.getSystemWindowInsetTop(),0,i.getSystemWindowInsetBottom());return i;});
        setContentView(scroll);
        label(root,"Central de desenvolvimento",24,true);
        label(root,"Versão instalada: "+(installed>0?"Alpha "+installed:"não identificada"),18,true);
        label(root,"Acompanhe o projeto e confira arquivos de atualização assinados. Consulte o canal público assinado ou selecione arquivos locais. Nenhum APK é instalado automaticamente.",15,false);
        label(root,"Verificação de atualização",20,true);
        checkChannel=button(root,"Buscar atualização",this::checkOnline);
        autoCheck=new CheckBox(this);autoCheck.setText("Consultar ao abrir esta central");autoCheck.setTextColor(0xffded6ca);
        autoCheck.setChecked(getPreferences(MODE_PRIVATE).getBoolean("auto_check",false));root.addView(autoCheck);
        autoCheck.setOnCheckedChangeListener((button,checked)->getPreferences(MODE_PRIVATE).edit().putBoolean("auto_check",checked).apply());
        importManifest=button(root,"Selecionar manifesto assinado",()->pick(MANIFEST));
        details=label(root,"Nenhum manifesto selecionado.",15,false);
        openBuild=button(root,"Abrir compilação do manifesto",()->{if(selected!=null)browse(selected.ciUrl());});openBuild.setEnabled(false);
        verifyApk=button(root,"Conferir arquivo APK",()->pick(APK));verifyApk.setEnabled(false);
        exportApk=button(root,"Salvar APK verificado",this::pickExport);exportApk.setEnabled(false);
        status=label(root,"Nenhuma atualização instalada por esta central.",15,true);
        label(root,"O arquivo conferido será preparado numa cópia privada temporária. Salve essa cópia em Downloads após verificar. A instalação continua manual, com confirmação do Android.",15,false);
        label(root,"Obter o APK assinado",20,true);
        button(root,"Abrir biblioteca fora do Plan-B",()->HomeMode.openLibrary(this));
        button(root,"Copiar endereço da biblioteca",()->HomeMode.copyLibrary(this));
        label(root,"A biblioteca exige sua conta para baixar os APKs assinados. Se a conversa não carregar, abra a biblioteca em outro aplicativo. Os artefatos brutos do GitHub não são o APK assinado recomendado.",15,false);
        button(root,"Repositório GitHub (código)",()->browse("https://github.com/alonaloe/Plan-b-Repository"));
        button(root,"Compilações GitHub (diagnóstico)",()->browse("https://github.com/alonaloe/Plan-b-Repository/actions"));
        button(root,"Desempenho do telefone",()->startActivity(new Intent(this,PerformanceActivity.class)));
        button(root,"Modo sistema / voltar ao Android",()->HomeMode.choose(this));
        label(root,"Antes de instalar uma versão, exporte os dados pessoais e favoritos. Nenhum registro, conversa ou credencial é enviado ao GitHub por esta tela.",15,false);
        if(autoCheck.isChecked())checkOnline();
    }
    private TextView label(LinearLayout parent,String s,int size,boolean accent){TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(accent?0xffe6ae62:0xffded6ca);t.setPadding(0,12,0,12);parent.addView(t);return t;}
    private Button button(LinearLayout parent,String title,Runnable action){Button b=new Button(this);b.setText(title);b.setAllCaps(false);b.setOnClickListener(v->action.run());parent.addView(b);return b;}
    private void browse(String url){startActivity(new Intent(this,InternalBrowserActivity.class).putExtra("url",url));}
    private void pick(int request){if(working)return;if(request==APK&&(selected==null||!selected.newerThan(installed)||installed==0))return;try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),request);}catch(Exception e){status.setText("Seletor de arquivos indisponível.");}}
    private void pickExport(){
        if(working||staged==null||selected==null||!selected.newerThan(installed))return;
        new android.app.AlertDialog.Builder(this).setTitle("Salvar atualização verificada?")
            .setMessage("Faça backup dos dados e favoritos antes de instalar. Escolha onde salvar o APK; esta central não instala nem substitui a versão atual.")
            .setNegativeButton("Cancelar",null).setPositiveButton("Escolher destino",(d,w)->{
                if(dead||working||staged==null||selected==null)return;
                try{startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/vnd.android.package-archive")
                    .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,selected.filename()),EXPORT);}
                catch(Exception e){status.setText("Seletor de arquivos indisponível.");}
            }).show();
    }
    private void discardStage(){if(staged!=null){staged.delete();staged=null;}if(exportApk!=null)exportApk.setEnabled(false);}
    private void busy(boolean busy){
        working=busy;
        checkChannel.setEnabled(!busy);autoCheck.setEnabled(!busy);importManifest.setEnabled(!busy);
        openBuild.setEnabled(!busy&&selected!=null);
        verifyApk.setEnabled(!busy&&selected!=null&&installed>0&&selected.newerThan(installed));
        exportApk.setEnabled(!busy&&staged!=null&&selected!=null&&selected.newerThan(installed));
    }
    private void showManifest(ReleaseManifest valid){
        selected=valid;details.setText("Manifesto assinado · Alpha "+valid.version+"\nCommit: "+valid.commit+"\nCompilação: "+valid.run+"\nArquivo: "+valid.filename()+"\nSHA-256: "+valid.sha256+"\nTamanho: "+valid.size+" bytes");
        status.setText(installed==0?"Versão instalada desconhecida; atualização bloqueada.":valid.newerThan(installed)?"Versão mais recente assinada. Selecione o APK para preparar e verificar pacote, versão e assinatura.":"Esta versão não é mais recente. Atualização bloqueada.");
    }
    private void checkOnline(){
        if(working)return;clear();busy(true);status.setText("Consultando canal assinado…");
        worker.execute(()->{
            ReleaseManifest found=null;try{found=ReleaseChannel.fetch();}catch(Exception ignored){}
            final ReleaseManifest result=found;runOnUiThread(()->{
                if(dead)return;
                if(result!=null)showManifest(result);
                else status.setText("Não foi possível verificar o canal. Confira a internet ou use um manifesto local. Nenhuma atualização foi instalada.");
                busy(false);
            });
        });
    }
    private void clear(){discardStage();selected=null;details.setText("Nenhum manifesto validado.");openBuild.setEnabled(false);verifyApk.setEnabled(false);}
    private void progress(String title,long bytes,long total){
        runOnUiThread(()->{if(!dead&&working)status.setText(title+" "+(bytes*100/total)+"%");});
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(dead||working||result!=RESULT_OK||data==null||data.getData()==null||(request!=MANIFEST&&request!=APK&&request!=EXPORT))return;
        final android.net.Uri uri=data.getData();if(!"content".equals(uri.getScheme())){clear();status.setText("Arquivo não permitido.");return;}
        final ReleaseManifest prior=selected;
        if(request!=MANIFEST&&(prior==null||installed==0||!prior.newerThan(installed)))return;
        if(request==EXPORT){exportVerified(uri,prior);return;}
        if(request==MANIFEST)clear();else discardStage();
        busy(true);status.setText(request==MANIFEST?"Verificando manifesto local…":"Preparando APK privado…");
        worker.execute(()->{
            ReleaseManifest found=null;File candidate=null;String error=null;
            try(InputStream in=getContentResolver().openInputStream(uri)){
                if(in==null)throw new IOException("file");
                if(request==MANIFEST)found=ReleaseManifest.verify(ReleaseManifest.readBounded(in));
                else{
                    candidate=ReleaseStage.prepare(getCacheDir(),prior,in,n->progress("Preparando APK",n,prior.size));
                    if(!ReleaseArchive.compatible(getPackageManager(),getPackageName(),candidate,prior.version))throw new IOException("archive identity");
                }
            }catch(Exception e){
                if(candidate!=null){candidate.delete();candidate=null;}
                error="Arquivo recusado: conteúdo, tamanho, assinatura, pacote ou versão inválidos; confira também espaço e acesso ao arquivo.";
            }
            final ReleaseManifest valid=found;final File prepared=candidate;final String failure=error;
            runOnUiThread(()->{
                if(dead){if(prepared!=null)prepared.delete();return;}
                if(request==MANIFEST){
                    if(valid==null){clear();status.setText(failure);busy(false);return;}
                    showManifest(valid);
                }else if(prepared!=null){staged=prepared;status.setText("APK preparado: SHA-256, tamanho, pacote, versão e certificado conferidos. Nada foi instalado.");}
                else status.setText(failure);
                busy(false);
            });
        });
    }
    private void exportVerified(android.net.Uri uri,ReleaseManifest manifest){
        final File source=staged;if(source==null)return;
        busy(true);status.setText("Salvando cópia verificada…");
        worker.execute(()->{
            boolean ok=false;
            try{
                try(InputStream check=new FileInputStream(source)){if(!manifest.matchesApk(check))throw new IOException("stage changed");}
                try(InputStream in=new FileInputStream(source);OutputStream out=getContentResolver().openOutputStream(uri,"wt")){
                    ReleaseStage.copyVerified(manifest,in,out,n->progress("Salvando APK",n,manifest.size));
                }
                try(InputStream verify=getContentResolver().openInputStream(uri)){ok=verify!=null&&manifest.matchesApk(verify);}
            }catch(Exception ignored){}
            final boolean saved=ok;
            runOnUiThread(()->{if(dead)return;
                status.setText(saved?"APK salvo e relido com SHA-256 correto. Faça backup e abra o arquivo pelo Android para instalar.":"Não foi possível confirmar a cópia salva. Não instale esse arquivo; tente novamente.");
                busy(false);
            });
        });
    }
    @Override protected void onDestroy(){dead=true;worker.shutdownNow();discardStage();super.onDestroy();}
}
