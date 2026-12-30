package com.planb.personal;
import java.io.*;
import java.nio.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;
public class ModelDepotTest{
 static void check(boolean b,String msg){if(!b)throw new AssertionError(msg);}
 static byte[] fixture(int version){ByteBuffer b=ByteBuffer.allocate(512).order(ByteOrder.LITTLE_ENDIAN);b.put(new byte[]{'G','G','U','F'}).putInt(version).putLong(1).putLong(1);return b.array();}
 static void rejected(ModelDepot d,byte[] a,long size,String hash,boolean cancel)throws Exception{try{d.stage(new ByteArrayInputStream(a),size,hash,()->cancel,n->{});throw new AssertionError("accepted invalid");}catch(IOException expected){}}
 public static void main(String[] args)throws Exception{
  File dir=Files.createTempDirectory("pb-model-test").toFile();try{
   ModelDepot d=new ModelDepot(dir);byte[] a=fixture(3);String hash=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(a));
   rejected(d,fixture(9),512,"",false);rejected(d,a,500,"",false);rejected(d,a,512,"0".repeat(64),false);rejected(d,a,512,"",true);
   check(d.list().isEmpty()&&dir.list().length==0,"no partial files");
   ModelDepot.Result res=d.stage(new ByteArrayInputStream(a),512,hash,()->false,n->{});
   check(res.digest.equals(hash)&&res.size==512&&!res.duplicate,"prepared digest");
   check(d.stage(new ByteArrayInputStream(a),-1,hash,()->false,n->{}).duplicate,"dedup");
   check(d.list().size()==1,"one record");
   Files.write(new File(dir,"stage-123.part").toPath(),new byte[]{1});d.cleanParts();check(dir.list().length==1,"stale partial removed");
   try{d.remove("../x");throw new AssertionError("path traversal");}catch(IOException expected){}
   Files.write(new File(dir,hash+".gguf").toPath(),new byte[512]);rejected(d,a,512,hash,false);check(d.list().size()==1,"existing corrupted file retained");
   check(d.remove(hash)&&d.list().isEmpty(),"explicit delete");System.out.println("PASS: GGUF staging header, SHA-256, cancellation, atomic copy, duplicate, corruption and removal");
  }finally{for(File f:Objects.requireNonNull(dir.listFiles()))f.delete();dir.delete();}
 }
}
