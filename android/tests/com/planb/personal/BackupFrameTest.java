package com.planb.personal;
import java.io.*;
import java.util.Arrays;
public final class BackupFrameTest{
    static void must(boolean ok){if(!ok)throw new AssertionError();}
    interface Attempt{void run()throws Exception;}
    static void rejects(Attempt a)throws Exception{try{a.run();throw new AssertionError("invalid frame accepted");}catch(IOException expected){}}
    public static void main(String[] args)throws Exception{
        char[] password="fixture only password".toCharArray();
        byte[] n=BackupFrame.nonce(),other=BackupFrame.nonce(),p=PortableBackup.seal(new byte[]{1,2,3},password);
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        BackupFrame.request(out,n);must(Arrays.equals(n,BackupFrame.readRequest(new ByteArrayInputStream(out.toByteArray()))));
        out.reset();BackupFrame.send(out,n,p);byte[] frame=out.toByteArray();
        must(Arrays.equals(p,BackupFrame.receive(new ByteArrayInputStream(frame),n)));
        rejects(()->BackupFrame.receive(new ByteArrayInputStream(frame),other));
        byte[] corrupt=frame.clone();corrupt[corrupt.length-1]^=1;rejects(()->BackupFrame.receive(new ByteArrayInputStream(corrupt),n));
        rejects(()->BackupFrame.receive(new ByteArrayInputStream(Arrays.copyOf(frame,frame.length-1)),n));
        byte[] tooLarge=frame.clone();Arrays.fill(tooLarge,37,41,(byte)127);rejects(()->BackupFrame.receive(new ByteArrayInputStream(tooLarge),n));
        rejects(()->BackupFrame.send(new ByteArrayOutputStream(),n,"unencrypted".getBytes()));
        out.reset();BackupFrame.acknowledge(out,n,p);BackupFrame.verifyAcknowledgement(new ByteArrayInputStream(out.toByteArray()),n,p);
        rejects(()->BackupFrame.verifyAcknowledgement(new ByteArrayInputStream(out.toByteArray()),other,p));
        Arrays.fill(password,'\0');System.out.println("PASS: bounded protected file frame, nonce, digest, acknowledgement and truncation rejection");
    }
}
