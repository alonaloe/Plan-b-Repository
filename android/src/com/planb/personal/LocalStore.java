package com.planb.personal;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteDatabaseCorruptException;
import android.content.ContentValues;
import android.net.Uri;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

/** Private, on-device SQLite engine; shared Desktop record schema supplied by the build. */
final class LocalStore implements AutoCloseable {
    static final int MAX_BACKUP=24*1024*1024;
    private final SQLiteDatabase db;
    private final JSONObject schema,defaults;
    private static final String VERSION="2.5-android-alpha."+BuildVersion.ALPHA;
    private static final Set<String> READ_ONLY=new HashSet<>(Arrays.asList("financeMovements","geoNetworks","conversationArchives","rateObservations","apps"));
    static class Failure extends Exception {final int status;Failure(int s,String m){super(m);status=s;}}
    static void check(boolean ok,int code,String msg)throws Failure{if(!ok)throw new Failure(code,msg);}
    static String read(InputStream in,int max)throws IOException{
        try(InputStream source=in;ByteArrayOutputStream dest=new ByteArrayOutputStream()){
            byte[] buf=new byte[8192];int n;while((n=source.read(buf))!=-1){if(dest.size()+n>max)throw new IOException("Arquivo excede o limite");dest.write(buf,0,n);}return dest.toString("UTF-8");
        }
    }
    LocalStore(Context context)throws Exception{
        JSONObject shared=new JSONObject(read(context.getAssets().open("record-schema.json"),256*1024));
        schema=shared.getJSONObject("schema");defaults=shared.getJSONObject("defaults");
        // The default Android corruption handler can delete the corrupted file.
        // Keep the original bytes and fail closed instead.
        File database=context.getDatabasePath("plan-b-core.sqlite");
        if(database.isFile()&&database.length()>0){
            byte[] header=new byte[16];int count;
            try(InputStream in=new FileInputStream(database)){count=in.read(header);}
            if(count!=16||!Arrays.equals(header,"SQLite format 3\0".getBytes(StandardCharsets.UTF_8)))
                throw new SQLiteDatabaseCorruptException("Cabeçalho SQLite inválido; arquivo preservado");
        }
        db=context.openOrCreateDatabase("plan-b-core.sqlite",Context.MODE_PRIVATE,null,
            broken->{throw new SQLiteDatabaseCorruptException("Banco Plan-B indisponível; arquivo preservado");});
        try {
        db.execSQL("CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, data TEXT NOT NULL)");
        db.execSQL("CREATE INDEX IF NOT EXISTS records_kind ON records(kind)");
        db.execSQL("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS undo (token TEXT PRIMARY KEY, kind TEXT NOT NULL, record_id INTEGER NOT NULL, snapshot TEXT NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS archive_files (digest TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL, created TEXT NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS archive_blocks (digest TEXT NOT NULL, part INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(digest,part))");
        db.beginTransaction();
        try{
            if(meta("instance")==null){
                try(Cursor existing=db.rawQuery("SELECT COUNT(*) FROM records",null)){check(existing.moveToFirst()&&existing.getLong(0)==0,409,"Banco sem identificação; registros preservados");}
                add("spaces",obj("name","Pessoal","kind","pessoal","color","#e0a458"));
                add("spaces",obj("name","Trabalho","kind","empresa","color","#6fb3a8"));
                add("spaces",obj("name","Comunidades","kind","comunidade","color","#c98bb9"));
                setMeta("instance",UUID.randomUUID().toString());setMeta("dirty","false");
            }
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
        }catch(Exception e){db.close();throw e;}
    }
    @Override public synchronized void close(){db.close();}
    private static JSONObject obj(Object... parts)throws JSONException{JSONObject o=new JSONObject();for(int i=0;i<parts.length;i+=2)o.put((String)parts[i],parts[i+1]);return o;}
    private static JSONObject copy(JSONObject o)throws JSONException{return new JSONObject(o.toString());}
    private static String now(){return Instant.now().toString();}
    private String meta(String key){try(Cursor c=db.rawQuery("SELECT value FROM meta WHERE key=?",new String[]{key})){return c.moveToFirst()?c.getString(0):null;}}
    private void setMeta(String key,String value){ContentValues v=new ContentValues();v.put("key",key);v.put("value",value);db.insertWithOnConflict("meta",null,v,SQLiteDatabase.CONFLICT_REPLACE);}
    private JSONArray list(String kind)throws JSONException{
        JSONArray out=new JSONArray();try(Cursor c=db.rawQuery("SELECT id,data FROM records WHERE kind=? ORDER BY id DESC",new String[]{kind})){
            while(c.moveToNext())out.put(new JSONObject(c.getString(1)).put("id",c.getLong(0)));
        }return out;
    }
    private JSONObject get(String kind,long id)throws Exception{
        try(Cursor c=db.rawQuery("SELECT data FROM records WHERE kind=? AND id=?",new String[]{kind,String.valueOf(id)})){if(c.moveToFirst())return new JSONObject(c.getString(0)).put("id",id);}
        throw new Failure(404,"Registro não encontrado");
    }
    private long firstSpace()throws Exception{JSONArray a=list("spaces");check(a.length()>0,409,"Crie um mapa primeiro");return a.getJSONObject(a.length()-1).getLong("id");}
    private static boolean oneOf(String x,String... values){return Arrays.asList(values).contains(x);}
    private static long id(Object v)throws Failure{check(v instanceof Number,400,"Identificador inválido");double n=((Number)v).doubleValue();check(Double.isFinite(n)&&n>=1&&n<=9007199254740991d&&n==Math.floor(n),400,"Identificador inválido");return (long)n;}
    private void ref(JSONObject row,String field,String kind,boolean optional)throws Exception{Object v=row.opt(field);if(optional&&(v==null||v==JSONObject.NULL))return;get(kind,id(v));}
    private JSONObject fields(String kind,JSONObject body,JSONObject base)throws Exception{
        JSONObject spec=schema.getJSONObject(kind);JSONObject row=base==null?copy(spec):copy(base);
        Iterator<String> it=spec.keys();while(it.hasNext()){
            String k=it.next();if(!body.has(k))continue;Object v=body.get(k),d=spec.get(k);
            if(v==JSONObject.NULL){check(d==JSONObject.NULL,400,"Campo inválido: "+k);}
            else if(d instanceof String)check(v instanceof String,400,"Texto inválido: "+k);
            else if(d instanceof Boolean)check(v instanceof Boolean,400,"Opção inválida: "+k);
            else if(d instanceof Number)check(v instanceof Number&&Double.isFinite(((Number)v).doubleValue()),400,"Número inválido: "+k);
            else if(d instanceof JSONArray)check(v instanceof JSONArray,400,"Lista inválida: "+k);
            else if(d instanceof JSONObject)check(v instanceof JSONObject,400,"Objeto inválido: "+k);
            row.put(k,v);
        }
        return row;
    }
    private void validate(String kind,JSONObject r)throws Exception{
        if(kind.equals("cards")){
            if(r.optLong("spaceId",0)<=0)r.put("spaceId",firstSpace());
            ref(r,"spaceId","spaces",false);check(oneOf(r.optString("type"),"nota","contato","tarefa","evento","documento","ideia"),400,"Tipo de cartão inválido");
        }else if(kind.equals("links")){ref(r,"fromId","cards",false);ref(r,"toId","cards",false);check(r.getLong("fromId")!=r.getLong("toId"),400,"Conexão inválida");}
        else if(kind.equals("rows"))ref(r,"panelId","panels",false);
        else if(kind.equals("calls"))ref(r,"cardId","cards",true);
        else if(kind.equals("geoPlaces"))ref(r,"cardId","cards",true);
        else if(kind.equals("vehicleRecords")){ref(r,"vehicleId","vehicleRecords",true);ref(r,"cardId","cards",true);ref(r,"geoId","geoPlaces",true);ref(r,"transactionId","transactions",true);}
        else if(kind.equals("financeMovements"))ref(r,"accountId","financeAccounts",false);
        if(kind.equals("transactions"))check(oneOf(r.optString("kind"),"entrada","saida")&&oneOf(r.optString("status"),"pago","pendente")&&r.optDouble("amountCents",-1)>=0&&r.optDouble("amountCents")==Math.floor(r.optDouble("amountCents")),400,"Transação inválida");
        if(kind.equals("work"))check(r.optDouble("hours",-1)>=0&&r.optDouble("rateCents",-1)>=0,400,"Horas ou valor inválido");
        if(kind.equals("spaces")||kind.equals("panels"))check(!r.optString("name").trim().isEmpty(),400,"Informe um nome");
        check(r.toString().length()<=2*1024*1024,413,"Registro muito grande");
    }
    private long insert(String kind,JSONObject row,Long explicit)throws Exception{
        JSONObject data=copy(row);data.remove("id");ContentValues v=new ContentValues();v.put("kind",kind);v.put("data",data.toString());if(explicit!=null)v.put("id",explicit);
        return db.insertOrThrow("records",null,v);
    }
    private JSONObject add(String kind,JSONObject body)throws Exception{
        JSONObject row=fields(kind,body,null).put("createdAt",now()).put("updatedAt",now());
        validate(kind,row);long id=insert(kind,row,null);return row.put("id",id);
    }
    private JSONObject patch(String kind,long id,JSONObject body)throws Exception{
        JSONObject row=fields(kind,body,get(kind,id)).put("updatedAt",now());validate(kind,row);
        JSONObject data=copy(row);data.remove("id");ContentValues v=new ContentValues();v.put("data",data.toString());
        db.update("records",v,"kind=? AND id=?",new String[]{kind,String.valueOf(id)});return row;
    }
    private void remove(String kind,long id)throws Exception{
        get(kind,id);
        if(kind.equals("spaces")){
            check(list("spaces").length()>1,400,"Mantenha pelo menos um mapa");
            JSONArray a=list("cards");for(int i=0;i<a.length();i++){JSONObject r=a.getJSONObject(i);if(r.optLong("spaceId")==id)remove("cards",r.getLong("id"));}
        }
        if(kind.equals("panels"))cascade("rows","panelId",id);
        if(kind.equals("cards")){
            JSONArray a=list("links");for(int i=0;i<a.length();i++){JSONObject r=a.getJSONObject(i);if(r.optLong("fromId")==id||r.optLong("toId")==id)remove("links",r.getLong("id"));}
            for(String k:new String[]{"calls","geoPlaces","vehicleRecords"}){JSONArray children=list(k);for(int i=0;i<children.length();i++){JSONObject r=children.getJSONObject(i);if(r.optLong("cardId")==id)patch(k,r.getLong("id"),obj("cardId",JSONObject.NULL));}}
        }
        if(kind.equals("financeAccounts")){JSONArray a=list("financeMovements");for(int i=0;i<a.length();i++)check(a.getJSONObject(i).optLong("accountId")!=id,409,"Conta vinculada a extratos");}
        if(kind.equals("vehicleRecords")){JSONArray a=list(kind);for(int i=0;i<a.length();i++)check(a.getJSONObject(i).optLong("vehicleId")!=id,409,"Veículo possui registros vinculados");}
        if(kind.equals("geoPlaces")||kind.equals("transactions")){JSONArray a=list("vehicleRecords");String field=kind.equals("geoPlaces")?"geoId":"transactionId";for(int i=0;i<a.length();i++)check(a.getJSONObject(i).optLong(field)!=id,409,"Registro vinculado a veículo");}
        db.delete("records","kind=? AND id=?",new String[]{kind,String.valueOf(id)});
    }
    private void cascade(String kind,String field,long id)throws Exception{JSONArray a=list(kind);for(int i=0;i<a.length();i++){JSONObject r=a.getJSONObject(i);if(r.optLong(field)==id)remove(kind,r.getLong("id"));}}
    private JSONObject settings()throws Exception{JSONObject s=copy(defaults);String saved=meta("settings");if(saved!=null){JSONObject data=new JSONObject(saved);for(Iterator<String> it=defaults.keys();it.hasNext();){String k=it.next();if(data.has(k))s.put(k,data.get(k));}}return s.put("webSearch",false).put("autoEvolve",false);}
    private JSONArray counted(String kind,String child,String field,String count)throws Exception{
        JSONArray a=list(kind),children=list(child),result=new JSONArray();
        for(int i=a.length()-1;i>=0;i--){JSONObject row=a.getJSONObject(i);int n=0;for(int j=0;j<children.length();j++)if(children.getJSONObject(j).optLong(field)==row.getLong("id"))n++;result.put(row.put(count,n));}return result;
    }
    private JSONObject overview()throws Exception{
        JSONArray cards=list("cards"),tx=list("transactions"),work=list("work"),tasks=new JSONArray(),recent=new JSONArray(),pending=new JSONArray();
        long income=0,expense=0,owed=0;double hours=0;int overdue=0,today=0;Instant now=Instant.now(),end=LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant();
        for(int i=0;i<cards.length();i++){JSONObject c=cards.getJSONObject(i);if(recent.length()<6)recent.put(c);if(c.optString("type").equals("tarefa")&&c.optString("status").equals("aberta")){if(tasks.length()<8)tasks.put(c);try{Instant due=Instant.parse(c.optString("dueAt"));if(due.isBefore(now))overdue++;if(due.isBefore(end))today++;}catch(Exception ignored){}}}
        for(int i=0;i<tx.length();i++){JSONObject t=tx.getJSONObject(i);if(t.optString("status").equals("pendente")&&pending.length()<5)pending.put(t);if(t.optString("status").equals("pago")){if(t.optString("kind").equals("entrada"))income+=t.optLong("amountCents");else expense+=t.optLong("amountCents");}}
        for(int i=0;i<work.length();i++){JSONObject w=work.getJSONObject(i);hours+=w.optDouble("hours",0);if(!w.optBoolean("paid"))owed+=Math.round(w.optDouble("hours",0)*w.optDouble("rateCents",0));}
        return obj("tasks",tasks,"recent",recent,"pendingTx",pending,"spaces",counted("spaces","cards","spaceId","cardCount"),"balanceCents",income-expense,"incomeCents",income,"expenseCents",expense,"workHours",hours,"workOwedCents",owed,"overdue",overdue,"today",today);
    }
    private JSONObject detailCard(JSONObject row)throws Exception{
        JSONArray links=new JSONArray(),a=list("links");long id=row.getLong("id");
        for(int i=0;i<a.length();i++){JSONObject l=a.getJSONObject(i);if(l.optLong("fromId")==id||l.optLong("toId")==id){long other=l.optLong("fromId")==id?l.optLong("toId"):l.optLong("fromId");try{l.put("other",get("cards",other));}catch(Failure ignored){}links.put(l);}}
        return row.put("attachments",new JSONArray()).put("links",links);
    }
    synchronized String request(String method,String raw,String body){
        try{
            check(raw!=null&&raw.startsWith("/api/")&&raw.length()<=3000&&!raw.contains("#")&&body!=null&&body.length()<=2*1024*1024,400,"Pedido inválido");
            Uri u=Uri.parse(raw);check(u.getScheme()==null&&u.getAuthority()==null,400,"Destino inválido");
            JSONObject b=body.isEmpty()?new JSONObject():new JSONObject(body);
            boolean mutate=!method.equals("GET");if(mutate)db.beginTransaction();
            Object data;try{data=route(method,u,b);if(mutate){if(!u.getPath().equals("/api/logs"))setMeta("dirty","true");db.setTransactionSuccessful();}}finally{if(mutate)db.endTransaction();}
            return obj("status",200,"data",data).toString();
        }catch(Failure e){try{return obj("status",e.status,"data",obj("error",e.getMessage())).toString();}catch(Exception ignored){}}
        catch(Exception e){try{return obj("status",400,"data",obj("error","Pedido inválido ou motor local indisponível")).toString();}catch(Exception ignored){}}
        return "{\"status\":500,\"data\":{\"error\":\"Motor local indisponível\"}}";
    }
    // Only scan authorized local card fields; never return the whole database to the UI.
    private JSONObject searchMemory(Uri u)throws Exception{
        check(u.getQueryParameterNames().equals(new HashSet<>(Arrays.asList("q","kind")))&&u.getQueryParameters("q").size()==1&&u.getQueryParameters("kind").size()==1,400,"Consulta inválida");
        String q=u.getQueryParameter("q"),kind=u.getQueryParameter("kind");
        check(q!=null&&q.length()<=MemorySearch.MAX_QUERY&&MemorySearch.validKind(kind),400,"Consulta inválida");
        List<String> terms=MemorySearch.terms(q);
        check(!terms.isEmpty()&&terms.size()<=MemorySearch.MAX_TERMS,400,"Informe até 10 palavras de busca.");
        long count=0;try(Cursor c=db.rawQuery("SELECT COUNT(*) FROM records WHERE kind=?",new String[]{"cards"})){if(c.moveToFirst())count=c.getLong(0);}
        int scanned=0,chars=0,total=0;List<MemorySearch.Hit> hits=new ArrayList<>();
        try(Cursor c=db.rawQuery("SELECT id,data FROM records WHERE kind=? AND length(data)<=? ORDER BY id DESC LIMIT ?",new String[]{"cards",String.valueOf(MemorySearch.MAX_ROW),String.valueOf(MemorySearch.MAX_SCAN)})){
            while(c.moveToNext()){
                String raw=c.getString(1);if(raw.length()>MemorySearch.MAX_CHARS-chars)break;
                chars+=raw.length();scanned++;
                JSONObject card=new JSONObject(raw),data=card.optJSONObject("data");
                String type=MemorySearch.kind(card.optString("type"),data!=null&&"pb-conversation-v1".equals(data.optString("conversationArchive")),data!=null&&"pb-spirituality-v1".equals(data.optString("spirituality")));
                if(type.isEmpty()||!("all".equals(kind)||kind.equals(type)))continue;
                String title=card.optString("title"),body=card.optString("body"),reference="spirituality".equals(type)&&data!=null?data.optString("spiritualReference"):"";
                long id=c.getLong(0),space=card.optLong("spaceId");
                if(id<=0||space<=0||id>9007199254740991L||space>9007199254740991L)continue;
                int score=MemorySearch.score(title,body,reference,terms);if(score<0)continue;
                total++;
                MemorySearch.retain(hits,new MemorySearch.Hit(id,space,MemorySearch.cut(MemorySearch.clean(title),160),type,MemorySearch.excerpt(body,reference,terms),score));
            }
        }
        JSONArray result=new JSONArray();
        for(MemorySearch.Hit h:hits)result.put(obj("cardId",h.id,"spaceId",h.spaceId,"title",h.title,"kind",h.kind,"excerpt",h.excerpt));
        return obj("total",total,"partial",count>scanned,"items",result,"scanned",scanned);
    }
    private Object route(String method,Uri u,JSONObject b)throws Exception{
        List<String> p=u.getPathSegments();check(p.size()>=2&&p.get(0).equals("api")&&p.size()<=4,404,"Rota indisponível");
        String kind=p.get(1);boolean get=method.equals("GET");String action=p.size()>2?p.get(2):"";
        if(kind.equals("nucleo-memory")){check(p.size()==2&&get&&b.length()==0,405,"Memória somente leitura");return searchMemory(u);}
        if(p.size()==2&&get){
            if(kind.equals("ping"))return obj("ok",true,"mode","local","version",VERSION,"instance",meta("instance"));
            if(kind.equals("status"))return obj("ok",true,"version",VERSION,"dbMs",0,"cards",list("cards").length(),"spaces",list("spaces").length(),"memories",list("memories").length(),"errors",0);
            if(kind.equals("overview"))return overview();
            if(kind.equals("settings"))return settings();
            if(kind.equals("usage"))return new JSONArray();
        }
        if(kind.equals("settings")&&p.size()==2&&method.equals("PATCH")){
            JSONObject s=settings();for(Iterator<String> it=defaults.keys();it.hasNext();){String k=it.next();if(!b.has(k))continue;Object a=b.get(k),d=defaults.get(k);check(d instanceof JSONArray?a instanceof JSONArray:d instanceof Number?a instanceof Number:d.getClass().isInstance(a),400,"Configuração inválida");s.put(k,a);}
            s.put("webSearch",false).put("autoEvolve",false);setMeta("settings",s.toString());return s;
        }
        if(kind.equals("nucleo-local")&&p.size()==3&&method.equals("POST")){
            if(action.equals("record")){
                String k=b.optString("kind"),permission=b.optString("permission");check(oneOf(k,"cards","transactions","work")&&oneOf(permission,"organizar","administrar"),403,"Autorize a organização antes de gravar");
                JSONObject row=add(k,b.getJSONObject("data"));String token=UUID.randomUUID().toString();
                db.execSQL("INSERT INTO undo VALUES (?,?,?,?)",new Object[]{token,k,row.getLong("id"),row.toString()});return obj("record",row,"undoToken",token);
            }
            if(action.equals("undo")){
                String token=b.optString("token");try(Cursor c=db.rawQuery("SELECT kind,record_id,snapshot FROM undo WHERE token=?",new String[]{token})){
                    check(c.moveToFirst(),404,"Reversão indisponível");String k=c.getString(0);long id=c.getLong(1);JSONObject row=get(k,id);
                    check(row.toString().equals(c.getString(2)),409,"Registro mudou; revise manualmente");
                    if(k.equals("cards")){JSONArray l=list("links");for(int i=0;i<l.length();i++)check(l.getJSONObject(i).optLong("fromId")!=id&&l.getJSONObject(i).optLong("toId")!=id,409,"Cartão possui conexões");for(String linked:new String[]{"calls","geoPlaces","vehicleRecords"}){JSONArray a=list(linked);for(int i=0;i<a.length();i++)check(a.getJSONObject(i).optLong("cardId")!=id,409,"Cartão possui registros vinculados");}}
                    db.delete("records","kind=? AND id=?",new String[]{k,String.valueOf(id)});db.delete("undo","token=?",new String[]{token});return obj("ok",true);
                }
            }
        }
        check(schema.has(kind),501,"Este recurso ainda precisa ser adaptado para Android");
        if(p.size()==4&&kind.equals("panels")&&p.get(3).equals("rows")){
            long panel=Long.parseLong(action);get("panels",panel);
            if(get){JSONArray out=new JSONArray(),a=list("rows");for(int i=0;i<a.length();i++)if(a.getJSONObject(i).optLong("panelId")==panel)out.put(a.getJSONObject(i));return out;}
            if(method.equals("POST"))return add("rows",b.put("panelId",panel));
        }
        check(p.size()<=3,501,"Operação ainda não disponível no Android");
        long id=0;if(p.size()==3){check(action.matches("[1-9][0-9]{0,15}"),404,"Rota inválida");id=Long.parseLong(action);}
        if(get){
            if(id>0){JSONObject r=get(kind,id);return kind.equals("cards")?detailCard(r):r;}
            if(kind.equals("spaces"))return counted(kind,"cards","spaceId","cardCount");
            if(kind.equals("panels"))return counted(kind,"rows","panelId","rowCount");
            JSONArray a=list(kind),out=new JSONArray();Set<String> query=u.getQueryParameterNames();
            for(int i=0;i<a.length();i++){
                JSONObject r=a.getJSONObject(i);String search=u.getQueryParameter("q"),space=u.getQueryParameter("space"),types=u.getQueryParameter("type");
                if(search!=null&&!r.toString().toLowerCase(Locale.ROOT).contains(search.toLowerCase(Locale.ROOT)))continue;
                if(kind.equals("cards")&&space!=null&&!space.equals(String.valueOf(r.optLong("spaceId"))))continue;
                if(kind.equals("cards")&&types!=null&&!Arrays.asList(types.split(",")).contains(r.optString("type")))continue;
                if(kind.equals("links")&&space!=null){JSONObject c=get("cards",r.getLong("fromId"));if(!space.equals(String.valueOf(c.optLong("spaceId"))))continue;}
                if(kind.equals("messages")&&out.length()>=80)break;
                if(kind.equals("apps")){int n=r.optJSONArray("versions")==null?0:r.optJSONArray("versions").length();r.remove("html");r.remove("state");r.put("versions",n);}
                out.put(r);
            }
            if(kind.equals("messages")){JSONArray ordered=new JSONArray();for(int i=out.length()-1;i>=0;i--)ordered.put(out.get(i));return ordered;}
            return out;
        }
        check(!READ_ONLY.contains(kind),501,"Este tipo de registro migrado é somente leitura nesta versão");
        if(method.equals("POST")&&id==0){
            if(kind.equals("messages")&&b.optJSONArray("items")!=null){JSONArray a=b.getJSONArray("items");check(a.length()<=20,400,"Lote inválido");for(int i=0;i<a.length();i++)add(kind,a.getJSONObject(i));return obj("ok",true,"saved",a.length());}
            return add(kind,b);
        }
        if(method.equals("PATCH")&&id>0)return patch(kind,id,b);
        if(method.equals("DELETE")&&id>0){remove(kind,id);return obj("ok",true);}
        throw new Failure(405,"Operação ainda não disponível neste aparelho");
    }
    private static String exportName(String k){return k.equals("work")?"workLogs":k.equals("rows")?"panelRows":k;}
    synchronized JSONArray archiveList()throws Exception{
        JSONArray files=new JSONArray();
        try(Cursor c=db.rawQuery("SELECT digest,name,mime,bytes,created FROM archive_files ORDER BY created DESC,digest",null)){
            while(c.moveToNext())files.put(obj("digest",c.getString(0),"name",c.getString(1),"mime",c.getString(2),"bytes",c.getInt(3),"created",c.getString(4)));
        }
        return files;
    }
    synchronized JSONObject archivePut(String name,String mime,byte[] bytes)throws Exception{
        check(bytes!=null&&bytes.length>0&&bytes.length<=ArchiveBlob.MAX_FILE,413,"Arquivo fora do limite");
        String digest=ArchiveBlob.digest(bytes);
        db.beginTransaction();
        try{
            try(Cursor c=db.rawQuery("SELECT bytes FROM archive_files WHERE digest=?",new String[]{digest})){
                if(c.moveToFirst()){
                    byte[] previous=archiveGet(digest);
                    try{check(c.getInt(0)==bytes.length&&Arrays.equals(previous,bytes),409,"Cópia já existente está inconsistente");}
                    finally{Arrays.fill(previous,(byte)0);}
                    db.setTransactionSuccessful();return obj("digest",digest,"duplicate",true);
                }
            }
            try(Cursor c=db.rawQuery("SELECT COUNT(*),COALESCE(SUM(bytes),0) FROM archive_files",null)){
                check(c.moveToFirst()&&c.getInt(0)<ArchiveBlob.MAX_ITEMS&&c.getLong(1)+bytes.length<=ArchiveBlob.MAX_TOTAL,413,"Limite do acervo atingido");
            }
            ContentValues meta=new ContentValues();meta.put("digest",digest);meta.put("name",ArchiveBlob.name(name));meta.put("mime",ArchiveBlob.mime(mime));meta.put("bytes",bytes.length);meta.put("created",now());db.insertOrThrow("archive_files",null,meta);
            for(int offset=0,part=0;offset<bytes.length;offset+=ArchiveBlob.BLOCK,part++){
                ContentValues v=new ContentValues();v.put("digest",digest);v.put("part",part);v.put("bytes",Arrays.copyOfRange(bytes,offset,Math.min(bytes.length,offset+ArchiveBlob.BLOCK)));db.insertOrThrow("archive_blocks",null,v);
            }
            setMeta("dirty","true");db.setTransactionSuccessful();return obj("digest",digest,"duplicate",false);
        }finally{db.endTransaction();}
    }
    synchronized byte[] archiveGet(String digest)throws Exception{
        check(ArchiveBlob.validDigest(digest),400,"Identificador inválido");
        int size;try(Cursor c=db.rawQuery("SELECT bytes FROM archive_files WHERE digest=?",new String[]{digest})){check(c.moveToFirst(),404,"Arquivo não encontrado");size=c.getInt(0);}
        check(size>0&&size<=ArchiveBlob.MAX_FILE,409,"Tamanho inconsistente");
        byte[] data=new byte[size];int offset=0,part=0;
        try(Cursor c=db.rawQuery("SELECT part,bytes FROM archive_blocks WHERE digest=? ORDER BY part",new String[]{digest})){
            while(c.moveToNext()){
                byte[] block=c.getBlob(1);
                check(c.getInt(0)==part++&&block!=null&&block.length==Math.min(ArchiveBlob.BLOCK,size-offset)&&block.length>0,409,"Bloco inconsistente");
                System.arraycopy(block,0,data,offset,block.length);offset+=block.length;
            }
        }
        check(offset==size&&digest.equals(ArchiveBlob.digest(data)),409,"Integridade do arquivo inconsistente");
        return data;
    }
    synchronized JSONObject storageSummary()throws Exception{
        JSONObject counts=new JSONObject();
        String[][] names={{"cards","Cartões"},{"spaces","Mapas"},{"messages","Mensagens"},{"work","Trabalhos"},{"rows","Linhas de painéis"},{"links","Vínculos"},{"transactions","Transações"},{"songs","Músicas"},{"calls","Chamadas"},{"memories","Memórias"},{"panels","Painéis"},{"chords","Acordes"},{"lessons","Lições"},{"improvements","Melhorias"},{"financeMovements","Movimentos financeiros"},{"financeAccounts","Contas financeiras"},{"rateObservations","Taxas observadas"},{"vehicleRecords","Veículos"},{"geoPlaces","Locais"},{"geoNetworks","Redes geográficas"},{"conversationArchives","Conversas arquivadas"},{"apps","Aplicativos"},{"logs","Registros de atividade"}};
        for(Iterator<String> it=schema.keys();it.hasNext();){String k=it.next(),label=k;for(String[] pair:names)if(pair[0].equals(k))label=pair[1];
            try(Cursor c=db.rawQuery("SELECT COUNT(*) FROM records WHERE kind=?",new String[]{k})){if(c.moveToFirst())counts.put(label,c.getInt(0));}}
        try(Cursor c=db.rawQuery("SELECT COUNT(*) FROM archive_files",null)){if(c.moveToFirst())counts.put("Arquivos do acervo",c.getInt(0));}
        return counts;
    }
    synchronized JSONObject exportData()throws Exception{
        JSONObject b=obj("formato","plan-b-backup-v2","versao",VERSION,"exportadoEm",now(),"attachments",new JSONArray());
        for(Iterator<String> i=schema.keys();i.hasNext();){String k=i.next();b.put(exportName(k),list(k));}
        JSONObject s=settings();JSONArray a=new JSONArray();for(Iterator<String> i=s.keys();i.hasNext();){String k=i.next();a.put(obj("key",k,"value",s.get(k)));}return b.put("settings",a);
    }
    synchronized JSONObject exportProtectedData()throws Exception{
        db.beginTransactionNonExclusive();
        try{
        JSONObject snapshot=exportData();JSONArray files=archiveList();
        for(int i=0;i<files.length();i++){
            JSONObject file=files.getJSONObject(i);
            byte[] data=archiveGet(file.getString("digest"));
            try{file.put("content",android.util.Base64.encodeToString(data,android.util.Base64.NO_WRAP));}
            finally{Arrays.fill(data,(byte)0);}
        }
        snapshot.put("formato","plan-b-protected-v3").put("androidArchive",files);
        db.setTransactionSuccessful();return snapshot;
        }finally{db.endTransaction();}
    }
    private JSONObject protectedRecords(JSONObject backup)throws Exception{
        String format=backup.optString("formato");
        if("plan-b-backup-v2".equals(format)){check(!backup.has("androidArchive"),400,"Formato de acervo inválido");return backup;}
        check("plan-b-protected-v3".equals(format),400,"Formato de backup protegido desconhecido");
        JSONObject records=new JSONObject();
        for(Iterator<String> it=backup.keys();it.hasNext();){String key=it.next();if(!"androidArchive".equals(key))records.put(key,backup.get(key));}
        records.put("formato","plan-b-backup-v2");return records;
    }
    private byte[] checkedArchiveEntry(JSONObject item)throws Exception{
        for(String key:new String[]{"digest","name","mime","content","created"})check(item.opt(key) instanceof String,400,"Campo do acervo inválido");
        check(item.opt("bytes") instanceof Number&&item.optDouble("bytes")==item.optInt("bytes"),400,"Tamanho de arquivo inválido");
        String digest=item.getString("digest"),name=item.getString("name"),mime=item.getString("mime"),encoded=item.getString("content");
        int size=item.getInt("bytes");String created=item.getString("created");
        check(created.length()<=64,400,"Data do arquivo inválida");
        check(ArchiveBlob.validDigest(digest)&&name.equals(ArchiveBlob.name(name))&&mime.equals(ArchiveBlob.mime(mime)),400,"Metadados do acervo inválidos");
        check(size>0&&size<=ArchiveBlob.MAX_FILE&&encoded.length()==4*((size+2)/3),413,"Tamanho de arquivo inválido");
        Instant.parse(created);
        byte[] data=android.util.Base64.decode(encoded,android.util.Base64.NO_WRAP);
        if(data.length!=size||!digest.equals(ArchiveBlob.digest(data))){Arrays.fill(data,(byte)0);throw new Failure(400,"Integridade de arquivo inválida");}
        return data;
    }
    synchronized int validateProtected(JSONObject backup,boolean restoring)throws Exception{
        JSONObject records=protectedRecords(backup);
        int count=restoring?preview(records):validateBackup(records);
        if("plan-b-protected-v3".equals(backup.optString("formato"))){
            JSONArray archive=backup.getJSONArray("androidArchive");check(archive.length()<=ArchiveBlob.MAX_ITEMS,413,"Acervo excede limite");
            long total=0;Set<String> seen=new HashSet<>();
            for(int i=0;i<archive.length();i++){
                JSONObject item=archive.getJSONObject(i);check(seen.add(item.getString("digest")),400,"Arquivo duplicado no backup");byte[] data=checkedArchiveEntry(item);
                try{total+=data.length;check(total<=ArchiveBlob.MAX_TOTAL,413,"Acervo excede limite");}finally{Arrays.fill(data,(byte)0);}
            }
        }
        return count;
    }
    // Selective import of new files only. No records or existing files are replaced.
    synchronized JSONArray previewArchiveMerge(JSONObject backup)throws Exception{
        check("plan-b-protected-v3".equals(backup.optString("formato")),400,"Este backup não contém o formato de acervo");
        validateProtected(backup,false);
        JSONArray incoming=backup.getJSONArray("androidArchive"),result=new JSONArray();
        Set<String> existing=new HashSet<>();
        JSONArray local=archiveList();
        for(int i=0;i<local.length();i++)existing.add(local.getJSONObject(i).getString("digest"));
        for(int i=0;i<incoming.length();i++){
            JSONObject item=incoming.getJSONObject(i);String digest=item.getString("digest");
            if(existing.contains(digest)){
                byte[] verified=archiveGet(digest);try{check(verified.length==item.getInt("bytes"),409,"Arquivo existente inconsistente");}finally{Arrays.fill(verified,(byte)0);}
            }
            result.put(obj("digest",digest,"name",item.getString("name"),"mime",item.getString("mime"),"bytes",item.getInt("bytes"),"duplicate",existing.contains(digest)));
        }
        return result;
    }
    synchronized JSONObject mergeArchive(JSONObject backup,Set<String> selected)throws Exception{
        check(selected!=null&&!selected.isEmpty()&&selected.size()<=ArchiveBlob.MAX_ITEMS,400,"Selecione arquivos");
        db.beginTransaction();
        try{
            JSONArray plan=previewArchiveMerge(backup);JSONArray incoming=backup.getJSONArray("androidArchive");
            Set<String> found=new HashSet<>();long additional=0;int newCount=0;
            for(int i=0;i<plan.length();i++){
                JSONObject entry=plan.getJSONObject(i);String digest=entry.getString("digest");
                if(!selected.contains(digest))continue;
                found.add(digest);if(!entry.getBoolean("duplicate")){additional+=entry.getInt("bytes");newCount++;}
            }
            check(found.equals(selected),400,"Seleção contém arquivo ausente");
            try(Cursor c=db.rawQuery("SELECT COUNT(*),COALESCE(SUM(bytes),0) FROM archive_files",null)){
                check(c.moveToFirst()&&c.getInt(0)+newCount<=ArchiveBlob.MAX_ITEMS&&c.getLong(1)+additional<=ArchiveBlob.MAX_TOTAL,413,"Seleção excede o espaço do acervo");
            }
            int added=0,skipped=0;
            for(int i=0;i<incoming.length();i++){
                JSONObject item=incoming.getJSONObject(i);String digest=item.getString("digest");
                if(!selected.contains(digest))continue;
                byte[] data=checkedArchiveEntry(item);
                try{
                    JSONObject imported=archivePut(item.getString("name"),item.getString("mime"),data);
                    if(imported.optBoolean("duplicate"))skipped++;
                    else{added++;ContentValues v=new ContentValues();v.put("created",item.getString("created"));db.update("archive_files",v,"digest=?",new String[]{digest});}
                }finally{Arrays.fill(data,(byte)0);}
            }
            db.setTransactionSuccessful();return obj("added",added,"skipped",skipped);
        }finally{db.endTransaction();}
    }
    synchronized int importProtected(JSONObject backup)throws Exception{
        db.beginTransaction();
        try{
            int count=validateProtected(backup,true);
            check(archiveList().length()==0,409,"O acervo existente não será sobrescrito");
            restoreRecords(protectedRecords(backup));
            if("plan-b-protected-v3".equals(backup.optString("formato"))){
                JSONArray archive=backup.getJSONArray("androidArchive");
                for(int i=0;i<archive.length();i++){
                    JSONObject item=archive.getJSONObject(i);byte[] data=checkedArchiveEntry(item);
                    try{
                        archivePut(item.getString("name"),item.getString("mime"),data);
                        ContentValues v=new ContentValues();v.put("created",item.getString("created"));db.update("archive_files",v,"digest=?",new String[]{item.getString("digest")});
                    }finally{Arrays.fill(data,(byte)0);}
                }
            }
            db.setTransactionSuccessful();return count;
        }finally{db.endTransaction();}
    }
    synchronized int preview(JSONObject b)throws Exception{
        check("false".equals(meta("dirty")),409,"Banco Android já possui alterações. Não será sobrescrito.");
        return validateBackup(b);
    }
    synchronized int validateBackup(JSONObject b)throws Exception{
        check("plan-b-backup-v2".equals(b.optString("formato"))&&!b.has("androidArchive"),400,"Use um backup de registros Plan-B 2");
        check(b.optJSONArray("spaces")!=null&&b.getJSONArray("spaces").length()>0,400,"Backup sem mapas");
        int total=0;Set<Long> ids=new HashSet<>();
        for(Iterator<String> it=schema.keys();it.hasNext();){String k=it.next();JSONArray a=b.optJSONArray(exportName(k));if(a==null){check(!b.has(exportName(k)),400,"Lista de registros inválida");continue;}
            total+=a.length();check(total<=20000,413,"Backup excede 20.000 registros");
            for(int j=0;j<a.length();j++){JSONObject row=a.getJSONObject(j);long id=id(row.get("id"));check(ids.add(id),400,"IDs duplicados no backup");fields(k,row,null);check(row.toString().length()<=2*1024*1024,413,"Registro grande demais");}
        }
        return total;
    }
    synchronized int importData(JSONObject b)throws Exception{
        db.beginTransaction();
        try{int count=preview(b);restoreRecords(b);db.setTransactionSuccessful();return count;}finally{db.endTransaction();}
    }
    private void restoreRecords(JSONObject b)throws Exception{
            db.delete("records",null,null);
            for(Iterator<String> it=schema.keys();it.hasNext();){String k=it.next();JSONArray a=b.optJSONArray(exportName(k));if(a==null)continue;for(int j=0;j<a.length();j++){
                JSONObject r=a.getJSONObject(j),row=fields(k,r,null);row.put("createdAt",r.optString("createdAt",now())).put("updatedAt",r.optString("updatedAt",now()));insert(k,row,id(r.get("id")));
            }}
            for(Iterator<String> it=schema.keys();it.hasNext();){String k=it.next();JSONArray a=list(k);for(int i=0;i<a.length();i++)validate(k,a.getJSONObject(i));}
            JSONArray settings=b.optJSONArray("settings");if(settings!=null){JSONObject s=copy(defaults);for(int i=0;i<settings.length();i++){JSONObject item=settings.getJSONObject(i);String k=item.optString("key");Object v=item.opt("value"),d=defaults.opt(k);if(d!=null&&v!=null&&(d instanceof Number?v instanceof Number:d.getClass().isInstance(v)))s.put(k,v);}setMeta("settings",s.put("webSearch",false).put("autoEvolve",false).toString());}
            setMeta("dirty","true");
    }
    synchronized JSONObject capturePage(String raw,String title)throws Exception{
        String url=InternalBrowserActivity.captureUrl(raw);
        check(url!=null,400,"Endereço HTTPS inválido");
        String name=title==null?"":title.trim();
        if(name.isEmpty())name=url;
        if(name.length()>160)name=name.substring(0,160);
        db.beginTransaction();
        try{
            JSONArray all=list("cards");
            for(int i=0;i<all.length();i++){JSONObject card=all.getJSONObject(i),data=card.optJSONObject("data"),page=data==null?null:data.optJSONObject("browserCapture");
                if(page!=null&&url.equals(page.optString("url"))){db.setTransactionSuccessful();return obj("id",card.getLong("id"),"duplicate",true);}
            }
            JSONObject card=add("cards",obj("type","nota","title",name,"body",url,"data",obj("browserCapture",obj("url",url,"source","Navegador interno","at",now()))));
            setMeta("dirty","true");db.setTransactionSuccessful();return obj("id",card.getLong("id"),"duplicate",false);
        }finally{db.endTransaction();}
    }
    synchronized int copyNotes(JSONArray notes)throws Exception{
        db.beginTransaction();try{
            Set<String> seen=new HashSet<>();
            JSONArray cards=list("cards");for(int i=0;i<cards.length();i++){JSONObject d=cards.getJSONObject(i).optJSONObject("data"),q=d==null?null:d.optJSONObject("quickCapture");if(q!=null)seen.add(q.optString("id"));}
            int count=0;for(int i=0;i<notes.length();i++){JSONObject n=notes.getJSONObject(i);String key=n.optString("id"),text=n.optString("text");if(!Policy.instance(key)||!Policy.text(text)||!seen.add(key))continue;
                add("cards",obj("type","nota","title",text.substring(0,Math.min(100,text.length())),"body",text,"data",obj("quickCapture",obj("id",key,"category",n.optString("category"),"hasAudio",false))));count++;
            }
            if(count>0)setMeta("dirty","true");db.setTransactionSuccessful();return count;
        }finally{db.endTransaction();}
    }
}
