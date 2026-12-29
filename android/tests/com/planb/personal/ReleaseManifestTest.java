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
        System.out.println("PASS: signed release, pinned key, historical rollback rejection, format and size restrictions, APK digest and size match, public channel response guards.");
    }
}
