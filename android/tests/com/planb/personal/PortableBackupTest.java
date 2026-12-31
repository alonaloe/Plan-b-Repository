package com.planb.personal;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
public class PortableBackupTest{
    static void must(boolean ok,String msg){if(!ok)throw new AssertionError(msg);}
    static void rejects(byte[] packed,char[] pass)throws Exception{
        try{PortableBackup.open(packed,pass);throw new AssertionError("unsafe backup accepted");}
        catch(java.security.GeneralSecurityException|IOException expected){}
    }
    public static void main(String[] args)throws Exception{
        byte[] plain="{\"formato\":\"plan-b-backup-v2\",\"nota\":\"fixture\"}".getBytes(StandardCharsets.UTF_8);
        char[] pass="fixture password 123".toCharArray();
        byte[] one=PortableBackup.seal(plain,pass),two=PortableBackup.seal(plain,pass);
        must(Arrays.equals(plain,PortableBackup.open(one,pass)),"portable round trip");
        must(!Arrays.equals(one,two),"unique salt and IV");
        rejects(one,"incorrect password 123".toCharArray());
        byte[] bad=one.clone();bad[bad.length-1]^=1;rejects(bad,pass);
        bad=one.clone();bad[8]^=1;rejects(bad,pass);
        rejects(Arrays.copyOf(one,one.length-1),pass);
        rejects(new byte[PortableBackup.MAX_FILE+1],pass);
        PortableBackup.verifyCopy(one,new ByteArrayInputStream(one));
        try{PortableBackup.verifyCopy(one,new ByteArrayInputStream(two));throw new AssertionError("wrong copy");}catch(IOException expected){}
        must(!PortableBackup.validPassword("short".toCharArray()),"short password refused");
        System.out.println("PASS: portable encrypted backup, unique salt/IV, wrong password, tamper, truncation, limits, exact readback");
    }
}
