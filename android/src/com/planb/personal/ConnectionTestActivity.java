package com.planb.personal;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.*;
import android.view.WindowInsets;
import android.widget.*;
import java.net.InetAddress;
import java.util.*;
import java.util.concurrent.*;

/** The user must initiate either role. Leaving this screen closes both roles. */
public final class ConnectionTestActivity extends Activity {
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final Object lock=new Object();
    private boolean active,busy;private int generation;
    private AuthenticatedLink.Server server;private AuthenticatedLink.Probe probe;
    private DevicePairing pairing;
    private TextView status;private EditText ip,port,pin;private String endpoint="";
    private final Runnable tick=new Runnable(){public void run(){
        synchronized(lock){if(!active)return;if(server!=null){
            status.setText(endpoint+"\n"+server.successes()+" teste(s) autenticado(s) · "+(server.running()?server.remainingSeconds()+" s restantes":"escuta encerrada"));
        }}handler.postDelayed(this,1000);
    }};
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);pairing=new DevicePairing(getApplicationContext());
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(16,12,16,12);root.setBackgroundColor(0xff151310);
        root.setOnApplyWindowInsetsListener((v,i)->{if(Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(s.left+16,s.top+12,s.right+16,s.bottom+12);}else v.setPadding(16,i.getSystemWindowInsetTop()+12,16,i.getSystemWindowInsetBottom()+12);return i;});
        ScrollView scroll=new ScrollView(this);scroll.addView(root);setContentView(scroll);
        label(root,"Teste de conexão",24);
        label(root,"Somente um teste TLS entre aparelhos pareados. Use a mesma rede privada confiável. Nenhuma nota, arquivo ou senha será transmitida. A escuta termina em 5 minutos ou ao sair desta tela.",15);
        status=label(root,"Nenhuma conexão iniciada.",15);status.setTextIsSelectable(true);
        button(root,"Iniciar teste no Android principal",this::chooseAddress);
        button(root,"Encerrar teste",()->stop("Teste encerrado."));
        label(root,"No outro Android",18);
        ip=field(root,"IPv4 privado mostrado no principal");ip.setInputType(android.text.InputType.TYPE_CLASS_PHONE);
        port=field(root,"Porta mostrada no principal");port.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
        pin=field(root,"Impressão SHA-256 completa do principal");pin.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        label(root,"Compare a impressão com o Android principal antes de continuar. O dispositivo cliente precisa estar autorizado nele.",14);
        button(root,"Testar conexão autenticada",this::connect);
        button(root,"Voltar",this::finish);
    }
    private TextView label(LinearLayout root,String text,int size){TextView t=new TextView(this);t.setText(text);t.setTextSize(size);t.setTextColor(0xfff0e4d0);t.setPadding(6,8,6,8);root.addView(t);return t;}
    private EditText field(LinearLayout root,String hint){EditText e=new EditText(this);e.setHint(hint);e.setSingleLine(true);root.addView(e);return e;}
    private void button(LinearLayout root,String text,Runnable action){Button b=new Button(this);b.setAllCaps(false);b.setText(text);b.setOnClickListener(v->action.run());root.addView(b);}
    private void chooseAddress(){
        try{
            java.util.List<String> ips=AuthenticatedLink.localAddresses();if(ips.isEmpty()){status.setText("Nenhum IPv4 privado disponível. Conecte-se à rede Wi-Fi privada.");return;}
            String[] choices=ips.toArray(new String[0]);new AlertDialog.Builder(this).setTitle("Escolha o IP privado deste Android").setItems(choices,(d,n)->startServer(choices[n])).setNegativeButton("Cancelar",null).show();
        }catch(Exception e){status.setText("Não foi possível listar os IPs locais.");}
    }
    private int begin(){
        synchronized(lock){if(!active||busy||probe!=null||(server!=null&&server.running()))return -1;server=null;busy=true;return ++generation;}
    }
    private boolean valid(int token){return active&&generation==token;}
    private void result(int token,String text){runOnUiThread(()->{synchronized(lock){if(valid(token)){busy=false;status.setText(text);}}});}
    private void startServer(String address){
        int token=begin();if(token<0)return;status.setText("Preparando escuta temporária…");
        worker.execute(()->{AuthenticatedLink.Server made=null;
            try{
                AuthenticatedLink.Material m=pairing.tlsMaterial();String fingerprint=m.fingerprint();InetAddress bind=AuthenticatedLink.parseAddress(address);
                synchronized(lock){if(!valid(token))return;made=new AuthenticatedLink.Server(m,pairing,bind);server=made;endpoint="IP: "+address+"\nPorta: "+made.port()+"\nSHA-256:\n"+fingerprint;busy=false;}
            }catch(Exception e){if(made!=null)made.close();result(token,"Não foi possível iniciar o teste. Verifique a rede e a identidade local.");}
        });
    }
    private void connect(){
        final InetAddress address;final int targetPort;final String digest=pin.getText().toString().trim().toLowerCase(Locale.ROOT);
        try{address=AuthenticatedLink.parseAddress(ip.getText().toString().trim());targetPort=Integer.parseInt(port.getText().toString().trim());if(!AuthenticatedLink.privateAddress(address)||targetPort<1||targetPort>65535||!digest.matches("[0-9a-f]{64}"))throw new IllegalArgumentException();}
        catch(Exception e){status.setText("Informe um IPv4 privado, porta válida e os 64 caracteres hexadecimais da impressão SHA-256.");return;}
        int token=begin();if(token<0)return;status.setText("Verificando TLS e identidade…");
        worker.execute(()->{AuthenticatedLink.Probe made=null;
            try{
                made=new AuthenticatedLink.Probe(pairing.tlsMaterial(),address,targetPort,digest);
                synchronized(lock){if(!valid(token)){made.close();return;}probe=made;}
                made.run();result(token,"Conexão autenticada com sucesso. Nenhum dado pessoal enviado.");
            }catch(Exception e){result(token,"Conexão recusada ou indisponível. Confira a rede, porta, impressão e autorização no principal.");}
            finally{if(made!=null)made.close();synchronized(lock){if(probe==made)probe=null;}}
        });
    }
    private void stop(String text){synchronized(lock){generation++;busy=false;if(server!=null)server.close();server=null;if(probe!=null)probe.close();probe=null;}status.setText(text);}
    @Override protected void onStart(){super.onStart();synchronized(lock){active=true;}handler.post(tick);}
    @Override protected void onStop(){synchronized(lock){active=false;}handler.removeCallbacks(tick);stop("Teste encerrado ao sair da tela.");super.onStop();}
    @Override protected void onDestroy(){worker.shutdownNow();super.onDestroy();}
}
