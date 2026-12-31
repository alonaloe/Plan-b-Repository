package com.planb.personal;

import java.io.*;
import java.security.*;
import java.util.Arrays;

/** One protected file over an already mutually authenticated TLS channel. */
final class BackupFrame {
    private static final byte[] REQUEST={'P','B','T','R',1},RESPONSE={'P','B','T','D',1},ACK={'P','B','T','A',1};
    private static final byte[] PACKED={'P','B','B','A','C','K',1,0};
    private static final int NONCE=32,DIGEST=32;
    private BackupFrame(){}
    static boolean protectedEnvelope(byte[] bytes){
        return bytes!=null&&bytes.length>PortableBackup.HEADER+16&&bytes.length<=PortableBackup.MAX_FILE&&Arrays.equals(PACKED,Arrays.copyOf(bytes,PACKED.length));
    }
    static byte[] nonce(){byte[] n=new byte[NONCE];new SecureRandom().nextBytes(n);return n;}
    static byte[] digest(byte[] bytes)throws GeneralSecurityException{return MessageDigest.getInstance("SHA-256").digest(bytes);}
    private static void expect(DataInputStream in,byte[] expected)throws IOException{
        byte[] bytes=new byte[expected.length];in.readFully(bytes);if(!MessageDigest.isEqual(expected,bytes))throw new IOException("Invalid frame");
    }
    private static void checkNonce(byte[] n)throws IOException{if(n==null||n.length!=NONCE)throw new IOException("Invalid nonce");}
    static void request(OutputStream output,byte[] n)throws IOException{
        checkNonce(n);DataOutputStream out=new DataOutputStream(output);out.write(REQUEST);out.write(n);out.flush();
    }
    static byte[] readRequest(InputStream input)throws IOException{
        DataInputStream in=new DataInputStream(input);expect(in,REQUEST);byte[] n=new byte[NONCE];in.readFully(n);return n;
    }
    static void send(OutputStream output,byte[] n,byte[] packed)throws Exception{
        checkNonce(n);if(!protectedEnvelope(packed))throw new IOException("Not a protected Plan-B backup");
        DataOutputStream out=new DataOutputStream(output);out.write(RESPONSE);out.write(n);out.writeInt(packed.length);out.write(digest(packed));out.write(packed);out.flush();
    }
    static byte[] receive(InputStream input,byte[] n)throws Exception{
        checkNonce(n);DataInputStream in=new DataInputStream(input);expect(in,RESPONSE);expect(in,n);
        int size=in.readInt();if(size<=PortableBackup.HEADER+16||size>PortableBackup.MAX_FILE)throw new IOException("Invalid backup size");
        byte[] expected=new byte[DIGEST];in.readFully(expected);byte[] packed=new byte[size];in.readFully(packed);
        if(!protectedEnvelope(packed)||!MessageDigest.isEqual(expected,digest(packed)))throw new IOException("Backup verification failed");
        return packed;
    }
    // ACK only after the receiver saves the selected destination and re-reads the exact bytes.
    static void acknowledge(OutputStream output,byte[] n,byte[] packed)throws Exception{
        checkNonce(n);if(!protectedEnvelope(packed))throw new IOException("Invalid backup");
        DataOutputStream out=new DataOutputStream(output);out.write(ACK);out.write(n);out.write(digest(packed));out.flush();
    }
    static void verifyAcknowledgement(InputStream input,byte[] n,byte[] packed)throws Exception{
        checkNonce(n);if(!protectedEnvelope(packed))throw new IOException("Invalid backup");
        DataInputStream in=new DataInputStream(input);expect(in,ACK);expect(in,n);expect(in,digest(packed));
    }
}
