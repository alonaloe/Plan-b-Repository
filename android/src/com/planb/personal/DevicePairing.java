package com.planb.personal;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.security.*;
import java.security.interfaces.ECPublicKey;
import java.security.spec.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.json.*;

/** Offline trust enrollment only. No network listener, bearer token or data access. */
final class DevicePairing {
    static final String INVITE="plan-b-pair-invite-v1", RESPONSE="plan-b-pair-response-v1";
    static final int MAX_FILE=16*1024, LIMIT=16;
    static final long TTL=10*60*1000L;
    private static final String ALIAS="planb-device-identity-v1";
    private static final Object LOCK=new Object();
    private final SharedPreferences prefs;
    DevicePairing(Context context){prefs=context.getSharedPreferences("device-pairing-v1",Context.MODE_PRIVATE);}
    private static void require(boolean ok,String msg)throws Exception{if(!ok)throw new IllegalArgumentException(msg);}
    static String b64(byte[] bytes){return Base64.getEncoder().encodeToString(bytes);}
    static byte[] un64(String s,int max)throws Exception{
        require(s!=null&&s.length()<=max*2,"Campo criptográfico inválido");
        byte[] b=Base64.getDecoder().decode(s);require(b.length<=max&&b64(b).equals(s),"Codificação inválida");return b;
    }
    static String fingerprint(PublicKey key)throws Exception{
        StringBuilder s=new StringBuilder();for(byte b:MessageDigest.getInstance("SHA-256").digest(key.getEncoded()))s.append(String.format(Locale.ROOT,"%02x",b&255));return s.toString();
    }
    static PublicKey publicKey(String encoded)throws Exception{
        PublicKey key=KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(un64(encoded,256)));
        require(key instanceof ECPublicKey&&b64(key.getEncoded()).equals(encoded),"Chave inválida");
        AlgorithmParameters ap=AlgorithmParameters.getInstance("EC");ap.init(new ECGenParameterSpec("secp256r1"));
        ECParameterSpec a=((ECPublicKey)key).getParams(),b=ap.getParameterSpec(ECParameterSpec.class);
        require(a.getCurve().equals(b.getCurve())&&a.getGenerator().equals(b.getGenerator())&&a.getOrder().equals(b.getOrder())&&a.getCofactor()==b.getCofactor(),"Curva não suportada");return key;
    }
    static String sign(PrivateKey key,String payload)throws Exception{
        Signature s=Signature.getInstance("SHA256withECDSA");s.initSign(key);s.update(payload.getBytes(StandardCharsets.UTF_8));return b64(s.sign());
    }
    static boolean verify(PublicKey key,String payload,String sig)throws Exception{
        Signature s=Signature.getInstance("SHA256withECDSA");s.initVerify(key);s.update(payload.getBytes(StandardCharsets.UTF_8));return s.verify(un64(sig,128));
    }
    static String name(String input)throws Exception{
        require(input!=null&&input.equals(input.trim())&&!input.isEmpty()&&input.length()<=48&&!input.chars().anyMatch(c->Character.isISOControl(c)||Character.getType(c)==Character.FORMAT),"Nome inválido");return input;
    }
    static String field(JSONObject j,String k)throws Exception{Object v=j.opt(k);require(v instanceof String,"Campo inválido");return (String)v;}
    static long number(JSONObject j,String k)throws Exception{
        Object v=j.opt(k);require(v instanceof Integer||v instanceof Long,"Data inválida");return ((Number)v).longValue();
    }
    static void shape(JSONObject j,String format,String... fields)throws Exception{
        require(j!=null&&j.length()==fields.length+1&&format.equals(field(j,"format")),"Formato de pareamento inválido");
        for(String k:fields)require(j.has(k),"Campo ausente");
    }
    static String invitePayload(String hub,String key,String nonce,long expires){return INVITE+"\n"+hub+"\n"+key+"\n"+nonce+"\n"+expires;}
    static String responsePayload(String hub,String nonce,long expires,String clientKey,String clientName){return RESPONSE+"\n"+hub+"\n"+nonce+"\n"+expires+"\n"+clientKey+"\n"+b64(clientName.getBytes(StandardCharsets.UTF_8));}
    static void validTime(long expiry)throws Exception{long now=System.currentTimeMillis();require(expiry>now&&expiry-now<=TTL,"Convite expirado ou relógio incompatível");}
    static JSONObject parse(String raw)throws Exception{
        require(raw!=null&&raw.getBytes(StandardCharsets.UTF_8).length<=MAX_FILE&&raw.indexOf('\uFFFD')<0,"Arquivo inválido ou muito grande");
        JSONTokener t=new JSONTokener(raw);Object value=t.nextValue();require(value instanceof JSONObject&&t.nextClean()==0,"JSON inválido");return (JSONObject)value;
    }
    private static final class Identity{
        final PrivateKey key;final String publicKey,id;
        Identity(PrivateKey key,PublicKey pub)throws Exception{this.key=key;publicKey=b64(pub.getEncoded());id=fingerprint(pub);}
    }
    private Identity identity()throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        String saved=prefs.getString("state",null);
        if(!ks.containsAlias(ALIAS)){
            require(saved==null,"Identidade indisponível; registros preservados");
            KeyPairGenerator generator=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore");
            generator.initialize(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_SIGN).setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256).build());generator.generateKeyPair();
        }
        Identity i=new Identity((PrivateKey)ks.getKey(ALIAS,null),ks.getCertificate(ALIAS).getPublicKey());
        if(saved==null)write(new JSONObject().put("hub",i.id).put("peers",new JSONArray()).put("pending",JSONObject.NULL));
        return i;
    }
    private JSONObject state(Identity i)throws Exception{
        JSONObject s=parse(prefs.getString("state",null));require(s.length()==3&&i.id.equals(field(s,"hub"))&&s.has("pending")&&s.optJSONArray("peers")!=null,"Identidade ou lista inválida; dados preservados");
        JSONArray peers=s.getJSONArray("peers");require(peers.length()<=LIMIT,"Lista inválida");
        Set<String> ids=new HashSet<>();
        for(int n=0;n<peers.length();n++){JSONObject p=peers.getJSONObject(n);String id=field(p,"id");require(p.length()==3&&id.equals(fingerprint(publicKey(field(p,"key"))))&&!id.equals(i.id)&&ids.add(id),"Lista inválida");name(field(p,"name"));}
        if(!s.isNull("pending")){JSONObject p=s.getJSONObject("pending");require(p.length()==2&&un64(field(p,"nonce"),32).length==32,"Convite inválido");number(p,"expires");}
        return s;
    }
    private void write(JSONObject s)throws Exception{require(prefs.edit().putString("state",s.toString()).commit(),"Não foi possível guardar estado");}
    AuthenticatedLink.Material tlsMaterial()throws Exception{synchronized(LOCK){
        Identity i=identity();state(i);KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        java.security.cert.X509Certificate cert=(java.security.cert.X509Certificate)ks.getCertificate(ALIAS);
        require(i.id.equals(fingerprint(cert.getPublicKey())),"Identidade TLS incompatível");
        return new AuthenticatedLink.Material(i.key,cert);
    }}
    boolean authorized(PublicKey key)throws Exception{synchronized(LOCK){
        Identity i=identity();JSONArray peers=state(i).getJSONArray("peers");String id=fingerprint(key),encoded=b64(key.getEncoded());
        for(int n=0;n<peers.length();n++){JSONObject peer=peers.getJSONObject(n);if(id.equals(field(peer,"id"))&&encoded.equals(field(peer,"key")))return true;}
        return false;
    }}
    JSONObject status()throws Exception{synchronized(LOCK){Identity i=identity();JSONObject s=state(i);return new JSONObject().put("hub",i.id).put("peers",s.getJSONArray("peers")).put("pending",s.optJSONObject("pending")!=null&&number(s.getJSONObject("pending"),"expires")>System.currentTimeMillis());}}
    JSONObject issue()throws Exception{synchronized(LOCK){
        Identity i=identity();JSONObject s=state(i);byte[] raw=new byte[32];new SecureRandom().nextBytes(raw);String nonce=b64(raw);long expires=System.currentTimeMillis()+TTL;
        JSONObject invite=new JSONObject().put("format",INVITE).put("hub",i.id).put("key",i.publicKey).put("nonce",nonce).put("expires",expires).put("signature",sign(i.key,invitePayload(i.id,i.publicKey,nonce,expires)));
        s.put("pending",new JSONObject().put("nonce",nonce).put("expires",expires));write(s);return invite;
    }}
    void cancel()throws Exception{synchronized(LOCK){Identity i=identity();JSONObject s=state(i);s.put("pending",JSONObject.NULL);write(s);}}
    static String verifyInvite(JSONObject invite)throws Exception{
        shape(invite,INVITE,"hub","key","nonce","expires","signature");
        String hub=field(invite,"hub"),key=field(invite,"key"),nonce=field(invite,"nonce");long expiry=number(invite,"expires");validTime(expiry);PublicKey pub=publicKey(key);
        require(hub.equals(fingerprint(pub))&&un64(nonce,32).length==32&&verify(pub,invitePayload(hub,key,nonce,expiry),field(invite,"signature")),"Convite ou assinatura inválidos");return hub;
    }
    JSONObject respond(JSONObject invite,String deviceName)throws Exception{synchronized(LOCK){
        String hub=verifyInvite(invite),n=name(deviceName);Identity i=identity();state(i);require(!i.id.equals(hub),"Use outro aparelho para responder ao convite");
        String nonce=field(invite,"nonce");long expires=number(invite,"expires");
        return new JSONObject().put("format",RESPONSE).put("hub",hub).put("nonce",nonce).put("expires",expires).put("key",i.publicKey).put("name",n).put("signature",sign(i.key,responsePayload(hub,nonce,expires,i.publicKey,n)));
    }}
    private JSONObject validateResponse(Identity i,JSONObject s,JSONObject response)throws Exception{
        shape(response,RESPONSE,"hub","nonce","expires","key","name","signature");
        String hub=field(response,"hub"),nonce=field(response,"nonce"),key=field(response,"key"),n=name(field(response,"name"));long expiry=number(response,"expires");validTime(expiry);
        JSONObject pending=s.optJSONObject("pending");require(i.id.equals(hub)&&pending!=null&&nonce.equals(field(pending,"nonce"))&&expiry==number(pending,"expires"),"Convite não corresponde ou já utilizado");
        PublicKey pub=publicKey(key);String id=fingerprint(pub);require(!id.equals(i.id)&&verify(pub,responsePayload(hub,nonce,expiry,key,n),field(response,"signature")),"Assinatura do aparelho inválida");
        JSONArray peers=s.getJSONArray("peers");require(peers.length()<LIMIT,"Limite de aparelhos atingido");
        for(int p=0;p<peers.length();p++)require(!id.equals(field(peers.getJSONObject(p),"id")),"Aparelho já autorizado");
        return new JSONObject().put("id",id).put("name",n).put("key",key);
    }
    JSONObject preview(JSONObject response)throws Exception{synchronized(LOCK){Identity i=identity();return validateResponse(i,state(i),response);}}
    void approve(JSONObject response,String expectedId)throws Exception{synchronized(LOCK){
        Identity i=identity();JSONObject s=state(i),peer=validateResponse(i,s,response);
        require(field(peer,"id").equals(expectedId),"Aparelho mudou desde a confirmação");
        s.getJSONArray("peers").put(peer);s.put("pending",JSONObject.NULL);write(s);
    }}
    void revoke(String id)throws Exception{synchronized(LOCK){
        Identity i=identity();JSONObject s=state(i);JSONArray peers=s.getJSONArray("peers"),keep=new JSONArray();
        for(int p=0;p<peers.length();p++){JSONObject peer=peers.getJSONObject(p);if(!id.equals(field(peer,"id")))keep.put(peer);}
        require(keep.length()<peers.length(),"Aparelho não encontrado");s.put("peers",keep);write(s);
    }}
}
