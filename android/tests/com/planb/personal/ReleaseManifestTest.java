package com.planb.personal;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.util.Base64;

public final class ReleaseManifestTest {
    interface Checked {void run()throws Exception;}
    static void must(boolean b,String m){if(!b)throw new AssertionError(m);}
    static void reject(Checked c)throws Exception{try{c.run();}catch(Exception expected){return;}throw new AssertionError("accepted invalid envelope");}
    static byte[] bytes(String s){return s.getBytes(StandardCharsets.US_ASCII);}
    static byte[] sign(String s,PrivateKey k)throws Exception{Signature v=Signature.getInstance("SHA256withRSA");v.initSign(k);v.update(bytes(s));return bytes(s+"signature="+Base64.getEncoder().encodeToString(v.sign())+"\n");}
    public static void main(String[] args)throws Exception{
        byte[] official=Files.readAllBytes(Paths.get("android/tests/fixtures/alpha156.manifest"));
        ReleaseManifest known=ReleaseManifest.verify(official);
        must(known.version==156&&known.size==672767&&known.newerThan(155)&&!known.newerThan(156)&&!known.newerThan(157),"known historical version");
        must(known.ciUrl().equals("https://github.com/alonaloe/Plan-b-Repository/actions/runs/52456480720"),"fixed repo link");
        must(ReleaseChannel.verifyResponse(200,official.length,new ByteArrayInputStream(official)).version==156,"channel verified manifest");
        must(ReleaseChannel.verifyResponse(200,-1,new ByteArrayInputStream(official)).version==156,"chunked response");
        reject(()->ReleaseChannel.verifyResponse(302,official.length,new ByteArrayInputStream(official)));
        reject(()->ReleaseChannel.verifyResponse(404,official.length,new ByteArrayInputStream(official)));
        reject(()->ReleaseChannel.verifyResponse(200,official.length+1,new ByteArrayInputStream(official)));
        reject(()->ReleaseChannel.verifyResponse(200,4097,new ByteArrayInputStream(official)));
        reject(()->ReleaseChannel.verifyResponse(200,-1,new ByteArrayInputStream(new byte[4097])));
        reject(()->ReleaseChannel.verifyResponse(200,-1,new ByteArrayInputStream(bytes("<html>error</html>"))));
        String original=new String(official,StandardCharsets.US_ASCII);
        reject(()->ReleaseManifest.verify(bytes(original.replace("version=156","version=158"))));
        reject(()->ReleaseManifest.verify(bytes(original.replace("size=672767","size=672768"))));
        reject(()->ReleaseManifest.verify(bytes(original.replace("package=com.planb.personal","package=com.evil"))));
        reject(()->ReleaseManifest.verify(bytes(original+"extra=x\n")));
        reject(()->ReleaseManifest.verify(new byte[4097]));
        reject(()->ReleaseManifest.readBounded(new ByteArrayInputStream(new byte[4097])));
        KeyPairGenerator gen=KeyPairGenerator.getInstance("RSA");gen.initialize(2048);KeyPair kp=gen.generateKeyPair();
        String payload="plan-b-release-v1\npackage=com.planb.personal\nversion=158\ncommit=0123456789abcdef0123456789abcdef01234567\nrun=123\nsha256=ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\nsize=3\n";
        byte[] signed=sign(payload,kp.getPrivate());
        reject(()->ReleaseManifest.verify(signed));
        ReleaseManifest sample=ReleaseManifest.verify(signed,kp.getPublic());
        must(sample.newerThan(157)&&sample.matchesApk(new ByteArrayInputStream(bytes("abc"))),"new and matches bytes");
        must(!sample.matchesApk(new ByteArrayInputStream(bytes("abd"))),"tampered bytes");
        must(!sample.matchesApk(new ByteArrayInputStream(bytes("ab"))),"truncated bytes");
        must(!sample.matchesApk(new ByteArrayInputStream(bytes("abcd"))),"extra bytes");
        reject(()->ReleaseManifest.verify(sign(payload.replace("size=3","size=536870913"),kp.getPrivate()),kp.getPublic()));
        reject(()->ReleaseManifest.verify(sign(payload.replace("run=123","run=https://evil.example"),kp.getPrivate()),kp.getPublic()));
        must(ReleaseChannel.apkUrl(sample).equals("https://raw.githubusercontent.com/alonaloe/Plan-b-Repository/refs/heads/chatgpt/android-release-channel/android/release/Plan-B-Android-Alpha-158.apk"),"fixed versioned APK URL");
        Path staging=Files.createTempDirectory("planb-release-test");
        try{
            reject(()->ReleaseChannel.download(staging.toFile(),sample,158,null));
            reject(()->ReleaseChannel.prepareResponse(staging.toFile(),sample,302,3,new ByteArrayInputStream(bytes("abc")),null));
            reject(()->ReleaseChannel.prepareResponse(staging.toFile(),sample,200,2,new ByteArrayInputStream(bytes("abc")),null));
            reject(()->ReleaseChannel.prepareResponse(staging.toFile(),sample,200,3,new ByteArrayInputStream(bytes("abd")),null));
            File fromChannel=ReleaseChannel.prepareResponse(staging.toFile(),sample,200,-1,new ByteArrayInputStream(bytes("abc")),null);
            must(java.util.Arrays.equals(Files.readAllBytes(fromChannel.toPath()),bytes("abc")),"download from verified stream");Files.delete(fromChannel.toPath());
            long[] progress={0};
            File apk=ReleaseStage.prepare(staging.toFile(),sample,new ByteArrayInputStream(bytes("abc")),n->progress[0]=n);
            must(progress[0]==3&&java.util.Arrays.equals(Files.readAllBytes(apk.toPath()),bytes("abc")),"exact staged copy and progress");
            reject(()->ReleaseStage.prepare(staging.toFile(),sample,new ByteArrayInputStream(bytes("abd")),null));
            reject(()->ReleaseStage.prepare(staging.toFile(),sample,new ByteArrayInputStream(bytes("ab")),null));
            reject(()->ReleaseStage.prepare(staging.toFile(),sample,new ByteArrayInputStream(bytes("abcd")),null));
            try(java.util.stream.Stream<Path> paths=Files.list(staging)){must(paths.count()==1,"failed staging files removed");}
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            try(InputStream in=new FileInputStream(apk)){ReleaseStage.copyVerified(sample,in,out,null);}
            must(java.util.Arrays.equals(out.toByteArray(),bytes("abc")),"export verified copy");
            Thread.currentThread().interrupt();
            try{reject(()->ReleaseStage.prepare(staging.toFile(),sample,new ByteArrayInputStream(bytes("abc")),null));}
            finally{Thread.interrupted();}
            try(java.util.stream.Stream<Path> paths=Files.list(staging)){must(paths.count()==1,"cancelled staging removed");}
            Files.delete(apk.toPath());
        }finally{try(java.util.stream.Stream<Path> paths=Files.list(staging)){for(Path p:(Iterable<Path>)paths::iterator)Files.deleteIfExists(p);}Files.deleteIfExists(staging);}
        System.out.println("PASS: signed release, pinned key, historical rollback rejection, format and size restrictions, APK digest and size match, public channel response guards.");
    }
}
