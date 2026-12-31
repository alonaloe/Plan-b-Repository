package com.planb.personal;

import java.io.*;
import java.security.*;
import java.util.Arrays;
import javax.crypto.*;
import javax.crypto.spec.*;

/** Versioned, bounded, password-portable format. No Android device key is required. */
final class PortableBackup {
    private static final byte[] MAGIC={'P','B','B','A','C','K',1,0};
    static final int MAX_PLAIN=24*1024*1024;
    static final int HEADER=8+16+12;
    static final int MAX_FILE=MAX_PLAIN+HEADER+16;
    private static final int ROUNDS=600000;
    private static final SecureRandom RANDOM=new SecureRandom();
    private PortableBackup(){}
    static boolean validPassword(char[] password){return password!=null&&password.length>=12&&password.length<=256;}
    private static SecretKeySpec key(char[] password,byte[] salt)throws GeneralSecurityException{
        if(!validPassword(password))throw new GeneralSecurityException("password length");
        PBEKeySpec spec=new PBEKeySpec(password,salt,ROUNDS,256);byte[] derived=null;
        try{derived=SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();return new SecretKeySpec(derived,"AES");}
        finally{spec.clearPassword();if(derived!=null)Arrays.fill(derived,(byte)0);}
    }
    static byte[] seal(byte[] plain,char[] password)throws Exception{
        if(plain==null||plain.length==0||plain.length>MAX_PLAIN)throw new IOException("backup size");
        byte[] salt=new byte[16],iv=new byte[12],header=new byte[HEADER];RANDOM.nextBytes(salt);RANDOM.nextBytes(iv);
        System.arraycopy(MAGIC,0,header,0,8);System.arraycopy(salt,0,header,8,16);System.arraycopy(iv,0,header,24,12);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key(password,salt),new GCMParameterSpec(128,iv));cipher.updateAAD(header);
        byte[] encrypted=cipher.doFinal(plain),out=Arrays.copyOf(header,HEADER+encrypted.length);
        System.arraycopy(encrypted,0,out,HEADER,encrypted.length);return out;
    }
    static byte[] open(byte[] packed,char[] password)throws Exception{
        if(packed==null||packed.length<=HEADER+16||packed.length>MAX_FILE||!Arrays.equals(MAGIC,Arrays.copyOf(packed,8)))throw new IOException("backup format");
        byte[] salt=Arrays.copyOfRange(packed,8,24),iv=Arrays.copyOfRange(packed,24,36);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(password,salt),new GCMParameterSpec(128,iv));cipher.updateAAD(packed,0,HEADER);
        return cipher.doFinal(packed,HEADER,packed.length-HEADER);
    }
    static byte[] read(InputStream in)throws IOException{
        if(in==null)throw new IOException("missing stream");
        try(InputStream stream=in;ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buffer=new byte[8192];int n;
            while((n=stream.read(buffer))!=-1){if(n==0||out.size()+n>MAX_FILE)throw new IOException("backup size");out.write(buffer,0,n);}
            return out.toByteArray();
        }
    }
    static void verifyCopy(byte[] expected,InputStream readback)throws Exception{
        if(!MessageDigest.isEqual(expected,read(readback)))throw new IOException("backup copy mismatch");
    }
}
