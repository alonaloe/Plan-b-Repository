package com.planb.personal;

import java.time.Instant;
import java.util.HashSet;
import org.json.JSONArray;
import org.json.JSONObject;

/** Fail closed on an unexpected stored schema. Never repair by erasing user notes. */
final class StatePolicy {
    private static void require(boolean ok){if(!ok)throw new IllegalStateException("Armazenamento inválido");}
    private static String optional(JSONObject o,String field){Object value=o.opt(field);require(value==null||value instanceof String);return value==null?"":(String)value;}
    static void validate(JSONObject state){
        JSONArray notes=state.optJSONArray("notes");
        require(notes!=null&&notes.length()<=100);
        HashSet<String> ids=new HashSet<>();int pending=0;
        for(int i=0;i<notes.length();i++){
            JSONObject n=notes.optJSONObject(i);require(n!=null);
            String id=optional(n,"id"),target=optional(n,"target"),text=optional(n,"text"),category=optional(n,"category");
            require(Policy.instance(id)&&ids.add(id)&&Policy.text(text)&&category.matches("Ideia|Trabalho|Família|Projeto|Pessoal|Outro"));
            Instant.parse(optional(n,"at"));
            require(n.opt("sent") instanceof Boolean&&n.opt("attempted") instanceof Boolean);
            boolean sent=n.optBoolean("sent"),attempted=n.optBoolean("attempted");
            require((target.isEmpty()||Policy.instance(target))&&(!attempted||Policy.instance(target))&&(!sent||attempted));
            if(!sent)pending++;
        }
        require(pending<=50);
        String thread=optional(state,"thread"),origin=optional(state,"origin"),instance=optional(state,"instance"),token=optional(state,"token");
        require(thread.isEmpty()||thread.equals(Policy.thread(thread)));
        require((origin.isEmpty()&&instance.isEmpty()&&token.isEmpty())||(Policy.origin(origin)&&Policy.instance(instance)&&(token.isEmpty()||Policy.token(token))));
    }
}
