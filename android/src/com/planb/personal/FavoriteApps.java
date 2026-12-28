package com.planb.personal;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.*;
import java.util.*;

/** Private favorite-app settings. No passwords, cookies, page content or query parameters. */
final class FavoriteApps {
    static final String OPERA="opera", INTERNAL="internal", CHROME="chrome";
    static final int LIMIT=32, MAX_BACKUP=512*1024;
    private static final String FORMAT="plan-b-favoritos-v1";
    // Multiple activities may hold FavoriteApps instances. Guard read/plan/write across all.
    private static final Object LOCK=new Object();
    static final class ImportPlan {
        final String before;
        final List<App> result;
        final int imported,unchanged,conflicts,previous;
        final boolean pristine;
        private ImportPlan(String before,List<App> result,int imported,int unchanged,int conflicts,int previous,boolean pristine){
            this.before=before;this.result=Collections.unmodifiableList(new ArrayList<>(result));
            this.imported=imported;this.unchanged=unchanged;this.conflicts=conflicts;this.previous=previous;this.pristine=pristine;
        }
        String description(){
            if(pristine)return "A lista inicial de fábrica, ainda não personalizada, será substituída pelos "+imported+" atalhos do arquivo. Nenhum registro ou conta será alterado.";
            return imported+" novos atalhos · "+unchanged+" já iguais · "+conflicts+" conflitos mantidos no telefone. Nenhum favorito existente será removido ou sobrescrito.";
        }
    }
    static final class App {
        final String id,name,url,engine;
        App(String id,String name,String url,String engine){this.id=id;this.name=name;this.url=url;this.engine=engine;}
        JSONObject json()throws JSONException{return new JSONObject().put("id",id).put("name",name).put("url",url).put("engine",engine);}
    }
    private final SharedPreferences prefs;
    FavoriteApps(Context context){prefs=context.getSharedPreferences("browser-favorite-apps",Context.MODE_PRIVATE);}
    static String engineLabel(String engine){
        if(OPERA.equals(engine))return "Opera integrado";
        if(CHROME.equals(engine))return "Chrome";
        return "Navegador interno";
    }
    private static App validate(String id,String name,String url,String engine)throws Exception{
        if(id==null||!id.matches("[A-Za-z0-9._-]{1,64}"))throw new IllegalArgumentException("Identificador inválido");
        name=name==null?"":name.trim();
        if(name.isEmpty()||name.length()>60||name.chars().anyMatch(Character::isISOControl))throw new IllegalArgumentException("Informe um nome de até 60 caracteres");
        String sanitized=InternalBrowserActivity.captureUrl(url==null?null:url.trim());
        if(sanitized==null)throw new IllegalArgumentException("Informe um endereço HTTPS válido");
        if(!Arrays.asList(OPERA,INTERNAL,CHROME).contains(engine))throw new IllegalArgumentException("Navegador não suportado");
        return new App(id,name,sanitized,engine);
    }
    List<App> load()throws Exception{synchronized(LOCK){return loadLocked(prefs.getString("apps",null));}}
    private List<App> loadLocked(String saved)throws Exception{
        if(saved==null)return new ArrayList<>(Arrays.asList(
            new App("chatgpt","ChatGPT","https://chatgpt.com/",OPERA),
            new App("gmail","Gmail","https://mail.google.com/",OPERA),
            new App("calendar","Google Agenda","https://calendar.google.com/",OPERA),
            new App("drive","Google Drive","https://drive.google.com/",OPERA)));
        return parseApps(new JSONArray(saved),false);
    }
    private static List<App> parseApps(JSONArray raw,boolean strict)throws Exception{
        if(raw.length()>LIMIT)throw new IllegalStateException("Lista de favoritos inválida");
        List<App> apps=new ArrayList<>();Set<String> ids=new HashSet<>(),urls=new HashSet<>();
        for(int i=0;i<raw.length();i++){
            JSONObject x=raw.getJSONObject(i);
            if(strict&&(x.length()!=4||!(x.opt("id") instanceof String)||!(x.opt("name") instanceof String)||!(x.opt("url") instanceof String)||!(x.opt("engine") instanceof String)))throw new IllegalArgumentException("Campos de favorito inválidos");
            App app=validate(x.getString("id"),x.getString("name"),x.getString("url"),x.getString("engine"));
            if(!app.url.equals(x.getString("url"))||(strict&&!app.name.equals(x.getString("name")))||!ids.add(app.id)||!urls.add(app.url))throw new IllegalStateException("Lista de favoritos inválida; dados preservados");
            apps.add(app);
        }
        return apps;
    }
    private static JSONArray encode(List<App> apps)throws Exception{
        JSONArray raw=new JSONArray();for(App a:apps)raw.put(a.json());return raw;
    }
    private void write(List<App> apps)throws Exception{
        JSONArray raw=encode(apps);
        if(!prefs.edit().putString("apps",raw.toString()).commit())throw new IllegalStateException("Não foi possível gravar favoritos");
    }
    void save(String id,String name,String url,String engine)throws Exception{synchronized(LOCK){
        List<App> apps=loadLocked(prefs.getString("apps",null));App app=validate(id==null?UUID.randomUUID().toString():id,name,url,engine);int index=-1;
        for(int i=0;i<apps.size();i++){
            App other=apps.get(i);
            if(other.id.equals(app.id))index=i;
            else if(other.url.equals(app.url))throw new IllegalArgumentException("Endereço já adicionado. Edite o favorito existente.");
        }
        if(id!=null&&index<0)throw new IllegalArgumentException("Favorito não encontrado");
        if(index<0){if(apps.size()>=LIMIT)throw new IllegalArgumentException("Limite de 32 aplicativos");apps.add(app);}else apps.set(index,app);
        write(apps);
    }}
    void remove(String id)throws Exception{synchronized(LOCK){
        List<App> apps=loadLocked(prefs.getString("apps",null));if(!apps.removeIf(a->a.id.equals(id)))throw new IllegalArgumentException("Favorito não encontrado");write(apps);
    }}
    JSONObject exportBackup()throws Exception{synchronized(LOCK){
        return new JSONObject().put("formato",FORMAT).put("apps",encode(loadLocked(prefs.getString("apps",null))));
    }}
    private static boolean same(App a,App b){return a.id.equals(b.id)&&a.name.equals(b.name)&&a.url.equals(b.url)&&a.engine.equals(b.engine);}
    ImportPlan previewBackup(JSONObject b)throws Exception{synchronized(LOCK){
        if(b==null||b.length()!=2||!FORMAT.equals(b.opt("formato"))||b.optJSONArray("apps")==null)throw new IllegalArgumentException("Use um backup Plan-B de favoritos");
        List<App> incoming=parseApps(b.getJSONArray("apps"),true);
        String before=prefs.getString("apps",null);
        List<App> current=loadLocked(before);
        if(before==null)return new ImportPlan(null,incoming,incoming.size(),0,0,current.size(),true);
        List<App> merged=new ArrayList<>(current);
        int added=0,unchanged=0,conflicts=0;
        for(App a:incoming){
            App collision=null;
            for(App existing:merged)if(existing.id.equals(a.id)||existing.url.equals(a.url)){collision=existing;break;}
            if(collision!=null){if(same(collision,a))unchanged++;else conflicts++;continue;}
            merged.add(a);added++;
        }
        if(merged.size()>LIMIT)throw new IllegalArgumentException("A união excede 32 atalhos; nenhum favorito foi alterado");
        return new ImportPlan(before,merged,added,unchanged,conflicts,current.size(),false);
    }}
    int applyBackup(ImportPlan plan)throws Exception{synchronized(LOCK){
        if(plan==null||!Objects.equals(plan.before,prefs.getString("apps",null)))throw new IllegalStateException("Favoritos mudaram desde a prévia; abra o arquivo novamente");
        if(plan.pristine||plan.imported>0)write(plan.result);
        return plan.imported;
    }}
}
