package com.planb.personal;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;
import org.json.JSONArray;

/** Atomic app-private encrypted storage. Never silently wipe on authentication/decryption failure. */
final class Vault {
    private final SharedPreferences prefs;
    private final SecretKey key;
    private static final String ALIAS="planb-inbox-v1";
    Vault(Context context)throws Exception{
        prefs=context.getSharedPreferences("private-vault",Context.MODE_PRIVATE);
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(!ks.containsAlias(ALIAS)){
            if(prefs.contains("data"))throw new IllegalStateException("Chave local indisponível");
            KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
            gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());gen.generateKey();
        }
        key=(SecretKey)ks.getKey(ALIAS,null);
        if(key==null)throw new IllegalStateException("Chave local indisponível");
    }
    synchronized JSONObject load()throws Exception{
        String packed=prefs.getString("data",null);
        if(packed==null)return new JSONObject().put("notes",new JSONArray());
        String[] parts=packed.split(":",-1);if(parts.length!=2)throw new IllegalStateException("Dados inválidos");
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
        byte[] decrypted=cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP));
        JSONObject state=new JSONObject(new String(decrypted,StandardCharsets.UTF_8));
        if(state.optJSONArray("notes")==null)throw new IllegalStateException("Dados inválidos");
        return state;
    }
    synchronized void save(JSONObject state)throws Exception{
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key);
        byte[] data=cipher.doFinal(state.toString().getBytes(StandardCharsets.UTF_8));
        String packed=Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+":"+Base64.encodeToString(data,Base64.NO_WRAP);
        if(!prefs.edit().putString("data",packed).commit())throw new IllegalStateException("Armazenamento indisponível");
    }
}
