package com.planb.personal;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.*;
import java.util.*;

/** Private favorite-app settings. No passwords, cookies, page content or query parameters. */
final class FavoriteApps {
    static final String OPERA="opera", INTERNAL="internal", CHROME="chrome";
    static final int LIMIT=32;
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
        if(id==null||id.isEmpty()||id.length()>64)throw new IllegalArgumentException("Identificador inválido");
        name=name==null?"":name.trim();
        if(name.isEmpty()||name.length()>60||name.chars().anyMatch(Character::isISOControl))throw new IllegalArgumentException("Informe um nome de até 60 caracteres");
        String sanitized=InternalBrowserActivity.captureUrl(url==null?null:url.trim());
        if(sanitized==null)throw new IllegalArgumentException("Informe um endereço HTTPS válido");
        if(!Arrays.asList(OPERA,INTERNAL,CHROME).contains(engine))throw new IllegalArgumentException("Navegador não suportado");
        return new App(id,name,sanitized,engine);
    }
    synchronized List<App> load()throws Exception{
        String saved=prefs.getString("apps",null);
        if(saved==null)return new ArrayList<>(Arrays.asList(
            new App("chatgpt","ChatGPT","https://chatgpt.com/",OPERA),
            new App("gmail","Gmail","https://mail.google.com/",OPERA),
            new App("calendar","Google Agenda","https://calendar.google.com/",OPERA),
            new App("drive","Google Drive","https://drive.google.com/",OPERA)));
        JSONArray raw=new JSONArray(saved);
        if(raw.length()>LIMIT)throw new IllegalStateException("Lista de favoritos inválida");
        List<App> apps=new ArrayList<>();Set<String> ids=new HashSet<>(),urls=new HashSet<>();
        for(int i=0;i<raw.length();i++){
            JSONObject x=raw.getJSONObject(i);
            App app=validate(x.getString("id"),x.getString("name"),x.getString("url"),x.getString("engine"));
            if(!app.url.equals(x.getString("url"))||!ids.add(app.id)||!urls.add(app.url))throw new IllegalStateException("Lista de favoritos inválida; dados preservados");
            apps.add(app);
        }
        return apps;
    }
    private void write(List<App> apps)throws Exception{
        JSONArray raw=new JSONArray();for(App a:apps)raw.put(a.json());
        if(!prefs.edit().putString("apps",raw.toString()).commit())throw new IllegalStateException("Não foi possível gravar favoritos");
    }
    synchronized void save(String id,String name,String url,String engine)throws Exception{
        List<App> apps=load();App app=validate(id==null?UUID.randomUUID().toString():id,name,url,engine);int index=-1;
        for(int i=0;i<apps.size();i++){
            App other=apps.get(i);
            if(other.id.equals(app.id))index=i;
            else if(other.url.equals(app.url))throw new IllegalArgumentException("Endereço já adicionado. Edite o favorito existente.");
        }
        if(id!=null&&index<0)throw new IllegalArgumentException("Favorito não encontrado");
        if(index<0){if(apps.size()>=LIMIT)throw new IllegalArgumentException("Limite de 32 aplicativos");apps.add(app);}else apps.set(index,app);
        write(apps);
    }
    synchronized void remove(String id)throws Exception{
        List<App> apps=load();if(!apps.removeIf(a->a.id.equals(id)))throw new IllegalArgumentException("Favorito não encontrado");write(apps);
    }
}
