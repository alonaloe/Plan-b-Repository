package com.planb.personal;

import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

public final class ModelPreparationActivity extends Activity {
    private static final int SELECT=130;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final AtomicBoolean cancelled=new AtomicBoolean();
    private ModelDepot depot;private TextView status,inventory,diagnostic;private EditText checksum;private Button choose,cancel,refresh,remove;private LinearLayout models;
    private volatile boolean dead;private boolean busy;
    private String selectedHash="";
    @Override public void onCreate(Bundle state){
        super.onCreate(state);setTitle("Preparar IA · Plan-B");ScrollView scroll=new ScrollView(this);LinearLayout root=new LinearLayout(this);root.setOrientation(1);root.setPadding(24,24,24,24);scroll.addView(root);setContentView(scroll);
        TextView title=new TextView(this);title.setText("Preparação de modelos IA");title.setTextSize(25);root.addView(title);
        TextView intro=new TextView(this);intro.setText("Importe um GGUF de fonte licenciada e confiável. Os pesos ficam no armazenamento privado, sem execução, download automático ou envio. O motor embarcado ainda não está disponível. Cabeçalho reconhecido não significa modelo válido ou compatível.");root.addView(intro);
        diagnostic=new TextView(this);root.addView(diagnostic);refresh=button(root,"Atualizar diagnóstico",this::refresh);
        checksum=new EditText(this);checksum.setSingleLine(true);checksum.setHint("SHA-256 esperado (opcional)");root.addView(checksum);
        choose=button(root,"Importar arquivo GGUF",()->{String hash=checksum.getText().toString().trim().toLowerCase(Locale.ROOT);if(!hash.isEmpty()&&!ModelDepot.validDigest(hash)){status.setText("SHA-256 inválido");return;}Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);try{startActivityForResult(i,SELECT);}catch(Exception e){status.setText("Seletor de arquivos indisponível.");}});
        cancel=button(root,"Cancelar importação",()->{cancelled.set(true);status.setText("Cancelando…");});cancel.setEnabled(false);
        status=new TextView(this);root.addView(status);inventory=new TextView(this);root.addView(inventory);models=new LinearLayout(this);models.setOrientation(1);root.addView(models);
        remove=button(root,"Excluir cópia selecionada",()->{String hash=selectedHash;if(!ModelDepot.validDigest(hash)||busy)return;new AlertDialog.Builder(this).setTitle("Excluir cópia preparada?").setMessage("Somente a cópia privada do modelo será excluída. O arquivo original e os registros do Plan-B serão preservados.").setNegativeButton("Cancelar",null).setPositiveButton("Excluir",(d,w)->{setBusy(true);cancel.setEnabled(false);worker.execute(()->{try{boolean removed=depot.remove(hash);post(()->{selectedHash="";status.setText(removed?"Cópia removida.":"Cópia não encontrada.");setBusy(false);refresh();});}catch(Exception e){post(()->{status.setText("Não foi possível excluir a cópia.");setBusy(false);});}});}).show();});remove.setEnabled(false);
        button(root,"Voltar",()->{cancelled.set(true);finish();});
        try{depot=new ModelDepot(new File(getNoBackupFilesDir(),"prepared-models"));refresh();}catch(Exception e){status.setText("Armazenamento de modelos indisponível.");choose.setEnabled(false);}
    }
    private Button button(LinearLayout root,String name,Runnable run){Button b=new Button(this);b.setText(name);b.setOnClickListener(v->run.run());root.addView(b,new LinearLayout.LayoutParams(-1,-2));return b;}
    private void post(Runnable r){runOnUiThread(()->{if(!dead)r.run();});}
    private void setBusy(boolean value){busy=value;choose.setEnabled(!value&&depot!=null);refresh.setEnabled(!value);checksum.setEnabled(!value);remove.setEnabled(!value&&ModelDepot.validDigest(selectedHash));cancel.setEnabled(value);}
    private static String gib(long n){return String.format(Locale.ROOT,"%.2f GiB",n/1073741824.0);}
    private void refresh(){
        if(busy||depot==null)return;
        ActivityManager.MemoryInfo m=new ActivityManager.MemoryInfo();((ActivityManager)getSystemService(ACTIVITY_SERVICE)).getMemoryInfo(m);
        diagnostic.setText("Android API "+Build.VERSION.SDK_INT+" · "+Arrays.toString(Build.SUPPORTED_ABIS)+"\nRAM total: "+gib(m.totalMem)+" · livre: "+gib(m.availMem)+(m.lowMemory?" (pressão de memória)":"")+"\nArmazenamento livre: "+gib(getNoBackupFilesDir().getUsableSpace())+" · reserva: 512 MiB\nLimite por arquivo: 8 GiB. Compatibilidade de modelo não avaliada.");
        setBusy(true);cancel.setEnabled(false);worker.execute(()->{try{depot.cleanParts();List<ModelDepot.Result> list=depot.list();post(()->{models.removeAllViews();inventory.setText("Modelos preparados: "+list.size()+" (ainda não executáveis)");selectedHash="";for(ModelDepot.Result r:list){button(models,r.digest+"\n"+gib(r.size),()->{if(busy)return;selectedHash=r.digest;status.setText("Selecionado: "+r.digest);remove.setEnabled(true);});}setBusy(false);});}catch(Exception e){post(()->{status.setText("Não foi possível listar modelos.");setBusy(false);});}});
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);if(request!=SELECT||result!=RESULT_OK||data==null||busy||dead||depot==null)return;Uri uri=data.getData();if(uri==null||!"content".equals(uri.getScheme())){status.setText("Arquivo não aceito.");return;}
        String hash=checksum.getText().toString().trim().toLowerCase(Locale.ROOT);if(!hash.isEmpty()&&!ModelDepot.validDigest(hash)){status.setText("SHA-256 inválido");return;}
        new AlertDialog.Builder(this).setTitle("Preparar cópia privada?").setMessage("O arquivo será lido uma vez e copiado para o telefone. Não será executado nem alterado na origem. Verifique a licença e a procedência." ).setNegativeButton("Cancelar",null).setPositiveButton("Importar",(d,w)->startImport(uri,hash)).show();
    }
    private void startImport(Uri uri,String hash){cancelled.set(false);setBusy(true);status.setText("Validando cabeçalho…");worker.execute(()->{
        try{long size=-1;try(Cursor c=getContentResolver().query(uri,new String[]{OpenableColumns.SIZE},null,null,null)){if(c!=null&&c.moveToFirst()&&!c.isNull(0))size=c.getLong(0);}final long declared=size;
            final long[] last={0};ModelDepot.Result result=depot.stage(getContentResolver().openInputStream(uri),declared,hash,cancelled::get,bytes->{long now=SystemClock.elapsedRealtime();if(now-last[0]>500){last[0]=now;post(()->{if(!cancelled.get())status.setText("Copiando "+gib(bytes)+(declared>0?" de "+gib(declared):"")+"…");});}});
            post(()->{status.setText((result.duplicate?"Modelo já preparado.":"Cópia preparada.")+" SHA-256: "+result.digest+"\nNenhuma inferência foi executada.");setBusy(false);refresh();});
        }catch(Exception e){post(()->{status.setText(cancelled.get()?"Importação cancelada. Cópia temporária descartada.":"Importação não concluída. Confira arquivo, SHA-256 e espaço livre.");setBusy(false);refresh();});}
    });}
    @Override protected void onDestroy(){dead=true;cancelled.set(true);worker.shutdownNow();super.onDestroy();}
}
