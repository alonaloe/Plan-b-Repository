package com.planb.personal;

import android.app.Activity;
import android.content.Intent;
import android.content.ClipData;
import android.content.pm.ApplicationInfo;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.provider.Settings;
import android.os.Bundle;
import android.view.WindowInsets;
import android.widget.*;
import java.io.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Downloads only signed releases, verifies them and hands confirmed requests to the Android installer. */
public final class ReleaseControlActivity extends Activity {
    private static final int MANIFEST=171,APK=172,EXPORT=173,INSTALL=174,ALLOW_INSTALL=175;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private TextView status,details;
    private Button importManifest,verifyApk,openBuild,checkChannel,exportApk,downloadApk,installApk;
    private ProgressBar bar;
    private boolean handedOff,awaitingInstallPermission;
    private CheckBox autoCheck;
    private ReleaseManifest selected;
    private long installed;
    private volatile boolean dead;
    private File staged;
    private boolean working;
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        ReleaseFileProvider.cleanOld(this);
        try{installed=getPackageManager().getPackageInfo(getPackageName(),0).versionCode;}catch(Exception e){installed=0;}
        ScrollView scroll=new ScrollView(this);LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(22,20,22,22);scroll.addView(root);
        scroll.setOnApplyWindowInsetsListener((v,i)->{if(android.os.Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(s.left,s.top,s.right,s.bottom);}else v.setPadding(0,i.getSystemWindowInsetTop(),0,i.getSystemWindowInsetBottom());return i;});
        setContentView(scroll);
        button(root,"Voltar ao Plan-B",this::finish);
        label(root,"Atualizações",24,true);
        label(root,"Versão instalada: "+(installed>0?"Alpha "+installed:"não identificada"),18,true);
        status=label(root,"Toque em Buscar atualização para conferir a versão disponível.",16,true);
        checkChannel=button(root,"Buscar atualização",this::checkOnline);
        downloadApk=button(root,"Atualizar agora",this::download);downloadApk.setEnabled(false);
        installApk=button(root,"Instalar APK verificado",this::confirmInstall);installApk.setEnabled(false);
        bar=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);bar.setMax(100);bar.setVisibility(android.view.View.GONE);root.addView(bar);
        autoCheck=new CheckBox(this);autoCheck.setText("Consultar ao abrir esta central");autoCheck.setTextColor(0xffded6ca);
        autoCheck.setChecked(getPreferences(MODE_PRIVATE).getBoolean("auto_check",false));root.addView(autoCheck);
        autoCheck.setOnCheckedChangeListener((button,checked)->getPreferences(MODE_PRIVATE).edit().putBoolean("auto_check",checked).apply());
        label(root,"O Plan-B baixa e verifica a atualização internamente; o Android pede a confirmação de instalação. Faça backup antes de continuar.",15,false);
        LinearLayout advanced=new LinearLayout(this);advanced.setOrientation(LinearLayout.VERTICAL);
        advanced.setVisibility(android.view.View.GONE);
        Button more=button(root,"Opções avançadas",()->{
            boolean open=advanced.getVisibility()!=android.view.View.VISIBLE;
            advanced.setVisibility(open?android.view.View.VISIBLE:android.view.View.GONE);
            ((Button)root.findViewWithTag("release-advanced")).setText(open?"Ocultar opções avançadas":"Opções avançadas");
        });
        more.setTag("release-advanced");root.addView(advanced);
        importManifest=button(advanced,"Selecionar manifesto assinado",()->pick(MANIFEST));
        details=label(advanced,"Nenhum manifesto selecionado.",15,false);
        openBuild=button(advanced,"Abrir compilação do manifesto",()->{if(selected!=null)browse(selected.ciUrl());});openBuild.setEnabled(false);
        verifyApk=button(advanced,"Conferir arquivo APK",()->pick(APK));verifyApk.setEnabled(false);
        exportApk=button(advanced,"Salvar APK verificado",this::pickExport);exportApk.setEnabled(false);
        button(advanced,"Repositório GitHub (código)",()->browse("https://github.com/alonaloe/Plan-b-Repository"));
        button(advanced,"Compilações GitHub (diagnóstico)",()->browse("https://github.com/alonaloe/Plan-b-Repository/actions"));
        button(advanced,"Desempenho do telefone",()->startActivity(new Intent(this,PerformanceActivity.class)));
        button(advanced,"Modo sistema / voltar ao Android",()->HomeMode.choose(this));
        label(advanced,"Somente arquivos e manifestos assinados são aceitos. Os artefatos brutos do GitHub não são atualizações. Nenhum registro, conversa ou credencial é enviado por esta tela.",15,false);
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
    private void discardStage(){
        if(staged!=null){if(!handedOff)staged.delete();staged=null;}handedOff=false;
        if(exportApk!=null)exportApk.setEnabled(false);
        if(installApk!=null)installApk.setEnabled(false);
    }
    private void busy(boolean busy){
        working=busy;
        if(!busy)bar.setVisibility(android.view.View.GONE);
        downloadApk.setEnabled(!busy&&selected!=null&&installed>0&&selected.newerThan(installed));
        installApk.setEnabled(!busy&&staged!=null&&selected!=null&&installed>0&&selected.newerThan(installed));
        checkChannel.setEnabled(!busy);autoCheck.setEnabled(!busy);importManifest.setEnabled(!busy);
        openBuild.setEnabled(!busy&&selected!=null);
        verifyApk.setEnabled(!busy&&selected!=null&&installed>0&&selected.newerThan(installed));
        exportApk.setEnabled(!busy&&staged!=null&&selected!=null&&selected.newerThan(installed));
    }
    private void showManifest(ReleaseManifest valid){
        selected=valid;details.setText("Manifesto assinado · Alpha "+valid.version+"\nCommit: "+valid.commit+"\nCompilação: "+valid.run+"\nArquivo: "+valid.filename()+"\nSHA-256: "+valid.sha256+"\nTamanho: "+valid.size+" bytes");
        status.setText(availabilityText(installed,valid.version));
    }
    static String availabilityText(long installed,long available){
        if(installed<=0)return "Não foi possível identificar a versão instalada. Nenhum APK será instalado.";
        if(available==installed)return "Você já está atualizado (Alpha "+installed+"). Nenhum download necessário.";
        if(available<installed)return "Sua Alpha "+installed+" é mais recente que a versão do canal (Alpha "+available+"). Nenhum download necessário.";
        return "Alpha "+available+" disponível. Toque em Atualizar agora.";
    }
    private void checkOnline(){
        if(working)return;clear();busy(true);status.setText("Consultando canal assinado…");
        worker.execute(()->{
            ReleaseManifest found=null;try{found=ReleaseChannel.fetch();}catch(Exception ignored){}
            final ReleaseManifest result=found;runOnUiThread(()->{
                if(dead)return;
                if(result!=null)showManifest(result);
                else status.setText("Não foi possível consultar o canal. Confira a internet e toque em Buscar atualização novamente. Nada foi instalado.");
                busy(false);
            });
        });
    }
    private void clear(){discardStage();selected=null;details.setText("Nenhum manifesto validado.");openBuild.setEnabled(false);verifyApk.setEnabled(false);}
    private void progress(String title,long bytes,long total){
        runOnUiThread(()->{if(!dead&&working){int percentage=(int)(bytes*100/total);bar.setVisibility(android.view.View.VISIBLE);bar.setProgress(percentage);status.setText(title+" "+percentage+"%");}});
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==ALLOW_INSTALL){
            boolean requested=awaitingInstallPermission;awaitingInstallPermission=false;
            if(!dead&&requested){
                if(getPackageManager().canRequestPackageInstalls()&&staged!=null&&selected!=null)prepareInstall();
                else status.setText("Permissão não concedida. Nenhuma instalação iniciada. Você pode tentar novamente.");
            }
            return;
        }
        if(request==INSTALL){
            if(!dead){handedOff=false;status.setText(result==RESULT_OK?"Instalação informada como concluída pelo Android.":"Instalação cancelada ou não concluída. Você pode tentar novamente.");busy(false);}
            return;
        }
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
                    candidate=ReleaseStage.prepare(ReleaseFileProvider.directory(this),prior,in,n->progress("Preparando APK",n,prior.size));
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
    private void download(){
        if(working||selected==null||installed<=0||!selected.newerThan(installed))return;
        final ReleaseManifest manifest=selected;discardStage();busy(true);bar.setProgress(0);bar.setVisibility(android.view.View.VISIBLE);
        status.setText("Baixando APK assinado…");
        worker.execute(()->{
            File candidate=null;
            try{
                candidate=ReleaseChannel.download(ReleaseFileProvider.directory(this),manifest,installed,n->progress("Baixando e verificando",n,manifest.size));
                if(!ReleaseArchive.compatible(getPackageManager(),getPackageName(),candidate,manifest.version))throw new IOException("archive identity");
            }catch(Exception e){if(candidate!=null)candidate.delete();candidate=null;}
            final File ready=candidate;
            runOnUiThread(()->{
                if(dead){if(ready!=null)ready.delete();return;}
                staged=ready;busy(false);
                if(ready==null){status.setText("Download indisponível ou arquivo inválido. Nada foi instalado. Você pode tentar novamente.");return;}
                status.setText("Download concluído. SHA-256, pacote, versão e certificado verificados.");
                confirmInstall();
            });
        });
    }
    private void confirmInstall(){
        if(dead||working||staged==null||selected==null||installed<=0||!selected.newerThan(installed))return;
        new android.app.AlertDialog.Builder(this).setTitle("Instalar Alpha "+selected.version+"?")
            .setMessage("A atualização preserva a identidade do Plan-B. Antes de continuar, faça backup dos seus dados e favoritos; esta central não faz backup integral. O Android vai pedir a sua confirmação.")
            .setNegativeButton("Cancelar",null).setPositiveButton("Continuar",(d,w)->prepareInstall()).show();
    }
    private void prepareInstall(){
        if(dead||working||handedOff||awaitingInstallPermission||staged==null||selected==null||!selected.newerThan(installed))return;
        if(!getPackageManager().canRequestPackageInstalls()){
            try{awaitingInstallPermission=true;startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())),ALLOW_INSTALL);}
            catch(Exception e){awaitingInstallPermission=false;status.setText("Não foi possível abrir a permissão do Android. Nenhum APK instalado.");}
            return;
        }
        final File source=staged;final ReleaseManifest manifest=selected;busy(true);status.setText("Revalidando APK antes de instalar…");
        worker.execute(()->{
            boolean valid=false;
            try(InputStream in=new FileInputStream(source)){
                long current=getPackageManager().getPackageInfo(getPackageName(),0).versionCode;
                valid=manifest.newerThan(current)&&manifest.matchesApk(in)&&ReleaseArchive.compatible(getPackageManager(),getPackageName(),source,manifest.version);
            }catch(Exception ignored){}
            final boolean ok=valid;
            runOnUiThread(()->{
                if(dead)return;
                if(!ok){discardStage();busy(false);status.setText("APK recusado na verificação final.");return;}
                busy(false);
                try{
                    Uri uri=ReleaseFileProvider.uri(source);
                    Intent intent=new Intent(Intent.ACTION_INSTALL_PACKAGE).setData(uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        .putExtra(Intent.EXTRA_RETURN_RESULT,true);
                    intent.setClipData(ClipData.newRawUri("Plan-B",uri));
                    ResolveInfo resolved=getPackageManager().resolveActivity(intent,android.content.pm.PackageManager.MATCH_DEFAULT_ONLY);
                    if(resolved==null||resolved.activityInfo==null||(resolved.activityInfo.applicationInfo.flags&(ApplicationInfo.FLAG_SYSTEM|ApplicationInfo.FLAG_UPDATED_SYSTEM_APP))==0)throw new IOException("system installer");
                    intent.setPackage(resolved.activityInfo.packageName);
                    handedOff=true;busy(true);status.setText("Confirme a instalação na tela do Android. Se o aplicativo fechar, abra novamente.");
                    startActivityForResult(intent,INSTALL);
                }catch(Exception e){handedOff=false;busy(false);status.setText("Instalador do Android indisponível. APK preservado para nova tentativa.");}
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
