package com.planb.personal;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
public final class ArchiveBlobTest {
    private static void check(boolean b){if(!b)throw new AssertionError();}
    public static void main(String[] args)throws Exception{
        check(ArchiveBlob.name("../dir\\bad\u202E.pdf").equals(".._dir_bad_.pdf"));
        check(ArchiveBlob.name("..").equals("arquivo"));
        check(ArchiveBlob.mime(" IMAGE/PNG ").equals("image/png"));
        check(ArchiveBlob.mime("text/html; evil=true").equals("application/octet-stream"));
        byte[] a="abc".getBytes(StandardCharsets.UTF_8);
        check(Arrays.equals(a,ArchiveBlob.read(new ByteArrayInputStream(a))));
        String digest=ArchiveBlob.digest(a);
        check(digest.equals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
        check(ArchiveBlob.validDigest(digest)&&!ArchiveBlob.validDigest("../abc"));
        try{ArchiveBlob.read(new ByteArrayInputStream(new byte[ArchiveBlob.MAX_FILE+1]));throw new AssertionError();}catch(IOException expected){}
        try{ArchiveBlob.read(new ByteArrayInputStream(new byte[0]));throw new AssertionError();}catch(IOException expected){}
        System.out.println("PASS: bounded file intake, safe metadata and SHA-256 identity");
    }
}
