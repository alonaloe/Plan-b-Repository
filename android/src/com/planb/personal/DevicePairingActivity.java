package com.planb.personal;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowInsets;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import org.json.*;

/** Separate native UI. No WebView bridge or networking. */
public final class DevicePairingActivity extends Activity {
    private static final int INVITE_OUT=201, RESPONSE_IN=202, INVITE_IN=203, RESPONSE_OUT=204;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private DevicePairing pairing;
    private LinearLayout root,peers;
    private TextView status,identity;
    private JSONObject outgoing;
    private AlertDialog review;
    private boolean dead=false;
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);pairing=new DevicePairing(getApplicationContext());
        root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(16,12,16,12);root.setBackgroundColor(0xff151310);
        root.setOnApplyWindowInsetsListener((v,i)->{if(android.os.Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(s.left+16,s.top+12,s.right+16,s.bottom+12);}else v.setPadding(16,i.getSystemWindowInsetTop()+12,16,i.getSystemWindowInsetBottom()+12);return i;});
        ScrollView scroll=new ScrollView(this);scroll.addView(root);setContentView(scroll);
        label(root,"Dispositivos",24);label(root,"Pareamento local por arquivo. O teste de conexão é opcional e temporário; não compartilha registros pessoais.",15);
        identity=label(root,"Preparando identidade…",14);identity.setTextIsSelectable(true);
        status=label(root,"",15);
        button(root,"Gerar convite (10 minutos)",()->new AlertDialog.Builder(this).setTitle("Gerar convite?").setMessage("O novo convite invalida o anterior. Compartilhe o arquivo apenas com o outro aparelho que você quer autorizar e compare as impressões digitais completas. Nenhum dado pessoal será exportado.").setNegativeButton("Cancelar",null).setPositiveButton("Gerar",(d,w)->saveFile(INVITE_OUT,"plan-b-convite.json")).show());
        button(root,"Importar resposta",()->openFile(RESPONSE_IN));
        button(root,"Cancelar convite ativo",()->new AlertDialog.Builder(this).setTitle("Cancelar convite?").setMessage("As respostas pendentes serão recusadas. Aparelhos já autorizados não são removidos.").setNegativeButton("Voltar",null).setPositiveButton("Cancelar convite",(d,w)->run(()->{pairing.cancel();refresh("Convite cancelado.");})).show());
        button(root,"Responder a convite de outro aparelho",()->openFile(INVITE_IN));
        label(root,"Aparelhos autorizados neste telefone",18);peers=new LinearLayout(this);peers.setOrientation(LinearLayout.VERTICAL);root.addView(peers);
        button(root,"Teste de conexão (TLS)",()->startActivity(new Intent(this,ConnectionTestActivity.class)));
        button(root,"Transferir backup protegido",()->startActivity(new Intent(this,BackupTransferActivity.class)));
        button(root,"Voltar ao Plan-B",this::finish);
        run(()->refresh(""));
    }
    private TextView label(LinearLayout parent,String text,int size){TextView t=new TextView(this);t.setText(text);t.setTextSize(size);t.setTextColor(0xfff0e4d0);t.setPadding(6,8,6,8);parent.addView(t);return t;}
    private void button(LinearLayout parent,String name,Runnable action){Button b=new Button(this);b.setAllCaps(false);b.setText(name);b.setOnClickListener(v->action.run());parent.addView(b);}
    private interface Task{void execute()throws Exception;}
    private void run(Task task){if(dead)return;worker.execute(()->{try{task.execute();}catch(Exception e){message("Ação não concluída. Confira o convite, relógio, arquivo e identidade. Dados locais não foram compartilhados.");}});}
    private void message(String text){runOnUiThread(()->{if(!dead)status.setText(text);});}
    private void refresh(String text)throws Exception{
        JSONObject s=pairing.status();String id=s.getString("hub");JSONArray list=s.getJSONArray("peers");
        runOnUiThread(()->{if(dead)return;
            identity.setText("Impressão digital deste aparelho (SHA-256):\n"+id);
            status.setText((text.isEmpty()?"":text+"\n")+(s.optBoolean("pending")?"Convite ativo.":"Sem convite ativo.")+" "+list.length()+" autorizado(s).");
            peers.removeAllViews();if(list.length()==0)label(peers,"Nenhum aparelho autorizado.",14);
            for(int n=0;n<list.length();n++){
                JSONObject peer=list.optJSONObject(n);String peerId=peer.optString("id"),name=peer.optString("name");
                TextView t=label(peers,name+"\n"+peerId,14);t.setTextIsSelectable(true);
                button(peers,"Revogar "+name,()->new AlertDialog.Builder(this).setTitle("Revogar aparelho?").setMessage(name+"\n"+peerId+"\nO registro de confiança local será removido.").setNegativeButton("Cancelar",null).setPositiveButton("Revogar",(d,w)->run(()->{pairing.revoke(peerId);refresh("Aparelho revogado.");})).show());
            }
        });
    }
    private void openFile(int code){try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE),code);}catch(Exception e){message("Seletor de arquivos indisponível.");}}
    private void saveFile(int code,String name){try{startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,name),code);}catch(Exception e){message("Seletor de arquivos indisponível.");}}
    private JSONObject read(Uri uri)throws Exception{return DevicePairing.parse(LocalStore.read(getContentResolver().openInputStream(uri),DevicePairing.MAX_FILE));}
    private void write(Uri uri,JSONObject json)throws Exception{
        try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){if(out==null)throw new IOException();out.write(json.toString(2).getBytes(StandardCharsets.UTF_8));}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);if(dead)return;
        if(result!=RESULT_OK||data==null||data.getData()==null){if(request==RESPONSE_OUT)outgoing=null;return;}
        Uri uri=data.getData();
        if(request==INVITE_OUT)run(()->{JSONObject invite=pairing.issue();try{write(uri,invite);}catch(Exception e){pairing.cancel();throw e;}refresh("Convite exportado. Compare a impressão digital no outro aparelho.");});
        if(request==RESPONSE_IN)run(()->{
            JSONObject response=read(uri),peer=pairing.preview(response);String peerId=peer.getString("id"),n=peer.getString("name");
            runOnUiThread(()->{if(dead)return;if(review!=null)review.dismiss();
                review=new AlertDialog.Builder(this).setTitle("Autorizar aparelho?").setMessage(n+"\n"+peerId+"\n\nCompare a impressão digital completa com a exibida no outro aparelho. Só confirme se forem iguais. Esta autorização registra uma chave; não compartilha dados.")
                    .setNegativeButton("Cancelar",null).setPositiveButton("Impressão igual, autorizar",(d,w)->run(()->{pairing.approve(response,peerId);refresh("Aparelho autorizado. Sincronização ainda indisponível.");})).show();
            });
        });
        if(request==INVITE_IN)run(()->{
            JSONObject invite=read(uri);String hub=DevicePairing.verifyInvite(invite);
            runOnUiThread(()->{if(dead)return;if(review!=null)review.dismiss();
                EditText name=new EditText(this);name.setHint("Nome deste aparelho");name.setSingleLine(true);name.setText("Android");
                review=new AlertDialog.Builder(this).setTitle("Responder ao convite?").setMessage("Impressão digital do Android principal:\n"+hub+"\n\nCompare com a exibida nele. A resposta será assinada pela identidade deste aparelho.").setView(name).setNegativeButton("Cancelar",null)
                    .setPositiveButton("Impressão igual, responder",(d,w)->{String n=name.getText().toString().trim();run(()->{JSONObject response=pairing.respond(invite,n);runOnUiThread(()->{if(dead)return;outgoing=response;saveFile(RESPONSE_OUT,"plan-b-resposta.json");});});}).show();
            });
        });
        if(request==RESPONSE_OUT){JSONObject response=outgoing;outgoing=null;if(response==null){message("Resposta não disponível; reabra o convite.");return;}
            run(()->{DevicePairing.validTime(DevicePairing.number(response,"expires"));write(uri,response);refresh("Resposta exportada. Transfira ao Android principal e confirme lá. Este aparelho ainda não está conectado.");});
        }
    }
    @Override protected void onDestroy(){dead=true;if(review!=null)review.dismiss();outgoing=null;worker.shutdown();super.onDestroy();}
}
