package com.planb.personal;
import java.util.*;
public class MemorySearchTest {
    static void must(boolean ok,String msg){if(!ok)throw new AssertionError(msg);}
    public static void main(String[] args){
        List<String> terms=MemorySearch.terms("A energia SOLÁR e solar");
        must(terms.equals(Arrays.asList("energia","solar")),"normalized, unique, stop words");
        must(MemorySearch.score("Energia solar","Texto","",terms)>MemorySearch.score("Texto","energia solar","",terms),"title rank");
        must(MemorySearch.score("Energia","Texto","",terms)<0,"all terms");
        must(MemorySearch.score("Estudo","","Gītā",MemorySearch.terms("gita"))>0,"reference");
        must(MemorySearch.kind("nota",true,false).equals("conversation"),"conversation");
        must(MemorySearch.kind("nota",false,true).equals("spirituality"),"journal");
        must(MemorySearch.kind("contato",false,false).isEmpty(),"contact fields excluded");
        String body=String.join("",Collections.nCopies(100,"contexto anterior "))+"fictício e detalhes";
        String excerpt=MemorySearch.excerpt(body,"",MemorySearch.terms("FICTICIO"));
        must(excerpt.length()<=240&&excerpt.contains("fictício"),"matching excerpt near end");
        must(MemorySearch.excerpt("","Bhagavad Gītā",MemorySearch.terms("gita")).startsWith("Referência:"),"reference-only excerpt");
        List<MemorySearch.Hit> hits=new ArrayList<>();
        for(int i=1;i<=9;i++)MemorySearch.retain(hits,new MemorySearch.Hit(i,1,"T","note","",i==1?10:1));
        must(hits.size()==5&&hits.get(0).id==1&&hits.get(1).id==9,"bounded ordering");
        System.out.println("PASS: Android memory lexical ranking, limits, classification and excerpts");
    }
}
