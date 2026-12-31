package com.planb.personal;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.*;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.*;

/** Foreground-only, bounded mutual TLS probe. No command or record transport. */
final class AuthenticatedLink {
    private static final byte[] REQUEST="PB155".getBytes(StandardCharsets.US_ASCII), RESPONSE="PBOK5".getBytes(StandardCharsets.US_ASCII);
    private static final int TIMEOUT=8000, LIMIT=32;
    private static final long TTL=300000;
    static final class Material {
        final PrivateKey key;final X509Certificate[] chain;
        Material(PrivateKey key,X509Certificate[] chain){this.key=Objects.requireNonNull(key);this.chain=chain.clone();}
        String fingerprint()throws Exception{return DevicePairing.fingerprint(chain[1].getPublicKey());}
    }
    // The persistent Keystore key signs a short-lived TLS certificate. Conscrypt can
    // use the ephemeral software EC key without requiring unrestricted raw signing
    // on the existing Alpha 154 identity. The ephemeral private key stays in memory.
    static Material material(PrivateKey identity,X509Certificate root)throws Exception{
        KeyPairGenerator generator=KeyPairGenerator.getInstance("EC");
        generator.initialize(new java.security.spec.ECGenParameterSpec("secp256r1"));
        KeyPair ephemeral=generator.generateKeyPair();
        long now=System.currentTimeMillis();byte[] serial=new byte[16];new SecureRandom().nextBytes(serial);serial[0]=(byte)((serial[0]&127)|1);
        // DER AlgorithmIdentifier for ecdsa-with-SHA256 (1.2.840.10045.4.3.2).
        byte[] algorithm=der(0x30,der(0x06,new byte[]{0x2a,(byte)0x86,0x48,(byte)0xce,0x3d,0x04,0x03,0x02}));
        byte[] tbs=der(0x30,der(0x02,serial),algorithm,root.getSubjectX500Principal().getEncoded(),
            der(0x30,utc(now-60000),utc(now+15*60000)),
            new javax.security.auth.x500.X500Principal("CN=Plan-B TLS session").getEncoded(),ephemeral.getPublic().getEncoded());
        Signature signature=Signature.getInstance("SHA256withECDSA");signature.initSign(identity);signature.update(tbs);
        byte[] certificate=der(0x30,tbs,algorithm,der(0x03,new byte[]{0},signature.sign()));
        X509Certificate leaf=(X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(certificate));
        leaf.verify(root.getPublicKey());leaf.checkValidity();
        return new Material(ephemeral.getPrivate(),new X509Certificate[]{leaf,root});
    }
    private static byte[] utc(long ms){
        java.text.SimpleDateFormat f=new java.text.SimpleDateFormat("yyMMddHHmmss'Z'",Locale.ROOT);f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return der(0x17,f.format(new Date(ms)).getBytes(StandardCharsets.US_ASCII));
    }
    private static byte[] der(int tag,byte[]... parts){
        ByteArrayOutputStream out=new ByteArrayOutputStream();out.write(tag);int length=0;for(byte[] part:parts)length+=part.length;
        if(length<128)out.write(length);else if(length<=255){out.write(0x81);out.write(length);}else{out.write(0x82);out.write(length>>8);out.write(length&255);}
        for(byte[] part:parts)out.write(part,0,part.length);return out.toByteArray();
    }
    private interface Pin { boolean accepts(PublicKey key)throws Exception; }
    private static final class Keys extends X509ExtendedKeyManager {
        final Material m;
        Keys(Material m){this.m=m;}
        private boolean ec(String type){return type!=null&&(type.equals("EC")||type.equals("ECDSA")||type.startsWith("EC_"));}
        public String[] getClientAliases(String type,Principal[] issuers){return ec(type)?new String[]{"device"}:null;}
        public String[] getServerAliases(String type,Principal[] issuers){return getClientAliases(type,issuers);}
        public String chooseClientAlias(String[] types,Principal[] issuers,Socket socket){if(types!=null)for(String type:types)if(ec(type))return "device";return null;}
        public String chooseServerAlias(String type,Principal[] issuers,Socket socket){return ec(type)?"device":null;}
        @Override public String chooseEngineClientAlias(String[] types,Principal[] issuers,SSLEngine engine){return chooseClientAlias(types,issuers,null);}
        @Override public String chooseEngineServerAlias(String type,Principal[] issuers,SSLEngine engine){return chooseServerAlias(type,issuers,null);}
        public X509Certificate[] getCertificateChain(String alias){return "device".equals(alias)?m.chain.clone():null;}
        public PrivateKey getPrivateKey(String alias){return "device".equals(alias)?m.key:null;}
    }
    private static final class Trust implements X509TrustManager {
        final Pin pin;
        Trust(Pin pin){this.pin=pin;}
        private void check(X509Certificate[] chain)throws CertificateException{
            try{
                if(chain==null||chain.length!=2)throw new CertificateException("Expected TLS certificate and identity");
                X509Certificate leaf=chain[0],root=chain[1];leaf.checkValidity();root.checkValidity();
                PublicKey key=root.getPublicKey();DevicePairing.publicKey(DevicePairing.b64(key.getEncoded()));
                DevicePairing.publicKey(DevicePairing.b64(leaf.getPublicKey().getEncoded()));
                if(!pin.accepts(key)||!leaf.getIssuerX500Principal().equals(root.getSubjectX500Principal())
                    ||!leaf.getSubjectX500Principal().equals(new javax.security.auth.x500.X500Principal("CN=Plan-B TLS session"))
                    ||!"1.2.840.10045.4.3.2".equals(leaf.getSigAlgOID())
                    ||leaf.getNotAfter().getTime()-leaf.getNotBefore().getTime()>16*60000L)
                    throw new CertificateException("Untrusted device or invalid delegation");
                leaf.verify(key);
            }catch(Exception e){throw new CertificateException("Device authentication failed",e);}
        }
        public void checkClientTrusted(X509Certificate[] chain,String authType)throws CertificateException{check(chain);}
        public void checkServerTrusted(X509Certificate[] chain,String authType)throws CertificateException{check(chain);}
        public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
        void recheck(SSLSocket socket)throws Exception{
            java.security.cert.Certificate[] chain=socket.getSession().getPeerCertificates();
            if(chain.length!=2||!(chain[0] instanceof X509Certificate)||!(chain[1] instanceof X509Certificate))throw new CertificateException("Missing pinned identity");
            check(new X509Certificate[]{(X509Certificate)chain[0],(X509Certificate)chain[1]});
        }
    }
    private static SSLContext context(Material m,Trust trust)throws Exception{
        SSLContext context=SSLContext.getInstance("TLS");context.init(new KeyManager[]{new Keys(m)},new TrustManager[]{trust},new SecureRandom());return context;
    }
    private static String[] protocols(String[] supported){
        List<String> p=new ArrayList<>();for(String v:supported)if(v.equals("TLSv1.2")||v.equals("TLSv1.3"))p.add(v);
        if(p.isEmpty())throw new IllegalStateException("TLS 1.2 unavailable");return p.toArray(new String[0]);
    }
    static boolean privateAddress(InetAddress addr){
        if(!(addr instanceof Inet4Address))return false;byte[] b=addr.getAddress();int a=b[0]&255,c=b[1]&255;
        return a==10||(a==172&&c>=16&&c<=31)||(a==192&&c==168);
    }
    private static boolean allowed(InetAddress addr){return privateAddress(addr)||(addr instanceof Inet4Address&&addr.isLoopbackAddress());}
    static InetAddress parseAddress(String input)throws Exception{
        if(input==null||!input.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}"))throw new IllegalArgumentException("Use a private IPv4 address");
        String[] parts=input.split("\\.");byte[] bytes=new byte[4];
        for(int n=0;n<4;n++){int v=Integer.parseInt(parts[n]);if(v>255||!parts[n].equals(String.valueOf(v)))throw new IllegalArgumentException("Invalid address");bytes[n]=(byte)v;}
        InetAddress addr=InetAddress.getByAddress(bytes);if(!allowed(addr))throw new IllegalArgumentException("Private address required");return addr;
    }
    static List<String> localAddresses()throws Exception{
        Set<String> result=new TreeSet<>();Enumeration<NetworkInterface> all=NetworkInterface.getNetworkInterfaces();
        if(all!=null)while(all.hasMoreElements()){NetworkInterface net=all.nextElement();if(!net.isUp()||net.isLoopback())continue;
            Enumeration<InetAddress> ips=net.getInetAddresses();while(ips.hasMoreElements()){InetAddress addr=ips.nextElement();if(privateAddress(addr))result.add(addr.getHostAddress());}}
        return new ArrayList<>(result);
    }
    private static void quiet(Closeable c){if(c!=null)try{c.close();}catch(IOException ignored){}}
    private static ScheduledExecutorService timer(){return Executors.newSingleThreadScheduledExecutor(r->{Thread t=new Thread(r,"planb-probe-timeout");t.setDaemon(true);return t;});}
    static final class Server implements Closeable {
        private final SSLServerSocket listener;private final Trust trust;private final ScheduledExecutorService timer;
        private final long end=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(TTL);
        private volatile boolean closed;private volatile int successes;private SSLSocket current;
        Server(Material m,DevicePairing pairing,InetAddress bind)throws Exception{
            if(!allowed(bind))throw new IllegalArgumentException("Private address required");
            trust=new Trust(pairing::authorized);SSLServerSocket s=(SSLServerSocket)context(m,trust).getServerSocketFactory().createServerSocket();
            try{s.setEnabledProtocols(protocols(s.getSupportedProtocols()));s.setNeedClientAuth(true);s.bind(new InetSocketAddress(bind,0),4);s.setSoTimeout(1000);}
            catch(Exception e){quiet(s);throw e;}listener=s;timer=timer();timer.schedule(this::close,TTL,TimeUnit.MILLISECONDS);
            Thread thread=new Thread(this::serve,"planb-probe-listener");thread.setDaemon(true);thread.start();
        }
        int port(){return listener.getLocalPort();}
        int successes(){return successes;}
        boolean running(){return !closed;}
        long remainingSeconds(){return closed?0:Math.max(0,TimeUnit.NANOSECONDS.toSeconds(end-System.nanoTime()));}
        private void serve(){
            try{int attempts=0;while(!closed&&attempts<LIMIT&&System.nanoTime()<end){
                SSLSocket socket;try{socket=(SSLSocket)listener.accept();}catch(SocketTimeoutException e){continue;}attempts++;
                synchronized(this){if(closed){quiet(socket);break;}current=socket;}
                ScheduledFuture<?> deadline=null;
                try{
                    deadline=timer.schedule(()->quiet(socket),TIMEOUT,TimeUnit.MILLISECONDS);
                    socket.setSoTimeout(TIMEOUT);socket.setUseClientMode(false);socket.setNeedClientAuth(true);socket.startHandshake();trust.recheck(socket);
                    DataInputStream in=new DataInputStream(socket.getInputStream());byte[] header=new byte[REQUEST.length],nonce=new byte[32];in.readFully(header);in.readFully(nonce);
                    if(!MessageDigest.isEqual(header,REQUEST))continue;
                    trust.recheck(socket);if(closed)continue;
                    OutputStream out=socket.getOutputStream();out.write(RESPONSE);out.write(nonce);out.flush();successes++;
                }catch(Exception ignored){}finally{if(deadline!=null)deadline.cancel(false);quiet(socket);synchronized(this){if(current==socket)current=null;}}
            }}catch(Exception ignored){}finally{close();}
        }
        @Override public synchronized void close(){if(closed)return;closed=true;quiet(listener);quiet(current);timer.shutdownNow();}
    }
    // Explicit one-file transfer; only a single selected, still-authorized peer may receive it.
    interface BackupSink {void saveVerified(byte[] packed)throws Exception;}
    static final class BackupServer implements Closeable {
        private static final int TRANSFER_TIMEOUT=90000;
        private final SSLServerSocket listener;private final Trust trust;private final ScheduledExecutorService timer;
        private final long end=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(TTL);
        private final byte[] packed;
        private volatile boolean closed,offered,confirmed;private SSLSocket current;
        BackupServer(Material material,DevicePairing pairing,InetAddress bind,String peerId,byte[] protectedBackup)throws Exception{
            if(!allowed(bind)||peerId==null||!peerId.matches("[0-9a-f]{64}")||!BackupFrame.protectedEnvelope(protectedBackup))throw new IllegalArgumentException("Invalid transfer target or backup");
            boolean known=false;org.json.JSONArray peers=pairing.status().getJSONArray("peers");
            for(int i=0;i<peers.length();i++)if(peerId.equals(peers.getJSONObject(i).getString("id")))known=true;
            if(!known)throw new GeneralSecurityException("Selected device is not authorized");
            packed=protectedBackup.clone();
            trust=new Trust(key->peerId.equals(DevicePairing.fingerprint(key))&&pairing.authorized(key));
            SSLServerSocket s=(SSLServerSocket)context(material,trust).getServerSocketFactory().createServerSocket();
            try{s.setEnabledProtocols(protocols(s.getSupportedProtocols()));s.setNeedClientAuth(true);s.bind(new InetSocketAddress(bind,0),4);s.setSoTimeout(1000);}
            catch(Exception e){quiet(s);throw e;}
            listener=s;timer=timer();timer.schedule(this::close,TTL,TimeUnit.MILLISECONDS);
            Thread thread=new Thread(this::serve,"planb-backup-transfer");thread.setDaemon(true);thread.start();
        }
        int port(){return listener.getLocalPort();}
        boolean running(){return !closed;}
        boolean offered(){return offered;}
        boolean confirmed(){return confirmed;}
        long remainingSeconds(){return closed?0:Math.max(0,TimeUnit.NANOSECONDS.toSeconds(end-System.nanoTime()));}
        private void serve(){
            try{int attempts=0;while(!closed&&!offered&&attempts<LIMIT&&System.nanoTime()<end){
                SSLSocket socket;try{socket=(SSLSocket)listener.accept();}catch(SocketTimeoutException e){continue;}attempts++;
                synchronized(this){if(closed){quiet(socket);break;}current=socket;}
                ScheduledFuture<?> deadline=null;
                try{
                    deadline=timer.schedule(()->quiet(socket),TRANSFER_TIMEOUT,TimeUnit.MILLISECONDS);
                    socket.setSoTimeout(TIMEOUT);socket.setUseClientMode(false);socket.setNeedClientAuth(true);socket.startHandshake();trust.recheck(socket);
                    byte[] nonce=BackupFrame.readRequest(socket.getInputStream());trust.recheck(socket);
                    synchronized(this){if(closed)continue;offered=true;}
                    // Once transmission starts, never automatically send the same file again.
                    BackupFrame.send(socket.getOutputStream(),nonce,packed);
                    socket.setSoTimeout(TRANSFER_TIMEOUT);BackupFrame.verifyAcknowledgement(socket.getInputStream(),nonce,packed);
                    if(!closed){trust.recheck(socket);confirmed=true;}
                }catch(Exception ignored){}finally{if(deadline!=null)deadline.cancel(false);quiet(socket);synchronized(this){if(current==socket)current=null;}}
            }}catch(Exception ignored){}finally{close();Arrays.fill(packed,(byte)0);}
        }
        @Override public synchronized void close(){if(closed)return;closed=true;quiet(listener);quiet(current);timer.shutdownNow();}
    }
    static final class BackupReceive implements Closeable {
        private final Material material;private final InetAddress address;private final int port;private final String pin;
        private volatile boolean cancelled;private SSLSocket socket;
        BackupReceive(Material material,InetAddress address,int port,String pin){
            if(!allowed(address)||port<1||port>65535||pin==null||!pin.matches("[0-9a-f]{64}"))throw new IllegalArgumentException("Invalid backup transfer target");
            this.material=material;this.address=address;this.port=port;this.pin=pin;
        }
        void run(BackupSink sink)throws Exception{
            if(sink==null)throw new IllegalArgumentException("Missing destination");
            Trust trust=new Trust(key->pin.equals(DevicePairing.fingerprint(key)));SSLSocket s=(SSLSocket)context(material,trust).getSocketFactory().createSocket();
            ScheduledExecutorService timer=timer();
            byte[] packed=null;
            try{
                synchronized(this){if(cancelled)throw new IOException("Cancelled");socket=s;}
                timer.schedule(this::close,90000,TimeUnit.MILLISECONDS);
                s.setUseClientMode(true);s.setEnabledProtocols(protocols(s.getSupportedProtocols()));s.setSoTimeout(TIMEOUT);s.connect(new InetSocketAddress(address,port),4000);s.startHandshake();trust.recheck(s);
                byte[] nonce=BackupFrame.nonce();BackupFrame.request(s.getOutputStream(),nonce);
                s.setSoTimeout(90000);packed=BackupFrame.receive(s.getInputStream(),nonce);
                if(cancelled)throw new IOException("Cancelled");trust.recheck(s);sink.saveVerified(packed);
                if(cancelled)throw new IOException("Cancelled");BackupFrame.acknowledge(s.getOutputStream(),nonce,packed);
            }finally{if(packed!=null)Arrays.fill(packed,(byte)0);quiet(s);timer.shutdownNow();synchronized(this){socket=null;}}
        }
        @Override public synchronized void close(){cancelled=true;quiet(socket);}
    }
    static final class Probe implements Closeable {
        private final Material material;private final InetAddress address;private final int port;private final String pin;
        private volatile boolean cancelled;private SSLSocket socket;
        Probe(Material material,InetAddress address,int port,String pin){
            if(!allowed(address)||port<1||port>65535||pin==null||!pin.matches("[0-9a-f]{64}"))throw new IllegalArgumentException("Invalid probe target or fingerprint");
            this.material=material;this.address=address;this.port=port;this.pin=pin;
        }
        void run()throws Exception{
            Trust trust=new Trust(key->pin.equals(DevicePairing.fingerprint(key)));SSLSocket s=(SSLSocket)context(material,trust).getSocketFactory().createSocket();
            ScheduledExecutorService timer=timer();
            try{
                synchronized(this){if(cancelled)throw new IOException("Cancelled");socket=s;}
                timer.schedule(this::close,TIMEOUT,TimeUnit.MILLISECONDS);
                s.setUseClientMode(true);s.setEnabledProtocols(protocols(s.getSupportedProtocols()));s.setSoTimeout(TIMEOUT);s.connect(new InetSocketAddress(address,port),4000);s.startHandshake();trust.recheck(s);
                byte[] nonce=new byte[32];new SecureRandom().nextBytes(nonce);OutputStream out=s.getOutputStream();out.write(REQUEST);out.write(nonce);out.flush();
                DataInputStream in=new DataInputStream(s.getInputStream());byte[] header=new byte[RESPONSE.length],returned=new byte[32];in.readFully(header);in.readFully(returned);
                if(cancelled||!MessageDigest.isEqual(header,RESPONSE)||!MessageDigest.isEqual(nonce,returned))throw new IOException("Probe rejected");
            }finally{quiet(s);timer.shutdownNow();synchronized(this){socket=null;}}
        }
        @Override public synchronized void close(){cancelled=true;quiet(socket);}
    }
}
