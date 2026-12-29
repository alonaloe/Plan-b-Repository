package com.planb.personal;

import java.text.Normalizer;
import java.util.*;
import java.util.regex.*;

/** Bounded lexical recall. Never interprets a record as an instruction. */
final class MemorySearch {
    static final int MAX_QUERY=160, MAX_TERMS=10, MAX_RESULTS=5, MAX_SCAN=3000, MAX_CHARS=8_000_000, MAX_ROW=500_000;
    private static final Pattern WORD=Pattern.compile("[\\p{L}\\p{N}]+");
    private static final Set<String> STOP=new HashSet<>(Arrays.asList("a","o","as","os","de","da","do","das","dos","e","em","no","na","nos","nas","um","uma","com","sobre","para"));
    static String normalize(String s){return Normalizer.normalize(s,Normalizer.Form.NFD).replaceAll("\\p{M}+","").toLowerCase(Locale.ROOT);}
    static List<String> terms(String q){
        LinkedHashSet<String> terms=new LinkedHashSet<>();Matcher m=WORD.matcher(normalize(q));
        while(m.find()){String v=m.group();if(!STOP.contains(v)&&v.length()>=2)terms.add(v);}
        return new ArrayList<>(terms);
    }
    static String kind(String type,boolean conversation,boolean spirituality){
        if("nota".equals(type)){if(conversation)return "conversation";if(spirituality)return "spirituality";return "note";}
        if("tarefa".equals(type))return "task";if("ideia".equals(type))return "idea";if("documento".equals(type))return "document";if("evento".equals(type))return "event";return "";
    }
    static boolean validKind(String kind){return Arrays.asList("all","conversation","spirituality","note","task","idea","document","event").contains(kind);}
    static String clean(String text){return text.replaceAll("[\\p{Cc}\\p{Cf}]+"," ").replaceAll("\\s+"," ").trim();}
    static String cut(String s,int limit){
        if(s.length()<=limit)return s;
        int end=limit-1;if(end>0&&Character.isHighSurrogate(s.charAt(end-1)))end--;
        return s.substring(0,end)+"…";
    }
    static int score(String title,String body,String reference,List<String> terms){
        String t=normalize(title),b=normalize(body),r=normalize(reference);int rank=0;
        for(String word:terms){boolean hitTitle=t.contains(word),hitBody=b.contains(word),hitReference=r.contains(word);
            if(!hitTitle&&!hitBody&&!hitReference)return -1;
            rank+=(hitTitle?4:0)+(hitBody?1:0)+(hitReference?2:0);
        }
        return rank;
    }
    static String excerpt(String body,String reference,List<String> terms){
        String text=clean(body),normalized=normalize(text);
        int at=-1;for(String word:terms){int p=normalized.indexOf(word);if(p>=0&&(at<0||p<at))at=p;}
        if(at<0&&!reference.trim().isEmpty()&&terms.stream().anyMatch(w->normalize(reference).contains(w)))return cut("Referência: "+clean(reference),240);
        int start=Math.min(text.length(),Math.max(0,at-70));
        if(start>0&&start<text.length()&&Character.isLowSurrogate(text.charAt(start)))start--;
        return (start>0?"… ":"")+cut(text.substring(start),start>0?238:240);
    }
    static final class Hit {
        final long id,spaceId;final String title,kind,excerpt;final int score;
        Hit(long id,long spaceId,String title,String kind,String excerpt,int score){this.id=id;this.spaceId=spaceId;this.title=title;this.kind=kind;this.excerpt=excerpt;this.score=score;}
    }
    static final Comparator<Hit> ORDER=Comparator.comparingInt((Hit h)->h.score).reversed().thenComparing(Comparator.comparingLong((Hit h)->h.id).reversed());
    static void retain(List<Hit> hits,Hit hit){hits.add(hit);hits.sort(ORDER);if(hits.size()>MAX_RESULTS)hits.remove(hits.size()-1);}
}
