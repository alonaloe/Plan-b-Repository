package com.planb.personal;

import java.io.*;
import java.nio.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;

/** Private staging of model weights ONLY. Header screening is not full GGUF validation. */
final class ModelDepot {
    static final long MAX_FILE=8L*1024*1024*1024, MAX_TOTAL=12L*1024*1024*1024, RESERVE=512L*1024*1024;
    static final int MAX_MODELS=4, HEADER=24;
    interface Stop {boolean cancelled();}
    interface Progress {void copied(long bytes);}
    static final class Result {final String digest;final long size;final boolean duplicate;Result(String d,long s,boolean b){digest=d;size=s;duplicate=b;}}
    private static final Object LOCK=new Object();
    private final File root;
    ModelDepot(File privateRoot)throws IOException{
        root=privateRoot.getCanonicalFile();
        if(!root.isDirectory()&&!root.mkdirs())throw new IOException("Pasta de modelos indisponível");
        if(!root.isDirectory())throw new IOException("Pasta inválida");
    }
    static boolean validDigest(String hash){return hash!=null&&hash.matches("[0-9a-f]{64}");}
    static boolean header(byte[] b){
        if(b.length!=HEADER||b[0]!='G'||b[1]!='G'||b[2]!='U'||b[3]!='F')return false;
        ByteBuffer v=ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN);int version=v.getInt(4);long tensors=v.getLong(8),meta=v.getLong(16);
        return (version==2||version==3)&&tensors>0&&tensors<=1000000&&meta>=0&&meta<=1000000;
    }
    private File model(String digest)throws IOException{
        if(!validDigest(digest))throw new IOException("Identificador inválido");
        File f=new File(root,digest+".gguf");
        if(Files.isSymbolicLink(f.toPath())||!f.getCanonicalFile().getParentFile().equals(root))throw new IOException("Caminho inválido");
        return f;
    }
    List<Result> list()throws IOException{synchronized(LOCK){
        List<Result> found=new ArrayList<>();File[] files=root.listFiles();if(files==null)throw new IOException("Pasta indisponível");
        for(File f:files){String n=f.getName();if(n.matches("[0-9a-f]{64}\\.gguf")&&!Files.isSymbolicLink(f.toPath())&&f.isFile())found.add(new Result(n.substring(0,64),f.length(),false));}
        found.sort(Comparator.comparing(r->r.digest));return found;
    }}
    private static String hex(byte[] bytes){StringBuilder b=new StringBuilder();for(byte v:bytes)b.append(String.format(Locale.ROOT,"%02x",v&255));return b.toString();}
    private static void check(Stop stop)throws IOException{if(stop.cancelled()||Thread.currentThread().isInterrupted())throw new IOException("Importação cancelada");}
    Result stage(InputStream input,long declared,String expected,Stop stop,Progress progress)throws Exception{synchronized(LOCK){
        if(input==null)throw new IOException("Arquivo indisponível");
        try(InputStream in=new BufferedInputStream(input)){
            check(stop);cleanParts();
            if(expected!=null&&!expected.isEmpty()&&!validDigest(expected))throw new IOException("SHA-256 inválido");
            if(declared!=-1&&(declared<32||declared>MAX_FILE))throw new IOException("Tamanho não aceito");
            long total=0;List<Result> prev=list();for(Result r:prev)total+=r.size;
            if(prev.size()>=MAX_MODELS||total>=MAX_TOTAL)throw new IOException("Limite de modelos preparados atingido");
            if(declared>MAX_TOTAL-total||declared>root.getUsableSpace()-RESERVE)throw new IOException("Espaço insuficiente");
            check(stop);
            byte[] head=new byte[HEADER];new DataInputStream(in).readFully(head);
            if(!header(head))throw new IOException("Cabeçalho GGUF little-endian v2/v3 não reconhecido");
            File tmp=File.createTempFile("stage-",".part",root);
            long size=HEADER;MessageDigest digest=MessageDigest.getInstance("SHA-256");digest.update(head);
            try{
                try(FileOutputStream out=new FileOutputStream(tmp)){
                    out.write(head);byte[] chunk=new byte[256*1024];int n;
                    while((n=in.read(chunk))!=-1){check(stop);if(n==0||size+n>MAX_FILE||size+n>MAX_TOTAL-total||n>root.getUsableSpace()-RESERVE)throw new IOException("Limite ou espaço insuficiente");
                        out.write(chunk,0,n);digest.update(chunk,0,n);size+=n;progress.copied(size);}
                    out.getFD().sync();
                }
                check(stop);if(size<32||declared>=0&&size!=declared)throw new IOException("Arquivo truncado ou tamanho divergente");
                String hash=hex(digest.digest());if(expected!=null&&!expected.isEmpty()&&!expected.equals(hash))throw new IOException("SHA-256 não confere");
                File dest=model(hash);if(dest.exists()){if(!dest.isFile()||dest.length()!=size)throw new IOException("Modelo existente inconsistente");
                    // Never assume an existing file with the same name has valid bytes.
                    MessageDigest old=MessageDigest.getInstance("SHA-256");try(InputStream prior=new FileInputStream(dest)){byte[] buf=new byte[256*1024];int n;while((n=prior.read(buf))!=-1){check(stop);old.update(buf,0,n);}}
                    if(!hash.equals(hex(old.digest())))throw new IOException("Modelo existente corrompido");return new Result(hash,size,true);}
                check(stop);Files.move(tmp.toPath(),dest.toPath(),StandardCopyOption.ATOMIC_MOVE);return new Result(hash,size,false);
            }finally{if(tmp.exists())tmp.delete();}
        }
    }}
    void cleanParts()throws IOException{synchronized(LOCK){File[] files=root.listFiles();if(files==null)throw new IOException("Pasta indisponível");for(File f:files)if(f.getName().matches("stage-[0-9]+\\.part")&&!Files.isSymbolicLink(f.toPath())&&f.isFile()&&!f.delete())throw new IOException("Não foi possível limpar preparação interrompida");}}
    boolean remove(String digest)throws IOException{synchronized(LOCK){File f=model(digest);return f.isFile()&&f.delete();}}
}
