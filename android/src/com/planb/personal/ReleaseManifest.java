package com.planb.personal;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;

/** Strict signed release envelope; never interprets executable instructions or URLs. */
public final class ReleaseManifest {
    public static final int LIMIT=4096;
    public static final long MAX_APK=512L*1024*1024;
    private static final String PUBLIC_KEY="MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAj+PWUrNg2O02T6tKbd7gc1vb/6bRPkSP0rNvsCFR0qs8IAvyaZODRUMuh08LyB51q57rQNo+IZu1XG7IFmW+OTlp0gyi2+tIEtHnK/02T5Pz7/lq2WzbMp0NMH+4USV1PczXAkNtS7NCMS89l0Z4ZRq7HZR9frj1uk3F7gZ3tM8V9urd9shR9LAnYdbz7jczLrc2XJImaeMD/Ceim4fzzE+vj/smfSouFwd4R0t71cwv0kfiPDw/ucz591Y+m81S6HNogz77wagxfaDyD4+Dh4C61UflV0Ss641pAkqsfB6LQJWFmclWvTV7+mvTM3MzocltQl+0/MM+9cVhDHNnGvuNUpvnZqjQ6loU28/lUo+LDrIqTsmKs5g8emfxuv55Ad4Xtiqv4tZkxKjToRKRQfZx3xWrnX590RqwQf+WcRzM6Jv5d40L/fa8zVMbs6IRGPhUGuVxIMBEzzWhJ0B0xxdTVvKdAiXgY3qT0ZwKqyYvnS+l5oT5KOiUoElqOYnfAgMBAAE=";
    public final int version;
    public final String commit, run, sha256;
    public final long size;
    private ReleaseManifest(int version,String commit,String run,String sha256,long size){
        this.version=version;this.commit=commit;this.run=run;this.sha256=sha256;this.size=size;
    }
    public String filename(){return "Plan-B-Android-Alpha-"+version+".apk";}
    public String ciUrl(){return "https://github.com/alonaloe/Plan-b-Repository/actions/runs/"+run;}
    public static ReleaseManifest verify(byte[] bytes)throws Exception{
        PublicKey key=KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(PUBLIC_KEY)));
        return verify(bytes,key);
    }
    static ReleaseManifest verify(byte[] bytes,PublicKey key)throws Exception{
        if(bytes==null||bytes.length>LIMIT)throw new IOException("manifest size");
        for(byte b:bytes)if(b<32&&b!=10||b>126||b<0)throw new IOException("manifest encoding");
        String[] lines=new String(bytes,StandardCharsets.US_ASCII).split("\n",-1);
        if(lines.length!=9||!lines[8].isEmpty()||!lines[0].equals("plan-b-release-v1")||!lines[1].equals("package=com.planb.personal")
           ||!lines[2].matches("version=[1-9][0-9]{0,8}")||!lines[3].matches("commit=[a-f0-9]{40}")
           ||!lines[4].matches("run=[1-9][0-9]{0,19}")||!lines[5].matches("sha256=[a-f0-9]{64}")
           ||!lines[6].matches("size=[1-9][0-9]{0,9}")||!lines[7].matches("signature=[A-Za-z0-9+/]+={0,2}"))throw new IOException("manifest format");
        StringBuilder payload=new StringBuilder();
        for(int i=0;i<7;i++)payload.append(lines[i]).append('\n');
        Signature s=Signature.getInstance("SHA256withRSA");s.initVerify(key);s.update(payload.toString().getBytes(StandardCharsets.US_ASCII));
        if(!s.verify(Base64.getDecoder().decode(lines[7].substring(10))))throw new GeneralSecurityException("signature");
        long size=Long.parseLong(lines[6].substring(5));
        if(size>MAX_APK)throw new IOException("APK size");
        return new ReleaseManifest(Integer.parseInt(lines[2].substring(8)),lines[3].substring(7),lines[4].substring(4),lines[5].substring(7),size);
    }
    public boolean newerThan(long installed){return version>installed;}
    public boolean matchesApk(InputStream in)throws Exception{
        MessageDigest md=MessageDigest.getInstance("SHA-256");byte[] buffer=new byte[32768];long count=0;int n;
        while((n=in.read(buffer))!=-1){if(n==0)throw new IOException("empty read");count+=n;if(count>size)return false;md.update(buffer,0,n);}
        if(count!=size)return false;
        StringBuilder actual=new StringBuilder();for(byte b:md.digest())actual.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
        return MessageDigest.isEqual(actual.toString().getBytes(StandardCharsets.US_ASCII),sha256.getBytes(StandardCharsets.US_ASCII));
    }
    public static byte[] readBounded(InputStream in)throws IOException{
        ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[1024];int n;
        while((n=in.read(buf))!=-1){if(n==0||out.size()+n>LIMIT)throw new IOException("manifest size");out.write(buf,0,n);}return out.toByteArray();
    }
}
