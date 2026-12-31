package com.planb.personal;

import java.io.*;
import java.security.*;
import java.util.Locale;
import java.util.regex.Pattern;

/** Content identity and bounded streaming; no file path is derived from display names. */
final class ArchiveBlob {
    static final int MAX_FILE=5*1024*1024, MAX_TOTAL=12*1024*1024, BLOCK=256*1024, MAX_ITEMS=200;
    private static final Pattern MIME=Pattern.compile("[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+");
    private ArchiveBlob(){}
    static String name(String input){
        StringBuilder out=new StringBuilder();
        if(input!=null)for(int i=0;i<input.length()&&out.length()<120;){
            int cp=input.codePointAt(i);i+=Character.charCount(cp);
            if(Character.isISOControl(cp)||Character.getType(cp)==Character.FORMAT||cp=='/'||cp=='\\'||cp==':'||cp==0)out.append('_');
            else if(out.length()+Character.charCount(cp)<=120)out.appendCodePoint(cp);
        }
        String value=out.toString().trim();
        return value.isEmpty()||value.equals(".")||value.equals("..")?"arquivo":value;
    }
    static String mime(String input){
        String v=input==null?"":input.trim().toLowerCase(Locale.ROOT);
        return v.length()<=100&&MIME.matcher(v).matches()?v:"application/octet-stream";
    }
    static byte[] read(InputStream source)throws IOException{
        if(source==null)throw new IOException("Arquivo indisponível");
        try(InputStream in=source; ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buffer=new byte[8192];int n;
            while((n=in.read(buffer))!=-1){if(n<=0||out.size()+n>MAX_FILE)throw new IOException("Arquivo excede 5 MiB ou leitura inválida");out.write(buffer,0,n);}
            if(out.size()==0)throw new IOException("Arquivo vazio");
            return out.toByteArray();
        }
    }
    static String digest(byte[] data)throws GeneralSecurityException {
        byte[] digest=MessageDigest.getInstance("SHA-256").digest(data);
        char[] hex="0123456789abcdef".toCharArray(),out=new char[digest.length*2];
        for(int i=0;i<digest.length;i++){int b=digest[i]&255;out[i*2]=hex[b>>>4];out[i*2+1]=hex[b&15];}
        return new String(out);
    }
    static boolean validDigest(String value){return value!=null&&value.matches("[a-f0-9]{64}");}
}
