package com.planb.personal;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.*;
import android.view.WindowInsets;
import android.widget.*;
import java.io.*;
import java.net.InetAddress;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

/** Explicit foreground transfer of an already password-protected backup, not live synchronization. */
public final class BackupTransferActivity extends Activity {
    private static final int SELECT_BACKUP=185,SELECT_DESTINATION=186;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final Object lock=new Object();
    private DevicePairing pairing;
    private TextView status,sourceLabel,destinationLabel;
    private EditText ip,port,pin;
    private Uri source,destination;
    private boolean active,busy;
    private int generation;
    private String endpoint="";
    private AuthenticatedLink.BackupServer server;
    private AuthenticatedLink.BackupReceive receiver;
    private final Runnable tick=new Runnable(){public void run(){
        synchronized(lock){if(!active)return;if(server!=null){
            if(server.running())status.setText(endpoint+"\n"+(server.offered()?"Enviando; aguardando confirmação da cópia":"Aguardando aparelho autorizado")+" · "+server.remainingSeconds()+" s");
            else{status.setText(server.confirmed()?"Backup recebido e cópia conferida pelo outro aparelho.":server.offered()?"Envio encerrado sem confirmação. Confira a cópia no outro aparelho antes de repetir.":"Escuta encerrada; nenhum envio iniciado.");server=null;}
        }}handler.postDelayed(this,1000);
    }};
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);pairing=new DevicePairing(getApplicationContext());
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(16,12,16,12);root.setBackgroundColor(0xff151310);
        root.setOnApplyWindowInsetsListener((v,i)->{if(Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(s.left+16,s.top+12,s.right+16,s.bottom+12);}else v.setPadding(16,i.getSystemWindowInsetTop()+12,16,i.getSystemWindowInsetBottom()+12);return i;});
        ScrollView scroll=new ScrollView(this);scroll.addView(root);setContentView(scroll);
        label(root,"Transferir backup",24);
        label(root,"Use dois aparelhos pareados na mesma rede privada. O arquivo já protegido por senha continuará criptografado. Nenhum acesso ao banco ou restauração será iniciado automaticamente.",15);
        status=label(root,"Nenhuma transferência iniciada.",15);status.setTextIsSelectable(true);
        label(root,"Enviar do aparelho principal",18);
        sourceLabel=label(root,"Nenhum backup selecionado.",14);button(root,"Escolher backup protegido",()->pick(true));
        button(root,"Escolher aparelho e iniciar envio",this::selectPeer);
        label(root,"Receber no outro aparelho",18);
        destinationLabel=label(root,"Nenhum destino selecionado.",14);button(root,"Escolher destino da cópia",()->pick(false));
        ip=field(root,"IPv4 privado do principal");ip.setInputType(android.text.InputType.TYPE_CLASS_PHONE);
        port=field(root,"Porta do principal");port.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
        pin=field(root,"Impressão SHA-256 completa do principal");pin.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        label(root,"Compare a impressão completa na tela do aparelho principal. A cópia será conferida antes da confirmação de recebimento.",14);
        button(root,"Receber backup",this::confirmReceive);
        button(root,"Encerrar transferência",()->stop("Transferência encerrada."));button(root,"Voltar",this::finish);
    }
    private TextView label(LinearLayout root,String text,int size){TextView t=new TextView(this);t.setText(text);t.setTextSize(size);t.setTextColor(0xfff0e4d0);t.setPadding(6,8,6,8);root.addView(t);return t;}
    private EditText field(LinearLayout root,String hint){EditText e=new EditText(this);e.setHint(hint);e.setSingleLine(true);root.addView(e);return e;}
    private void button(LinearLayout root,String text,Runnable r){Button b=new Button(this);b.setAllCaps(false);b.setText(text);b.setOnClickListener(v->r.run());root.addView(b);}
    private boolean idle(){synchronized(lock){return active&&!busy&&receiver==null&&(server==null||!server.running());}}
    private int begin(){synchronized(lock){if(!idle())return -1;server=null;busy=true;return ++generation;}}
    private boolean valid(int token){return active&&token==generation;}
    private void pick(boolean send){
        if(!idle())return;
        try{
            Intent i=new Intent(send?Intent.ACTION_OPEN_DOCUMENT:Intent.ACTION_CREATE_DOCUMENT).setType(send?"*/*":"application/octet-stream").addCategory(Intent.CATEGORY_OPENABLE);
            if(!send)i.putExtra(Intent.EXTRA_TITLE,"Plan-B-recebido-"+java.time.LocalDate.now()+".pbbak");
            startActivityForResult(i,send?SELECT_BACKUP:SELECT_DESTINATION);
        }catch(Exception e){status.setText("Seletor de documentos indisponível.");}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);if(result!=RESULT_OK||data==null||data.getData()==null||!"content".equals(data.getData().getScheme()))return;
        if(request==SELECT_BACKUP){source=data.getData();sourceLabel.setText("Backup selecionado. Será verificado ao iniciar.");}
        if(request==SELECT_DESTINATION){destination=data.getData();destinationLabel.setText("Destino escolhido. Nenhum dado recebido até agora.");}
    }
    private void selectPeer(){
        if(!idle()||source==null){status.setText("Selecione um backup protegido e aguarde a operação atual.");return;}
        final Uri selected=source;
        worker.execute(()->{try{
            JSONArray peers=pairing.status().getJSONArray("peers");String[] names=new String[peers.length()],ids=new String[peers.length()];
            for(int i=0;i<names.length;i++){JSONObject p=peers.getJSONObject(i);ids[i]=p.getString("id");names[i]=p.getString("name")+"\n"+ids[i];}
            runOnUiThread(()->{if(!idle())return;if(names.length==0){status.setText("Nenhum aparelho autorizado. Faça o pareamento antes de transferir.");return;}
                new AlertDialog.Builder(this).setTitle("Aparelho que pode receber").setItems(names,(d,w)->chooseAddress(selected,ids[w],names[w])).setNegativeButton("Cancelar",null).show();
            });
        }catch(Exception e){runOnUiThread(()->status.setText("Não foi possível consultar aparelhos autorizados."));}});
    }
    private void chooseAddress(Uri selected,String peer,String name){
        try{
            String[] addresses=AuthenticatedLink.localAddresses().toArray(new String[0]);if(addresses.length==0){status.setText("Conecte-se a uma rede privada confiável.");return;}
            new AlertDialog.Builder(this).setTitle("IPv4 privado para a transferência").setItems(addresses,(d,w)->new AlertDialog.Builder(this).setTitle("Iniciar envio temporário?")
                .setMessage("Somente este aparelho poderá receber o arquivo criptografado:\n"+name+"\n\nA escuta termina após um envio, em cinco minutos ou quando você sair desta tela. Não será enviada a senha.").setNegativeButton("Cancelar",null).setPositiveButton("Iniciar",(a,b)->startServer(selected,peer,addresses[w])).show()).setNegativeButton("Cancelar",null).show();
        }catch(Exception e){status.setText("Não foi possível consultar a rede privada.");}
    }
    private void startServer(Uri selected,String peer,String address){
        int token=begin();if(token<0)return;status.setText("Conferindo formato do backup…");
        worker.execute(()->{AuthenticatedLink.BackupServer made=null;byte[] bytes=null;
            try{
                bytes=PortableBackup.read(getContentResolver().openInputStream(selected));if(!BackupFrame.protectedEnvelope(bytes))throw new IOException("Not protected backup");
                AuthenticatedLink.Material material=pairing.tlsMaterial();String fingerprint=material.fingerprint();InetAddress bind=AuthenticatedLink.parseAddress(address);
                synchronized(lock){if(!valid(token))return;made=new AuthenticatedLink.BackupServer(material,pairing,bind,peer,bytes);server=made;endpoint="IP: "+address+"\nPorta: "+made.port()+"\nSHA-256:\n"+fingerprint;busy=false;}
            }catch(Exception e){if(made!=null)made.close();result(token,"Envio não iniciado. Confira o formato protegido, arquivo, rede e pareamento.");}
            finally{if(bytes!=null)Arrays.fill(bytes,(byte)0);}
        });
    }
    private void confirmReceive(){
        if(!idle()||destination==null){status.setText("Escolha um destino antes de receber.");return;}
        final InetAddress address;final int targetPort;final String digest=pin.getText().toString().trim().toLowerCase(Locale.ROOT);
        try{address=AuthenticatedLink.parseAddress(ip.getText().toString().trim());targetPort=Integer.parseInt(port.getText().toString().trim());if(!AuthenticatedLink.privateAddress(address)||targetPort<1||targetPort>65535||!digest.matches("[0-9a-f]{64}"))throw new IllegalArgumentException();}
        catch(Exception e){status.setText("Informe IPv4 privado, porta e impressão completa (64 caracteres).");return;}
        final Uri dest=destination;
        new AlertDialog.Builder(this).setTitle("Receber backup protegido?").setMessage("Compare a impressão SHA-256 com a exibida no principal:\n"+digest+"\nA cópia permanecerá criptografada; nenhum registro será restaurado.").setNegativeButton("Cancelar",null).setPositiveButton("Impressão igual, receber",(d,w)->receive(dest,address,targetPort,digest)).show();
    }
    private void receive(Uri dest,InetAddress address,int targetPort,String digest){
        if(destination==null||!destination.equals(dest))return;
        if(source!=null&&source.equals(dest)){status.setText("Escolha outro destino para não substituir o backup de origem.");return;}
        int token=begin();if(token<0)return;
        destination=null;destinationLabel.setText("Destino reservado nesta tentativa. Escolha outro para um novo recebimento.");
        status.setText("Autenticando aparelho e aguardando arquivo…");
        worker.execute(()->{AuthenticatedLink.BackupReceive made=null;boolean[] saved={false};
            try{
                made=new AuthenticatedLink.BackupReceive(pairing.tlsMaterial(),address,targetPort,digest);
                synchronized(lock){if(!valid(token)){made.close();return;}receiver=made;}
                made.run(bytes->{
                    synchronized(lock){if(!valid(token))throw new IOException("Cancelled");}
                    try(OutputStream out=getContentResolver().openOutputStream(dest,"wt")){if(out==null)throw new IOException("Missing destination");out.write(bytes);}
                    PortableBackup.verifyCopy(bytes,getContentResolver().openInputStream(dest));saved[0]=true;
                });
                result(token,"Backup protegido recebido e cópia conferida. Use Dados para restaurar ou importar arquivos.");
            }catch(Exception e){result(token,saved[0]?"Cópia conferida localmente, mas a confirmação do envio pode não ter chegado.":"Recebimento não confirmado. Não use arquivo parcial; confira rede e autorização.");}
            finally{if(made!=null)made.close();synchronized(lock){if(receiver==made)receiver=null;}}
        });
    }
    private void result(int token,String text){runOnUiThread(()->{synchronized(lock){if(valid(token)){busy=false;status.setText(text);}}});}
    private void stop(String text){boolean receiving;synchronized(lock){receiving=receiver!=null;generation++;busy=false;if(server!=null)server.close();server=null;if(receiver!=null)receiver.close();receiver=null;}status.setText(text+(receiving?" Recebimento interrompido; não use uma cópia sem confirmação.":""));}
    @Override protected void onStart(){super.onStart();synchronized(lock){active=true;}handler.post(tick);}
    @Override protected void onStop(){synchronized(lock){active=false;}handler.removeCallbacks(tick);stop("Transferência encerrada ao sair da tela.");super.onStop();}
    @Override protected void onDestroy(){worker.shutdownNow();super.onDestroy();}
}
