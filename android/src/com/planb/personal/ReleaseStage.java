package com.planb.personal;

import java.io.*;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Bounded streaming copy; no executable loading or installation. */
final class ReleaseStage {
    interface Progress {void update(long bytes);}
    private ReleaseStage(){}
    static void copyVerified(ReleaseManifest manifest,InputStream input,OutputStream output,Progress progress)throws Exception{
        if(manifest==null||input==null||output==null)throw new IOException("missing input");
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        byte[] data=new byte[32768];long count=0,reported=0;int n;
        while((n=input.read(data))!=-1){
            if(Thread.currentThread().isInterrupted())throw new InterruptedIOException("cancelled");
            if(n==0||count>manifest.size-n)throw new IOException("size");
            output.write(data,0,n);digest.update(data,0,n);count+=n;
            if(progress!=null&&(count-reported>=262144||count==manifest.size)){progress.update(count);reported=count;}
        }
        if(Thread.currentThread().isInterrupted())throw new InterruptedIOException("cancelled");
        if(count!=manifest.size)throw new IOException("size");
        StringBuilder actual=new StringBuilder();
        for(byte b:digest.digest())actual.append(String.format(Locale.ROOT,"%02x",b&255));
        if(!MessageDigest.isEqual(actual.toString().getBytes(StandardCharsets.US_ASCII),manifest.sha256.getBytes(StandardCharsets.US_ASCII)))throw new IOException("digest");
        output.flush();
    }
    static File prepare(File directory,ReleaseManifest manifest,InputStream input,Progress progress)throws Exception{
        if(manifest.size>directory.getUsableSpace())throw new IOException("space");
        File staged=File.createTempFile("planb-release-",".apk",directory);
        boolean keep=false;
        try{
            try(FileOutputStream out=new FileOutputStream(staged)){copyVerified(manifest,input,out,progress);}
            keep=true;return staged;
        }finally{if(!keep)staged.delete();}
    }
}
