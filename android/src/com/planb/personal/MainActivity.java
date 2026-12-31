package com.planb.personal;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.view.Gravity;
import android.widget.*;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.*;

public final class MainActivity extends Activity {
    private static final int BG=0xff151310,PANEL=0xff221e19,TEXT=0xfff2e9d9,MUTED=0xffb4a89a,ACCENT=0xffe6ae62;
    private static final String[] CATEGORIES={"Ideia","Trabalho","Família","Projeto","Pessoal","Outro"};
    private static final int EXPORT=81;
    // One ordered worker per process. An Activity recreated during sync waits for the previous write.
    private static final ExecutorService executor=Executors.newSingleThreadExecutor();
    private Vault vault;
    private JSONObject state;
    private LinearLayout rows;
    private TextView message,linkStatus,pcStatus,count;
    private EditText note,thread,pairLink;
    private Spinner category;
    private Button save,chat,saveThread,clearThread,pair,sync,forget,portal,export,retry;
    private boolean busy=true,storageBroken=false,dead=false,autoWorkspace=true;
    private String pendingShare=null;
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        getWindow().setStatusBarColor(BG);getWindow().setNavigationBarColor(BG);
        state=emptyState();
        build();
        acceptShare(getIntent());setIntent(new Intent(Intent.ACTION_MAIN));
        loadVault();
    }
    private static JSONObject emptyState(){
        JSONObject s=new JSONObject();try{s.put("notes",new JSONArray());}catch(Exception ignored){}return s;
    }
    private void loadVault(){
        if(dead)return;
        busy=true;render();tell("Preparando armazenamento protegido…");
        final android.content.Context context=getApplicationContext();
        executor.execute(()->{
            Vault loaded=null;JSONObject value=null;
            try{loaded=new Vault(context);value=loaded.load();}catch(Exception ignored){}
            final Vault nextVault=loaded;final JSONObject next=value;
            runOnUiThread(()->{
                if(dead)return;
                busy=false;storageBroken=next==null;vault=storageBroken?null:nextVault;
                if(!storageBroken)state=next;
                render();
                tell(storageBroken?"Armazenamento protegido indisponível. Seus dados não foram apagados. Tente novamente.":"Plan-B pronto. Funciona sem computador e sem internet.");
                if(!storageBroken&&pendingShare!=null){String share=pendingShare;pendingShare=null;autoWorkspace=false;reviewShared(share);}
                
                autoWorkspace=false;
            });
        });
    }
    private int dp(int value){return (int)(getResources().getDisplayMetrics().density*value+.5f);}
    private GradientDrawable rounded(int color,int radius){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));return d;}
    private LinearLayout panel(LinearLayout root,String title){
        LinearLayout p=new LinearLayout(this);p.setOrientation(LinearLayout.VERTICAL);p.setPadding(dp(16),dp(14),dp(16),dp(14));p.setBackground(rounded(PANEL,16));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.setMargins(0,dp(10),0,dp(4));root.addView(p,lp);
        p.addView(label(title,19,TEXT,true));return p;
    }
    private TextView label(String text,int size,int color,boolean bold){
        TextView t=new TextView(this);t.setText(text);t.setTextColor(color);t.setTextSize(size);if(bold)t.setTypeface(null,Typeface.BOLD);
        t.setPadding(0,dp(3),0,dp(5));return t;
    }
    private Button button(LinearLayout parent,String title,boolean primary,Runnable action){
        Button b=new Button(this);b.setText(title);b.setAllCaps(false);b.setTextSize(15);b.setTextColor(primary?BG:TEXT);
        b.setBackground(rounded(primary?ACCENT:0xff393129,10));b.setPadding(dp(12),dp(10),dp(12),dp(10));b.setMinHeight(dp(48));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.setMargins(0,dp(6),0,0);parent.addView(b,lp);b.setOnClickListener(v->action.run());return b;
    }
    private EditText input(LinearLayout p,String hint,int length,boolean multi){
        EditText e=new EditText(this);e.setHint(hint);e.setHintTextColor(MUTED);e.setTextColor(TEXT);e.setTextSize(16);e.setBackground(rounded(0xff302921,10));
        e.setPadding(dp(12),dp(11),dp(12),dp(11));e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(length)});
        e.setInputType(InputType.TYPE_CLASS_TEXT|(multi?InputType.TYPE_TEXT_FLAG_MULTI_LINE:InputType.TYPE_TEXT_VARIATION_URI));e.setSingleLine(!multi);
        if(multi){e.setMinLines(4);e.setMaxLines(9);e.setGravity(Gravity.TOP|Gravity.START);}
        e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.setMargins(0,dp(7),0,dp(4));p.addView(e,lp);return e;
    }
    private void build(){
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);scroll.setBackgroundColor(BG);
        LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(dp(18),dp(12),dp(18),dp(22));
        scroll.addView(root,new ScrollView.LayoutParams(-1,-2));setContentView(scroll);
        scroll.setOnApplyWindowInsetsListener((v,insets)->{
            if(android.os.Build.VERSION.SDK_INT>=30){
                android.graphics.Insets safe=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                scroll.setPadding(safe.left,safe.top,safe.right,safe.bottom);
            }else scroll.setPadding(0,insets.getSystemWindowInsetTop(),0,insets.getSystemWindowInsetBottom());
            return insets;
        });
        root.addView(label("Plan-B",30,ACCENT,true));root.addView(label("Alpha "+BuildVersion.ALPHA+" · Android",13,MUTED,false));
        LinearLayout dashboard=panel(root,"Painel compartilhado");
        dashboard.addView(label("O painel central agora funciona no próprio telefone, sem PC. O painel legado do Windows continua opcional.",14,MUTED,false));
        button(dashboard,"Abrir Plan-B completo",true,()->startActivity(new Intent(this,LocalWorkspaceActivity.class)));
        button(dashboard,"Abrir painel legado do PC",false,this::openWorkspace);
        LinearLayout capture=panel(root,"Captura rápida");capture.addView(label("Guarde suas ideias mesmo sem computador ou internet.",14,MUTED,false));
        note=input(capture,"Escreva ou cole um trecho do ChatGPT…",8000,true);
        category=new Spinner(this);ArrayAdapter<String> adapter=new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,CATEGORIES);category.setAdapter(adapter);
        capture.addView(category,new LinearLayout.LayoutParams(-1,dp(48)));save=button(capture,"Guardar no aparelho",true,this::saveNote);
        message=label("",14,ACCENT,false);capture.addView(message);message.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        retry=button(capture,"Tentar novamente",false,this::loadVault);retry.setVisibility(View.GONE);
        LinearLayout chatPanel=panel(root,"ChatGPT · sua conversa");
        linkStatus=label("",14,MUTED,false);chatPanel.addView(linkStatus);
        chat=button(chatPanel,"Abrir ChatGPT",true,()->{if(!busy)startActivity(new Intent(this,InternalBrowserActivity.class).putExtra("url",storageBroken?Policy.CHATGPT:state.optString("thread",Policy.CHATGPT)));});
        button(chatPanel,"Abrir no Opera",false,()->{if(!busy)showBrowser(storageBroken?Policy.CHATGPT:state.optString("thread",Policy.CHATGPT));});
        button(chatPanel,"Abrir no Chrome (alternativa)",false,()->{if(!busy&&!Browser.open(this,storageBroken?Policy.CHATGPT:state.optString("thread",Policy.CHATGPT),true))tell("Chrome indisponível.");});
        thread=input(chatPanel,"Cole o endereço privado da conversa",2048,false);
        saveThread=button(chatPanel,"Vincular conversa",false,this::pinThread);
        clearThread=button(chatPanel,"Remover vínculo local",false,()->confirm("Remover somente o atalho? A conversa no ChatGPT não será apagada.",()->change(s->s.remove("thread"))));
        chatPanel.addView(label("Opera é a primeira opção, inclusive sem Custom Tabs. O Chrome continua como alternativa explícita. A sessão é do navegador. Volte ao Plan-B e cole a resposta, ou use Compartilhar → Plan-B. Sem copiar cookies ou histórico automaticamente.",13,MUTED,false));
        LinearLayout pc=panel(root,"Computador · banco central");
        pcStatus=label("",14,MUTED,false);pc.addView(pcStatus);
        pairLink=input(pc,"Link de pareamento https://…ts.net/#pair=…",300,false);
        pair=button(pc,"Vincular PC",false,this::pairComputer);
        sync=button(pc,"Enviar notas ao PC",true,this::confirmSync);
        forget=button(pc,"Esquecer vínculo",false,()->confirm("Esquecer a sessão neste aparelho? Revogue também o dispositivo no PC. Notas e destino anterior serão preservados.",()->change(s->s.remove("token"))));
        portal=button(pc,"Abrir painel privado do PC",false,()->{String origin=state.optString("origin","");if(Policy.origin(origin))showBrowser(origin+"/");});
        pc.addView(label("Use o link gerado pelo Desktop e o Tailscale ativo nos dois aparelhos. O painel web privado usa seu próprio vínculo de navegador. Nenhum envio automático para outro computador.",13,MUTED,false));
        LinearLayout list=panel(root,"Minhas notas");count=label("",14,MUTED,false);list.addView(count);
        rows=new LinearLayout(this);rows.setOrientation(LinearLayout.VERTICAL);list.addView(rows);
        export=button(list,"Exportar notas (JSON)",false,this::exportNotes);
        LinearLayout web=panel(root,"Outros dispositivos");
        web.addView(label("A versão web publicada usa um banco separado do PC. Abra para testar os módulos da nuvem; a Alpha Android não mistura os dados automaticamente.",13,MUTED,false));
        button(web,"Abrir Plan-B Web publicado",false,()->showBrowser(Policy.CLOUD));
        render();
    }
    private void tell(String text){if(message!=null)message.setText(text);}
    private JSONArray notes(){return state.optJSONArray("notes");}
    private interface Mutation{void apply(JSONObject s)throws Exception;}
    private boolean change(Mutation mutation){
        if(dead||busy||storageBroken||vault==null)return false;
        final JSONObject next;
        try{next=vault.load();}catch(Exception e){storageBroken=true;render();tell("Armazenamento protegido indisponível. Tente novamente sem apagar os dados.");return false;}
        try{mutation.apply(next);vault.save(next);state=next;render();return true;}
        catch(Exception e){tell("Não foi possível guardar a alteração. Os dados anteriores foram mantidos.");return false;}
    }
    private void render(){
        if(rows==null)return;
        String bound=state.optString("thread","");
        linkStatus.setText(!bound.isEmpty()?"Conversa vinculada neste aparelho.":"Nenhuma conversa vinculada. O ChatGPT abrirá normalmente até você vincular.");
        chat.setText(bound.isEmpty()?"Abrir ChatGPT":"Retomar conversa vinculada");clearThread.setEnabled(!busy&&!storageBroken&&!bound.isEmpty());
        String origin=state.optString("origin",""),instance=state.optString("instance","");
        boolean linked=Policy.origin(origin)&&Policy.instance(instance)&&Policy.token(state.optString("token",""));
        pcStatus.setText(linked?"Vínculo salvo: "+origin+"\nConexão conferida ao enviar.":origin.isEmpty()?"Sem computador vinculado. Notas ficam neste aparelho.":"Vínculo indisponível: "+origin+"\nGere outro código quando o PC estiver disponível.");
        JSONArray values=notes();int pending=0,sent=0,eligible=0;
        rows.removeAllViews();
        if(values!=null)for(int i=values.length()-1;i>=0;i--){
            JSONObject item=values.optJSONObject(i);if(item==null)continue;String id=item.optString("id","");boolean done=item.optBoolean("sent",false);
            if(done)sent++;else {pending++;if(Policy.eligible(item.optString("target",""),instance))eligible++;}
            LinearLayout row=new LinearLayout(this);row.setOrientation(LinearLayout.VERTICAL);row.setPadding(0,dp(10),0,dp(8));
            String text=item.optString("text","");String preview=text.length()>200?text.substring(0,200)+"…":text;
            TextView t=label(item.optString("category","Outro")+" · "+(done?"Confirmada no PC":item.optBoolean("attempted")?"Pendente · tentativa registrada":"Pendente"),13,ACCENT,true);
            row.addView(t);row.addView(label(preview,15,TEXT,false));rows.addView(row);
            button(row,"Ver / copiar nota",false,()->showNote(id));
            if(!done&&!item.optBoolean("attempted")) {
                Button edit=button(row,"Editar nota",false,()->editNote(id));edit.setEnabled(!busy&&!storageBroken);
            }else button(row,"Criar rascunho a partir desta nota",false,()->{if(!busy&&!storageBroken)fillNote(text);});
            Button remove=button(row,"Remover deste aparelho",false,()->confirm("Remover esta cópia local? Se já houve envio, a nota pode continuar no PC.",()->removeNote(id)));remove.setEnabled(!busy&&!storageBroken);
        }
        count.setText(pending+" pendente(s) · "+sent+" confirmada(s) no PC");
        boolean ready=!busy&&!storageBroken&&!dead;
        retry.setVisibility(storageBroken?View.VISIBLE:View.GONE);retry.setEnabled(!busy&&!dead);
        save.setEnabled(ready);note.setEnabled(ready);category.setEnabled(ready);saveThread.setEnabled(ready);thread.setEnabled(ready);pair.setEnabled(ready);pairLink.setEnabled(ready);
        sync.setEnabled(ready&&linked&&eligible>0);forget.setEnabled(ready&&linked);portal.setEnabled(ready&&Policy.origin(origin));export.setEnabled(ready&&values!=null&&values.length()>0);chat.setEnabled(!busy);
    }
    private void saveNote(){
        String text=note.getText().toString().trim();if(!Policy.text(text)){tell("Escreva de 1 a 8.000 caracteres válidos.");return;}
        String cat=(String)category.getSelectedItem();
        if(notes().length()>=100){tell("Limite de 100 notas. Exporte e remova algumas antes de salvar.");return;}
        int n=0;for(int i=0;i<notes().length();i++)if(!notes().optJSONObject(i).optBoolean("sent"))n++;
        if(n>=50){tell("Fila de 50 pendências cheia. Envie ou exporte antes de continuar.");return;}
        if(change(s->{String target=s.optString("instance","");JSONObject row=new JSONObject().put("id",UUID.randomUUID().toString()).put("text",text).put("category",cat).put("at",Instant.now().toString()).put("sent",false).put("attempted",false);if(Policy.instance(target))row.put("target",target);s.getJSONArray("notes").put(row);})){
            note.setText("");tell("Nota guardada no aparelho. Nenhum envio automático.");
        }
    }
    private JSONObject find(String id){if(notes()!=null)for(int i=0;i<notes().length();i++){JSONObject n=notes().optJSONObject(i);if(n!=null&&id.equals(n.optString("id")))return n;}return null;}
    private void showNote(String id){
        JSONObject item=find(id);if(item==null)return;
        String text=item.optString("text");
        new AlertDialog.Builder(this).setTitle(item.optString("category","Nota")).setMessage(text)
            .setPositiveButton("Copiar",(d,w)->{android.content.ClipboardManager clipboard=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Plan-B",text));tell("Texto copiado.");})
            .setNegativeButton("Fechar",null).show();
    }
    private void editNote(String id){
        if(busy||storageBroken)return;
        JSONObject item=find(id);if(item==null||item.optBoolean("attempted")||item.optBoolean("sent"))return;
        EditText editor=new EditText(this);editor.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        editor.setFilters(new InputFilter[]{new InputFilter.LengthFilter(8000)});editor.setText(item.optString("text"));editor.setMinLines(4);
        new AlertDialog.Builder(this).setTitle("Editar nota não enviada").setView(editor)
            .setPositiveButton("Salvar",(d,w)->{
                String text=editor.getText().toString().trim();if(!Policy.text(text)){tell("Texto inválido. Nota original mantida.");return;}
                if(change(s->{JSONArray a=s.getJSONArray("notes");for(int i=0;i<a.length();i++){
                    JSONObject n=a.getJSONObject(i);if(id.equals(n.optString("id"))&&!n.optBoolean("attempted")&&!n.optBoolean("sent")){n.put("text",text);return;}
                }throw new IllegalStateException();}))tell("Nota atualizada.");
            }).setNegativeButton("Cancelar",null).show();
    }
    private void removeNote(String id){
        if(change(s->{JSONArray a=s.getJSONArray("notes");for(int i=0;i<a.length();i++)if(id.equals(a.getJSONObject(i).optString("id"))){a.remove(i);break;}}))tell("Cópia local removida.");
    }
    private void confirm(String question,Runnable action){new AlertDialog.Builder(this).setTitle("Confirmar").setMessage(question).setPositiveButton("Confirmar",(d,w)->action.run()).setNegativeButton("Cancelar",null).show();}
    private void pinThread(){
        String url=Policy.thread(thread.getText().toString());
        if(url==null){tell("Use o endereço privado chatgpt.com/c/… ou chatgpt.com/g/…/c/…, não o link público de compartilhar.");return;}
        if(change(s->s.put("thread",url))){thread.setText("");tell("Conversa vinculada. Entre na mesma conta do ChatGPT ao abri-la.");}
    }
    private void openWorkspace(){
        if(busy||storageBroken){tell("Aguarde a preparação do armazenamento.");return;}
        String origin=state.optString("origin"),token=state.optString("token");
        if(!Policy.origin(origin)||!Policy.token(token)||!state.optBoolean("workspaceAllowed")){
            new AlertDialog.Builder(this).setTitle("Vincular o painel completo").setMessage("No Windows: Captura rápida → Ponte celular, inicie a ponte HTTPS verificada, marque Permitir painel compartilhado e gere um novo link. Cole-o na seção Computador deste aplicativo.").setPositiveButton("Entendi",null).show();return;
        }
        startActivity(new Intent(this,WorkspaceActivity.class).putExtra("origin",origin).putExtra("token",token));
    }
    private void showBrowser(String url){if(!Browser.open(this,url))tell("Não foi possível abrir o navegador. Confira a instalação do Opera ou Chrome.");}
    private interface Job{String run(JSONObject working)throws Exception;}
    private void runJob(Job task,boolean revokeOn401){
        if(dead||busy||storageBroken||vault==null)return;
        busy=true;render();tell("Comunicando com o computador…");
        executor.execute(()->{
            String result;JSONObject latest=null;
            try{JSONObject working=vault.load();result=task.run(working);}
            catch(Bridge.Failure e){result=e.getMessage()+" Notas pendentes preservadas.";
                if(revokeOn401&&e.status==401)try{JSONObject current=vault.load();current.remove("token");vault.save(current);}catch(Exception ignored){}
            }catch(Exception e){result="PC indisponível, erro de conexão ou confirmação inválida. Notas pendentes preservadas.";}
            try{latest=vault.load();}catch(Exception ignored){}
            final JSONObject updated=latest;final String feedback=result;
            runOnUiThread(()->{if(dead)return;busy=false;if(updated!=null)state=updated;else storageBroken=true;render();tell(storageBroken?"Armazenamento indisponível. Tente novamente; os dados não foram apagados.":feedback);if(!storageBroken&&pendingShare!=null){String share=pendingShare;pendingShare=null;reviewShared(share);}});
        });
    }
    private void pairComputer(){
        Policy.Pair p=Policy.pair(pairLink.getText().toString());if(p==null){tell("Cole o link HTTPS privado completo gerado pelo Plan-B Desktop.");return;}
        confirm("Vincular ao computador "+p.origin+"? O código é de uso único. Notas já destinadas a outro PC não serão redirecionadas.",()->{
            pairLink.setText("");
            runJob(s->{JSONObject r=Bridge.post(p.origin,"/pair",new JSONObject().put("name","Plan-B Android").put("code",p.code),null);
                String token=r.optString("token"),instance=r.optString("instance");
                if(!Policy.token(token)||!Policy.instance(instance))throw new IllegalStateException("Resposta de vínculo inválida");
                s.put("origin",p.origin).put("instance",instance).put("token",token).put("workspaceAllowed",r.optBoolean("workspaceAllowed"));vault.save(s);
                return r.optBoolean("workspaceAllowed")?"Vínculo salvo. Abra Plan-B completo.":"Vínculo salvo. Para o painel completo, autorize essa opção no PC.";},false);
        });
    }
    private void confirmSync(){
        String origin=state.optString("origin"),instance=state.optString("instance");
        if(!Policy.origin(origin)||!Policy.instance(instance))return;
        confirm("Enviar notas pendentes destinadas a "+origin+"? Notas sem destino serão vinculadas a este PC. Notas destinadas a outro PC serão preservadas.",()->runJob(s->{
            String token=s.optString("token");String pc=s.optString("origin"),target=s.optString("instance");
            JSONObject check=Bridge.post(pc,"/check",new JSONObject(),token);
            if(!check.optBoolean("connected")||!target.equals(check.optString("instance")))throw new IllegalStateException("Instalação diferente");
            JSONArray all=s.getJSONArray("notes");int sent=0,blocked=0;long deadline=android.os.SystemClock.elapsedRealtime()+25000L;
            for(int i=0;i<all.length();i++){
                JSONObject n=all.getJSONObject(i);if(n.optBoolean("sent"))continue;
                if(!Policy.eligible(n.optString("target",""),target)){blocked++;continue;}
                if(sent>0&&android.os.SystemClock.elapsedRealtime()>=deadline)return sent+" nota(s) confirmada(s). Envie as demais novamente.";
                // Retain exact capture ID and payload even if the request gets lost after server commit.
                n.put("target",target).put("attempted",true);vault.save(s);
                JSONObject result=Bridge.post(pc,"/capture",new JSONObject().put("captureId",n.getString("id")).put("category",n.getString("category")).put("text",n.getString("text")),token);
                if(!Policy.receipt(result.optBoolean("saved"),result.optString("captureId"),result.optString("instance"),n.getString("id"),target))throw new IllegalStateException("Confirmação inválida");
                n.put("sent",true);vault.save(s);sent++;
            }
            return sent+" nota(s) confirmada(s) no banco central. "+blocked+" de outro computador preservada(s).";
        },true));
    }
    private void exportNotes(){
        if(busy||storageBroken)return;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("application/json");i.putExtra(Intent.EXTRA_TITLE,"Plan-B-notas.json");try{startActivityForResult(i,EXPORT);}catch(Exception e){tell("Exportação indisponível.");}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);if(request!=EXPORT||result!=RESULT_OK||data==null||data.getData()==null||busy)return;
        try(java.io.OutputStream out=getContentResolver().openOutputStream(data.getData(),"wt")){
            if(out==null)throw new IllegalStateException();out.write(new JSONObject().put("format","planb-android-notes-v1").put("notes",notes()).toString(2).getBytes(StandardCharsets.UTF_8));tell("Notas exportadas sem token, endereço do PC ou link do ChatGPT. Guarde o arquivo com cuidado.");
        }catch(Exception e){tell("Exportação não confirmada.");}
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);acceptShare(intent);setIntent(new Intent(Intent.ACTION_MAIN));}
    private void acceptShare(Intent intent){
        if(dead||intent==null||!Intent.ACTION_SEND.equals(intent.getAction())||!"text/plain".equals(intent.getType()))return;
        final String value;
        try{CharSequence raw=intent.getCharSequenceExtra(Intent.EXTRA_TEXT);if(raw==null)return;value=raw.toString();}
        catch(RuntimeException malformed){tell("Compartilhamento inválido. Nenhum dado foi salvo.");return;}
        // Never silently truncate or save shared content.
        if(!Policy.text(value)){tell("Texto compartilhado inválido ou acima de 8.000 caracteres. Copie em partes.");return;}
        if(busy||storageBroken){if(pendingShare==null){pendingShare=value;tell("Compartilhamento recebido; revise ao terminar a operação.");}else tell("Já há um compartilhamento aguardando revisão. Reenvie este trecho depois.");return;}
        reviewShared(value);
    }
    private void reviewShared(String value){
        String url=Policy.thread(value);
        if(url!=null){
            new AlertDialog.Builder(this).setTitle("Conversa recebida").setMessage("Preencher o vínculo para revisão? Nenhuma conversa será aberta ou salva automaticamente.")
                .setPositiveButton("Revisar",(d,w)->{thread.setText(url);thread.requestFocus();tell("Revise e toque em Vincular conversa.");})
                .setNeutralButton("Como nota",(d,w)->fillNote(value)).setNegativeButton("Cancelar",null).show();
        }else fillNote(value);
    }
    private void fillNote(String value){
        if(!note.getText().toString().trim().isEmpty()){
            new AlertDialog.Builder(this).setTitle("Rascunho já preenchido").setMessage("Substituir o texto não salvo pelo compartilhamento?").setPositiveButton("Substituir",(d,w)->{note.setText(value);note.requestFocus();tell("Revise o texto antes de guardar.");}).setNegativeButton("Manter rascunho",null).show();
        }else{note.setText(value);note.requestFocus();tell("Revise o texto antes de guardar.");}
    }
    @Override protected void onDestroy(){dead=true;super.onDestroy();}
}
