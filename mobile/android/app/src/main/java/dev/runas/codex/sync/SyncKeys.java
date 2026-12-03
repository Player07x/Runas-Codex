package dev.runas.codex.sync;

import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.io.IOException;
import java.math.BigInteger;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.security.spec.ECGenParameterSpec;

import javax.security.auth.x500.X500Principal;

/**
 * A identidade do aparelho (ADR 0040): chave EC P-256 que nunca sai do AndroidKeyStore e o certificado autoassinado
 * que ele gera junto. O id do aparelho é o SHA-256 desse certificado; apagar os dados do app cria outro (e é preciso
 * parear de novo). O TLS assina com a chave pelo provedor do Android (ECDSA; `NONE` é o que o Conscrypt pede).
 */
final class SyncKeys {
    private static final String ALIAS = "runas-codex-sincronizacao";
    private static final String STORE = "AndroidKeyStore";

    private SyncKeys() {}

    static synchronized SyncTls.Material load() throws IOException {
        if (Build.VERSION.SDK_INT < 29) throw new IOException("A sincronização precisa do Android 10 ou mais novo (TLS 1.3).");
        try {
            KeyStore store = KeyStore.getInstance(STORE);
            store.load(null);
            if (!store.containsAlias(ALIAS)) generate();
            PrivateKey key = (PrivateKey) store.getKey(ALIAS, null);
            Certificate certificate = store.getCertificate(ALIAS);
            if (key == null || !(certificate instanceof X509Certificate)) throw new IOException("A chave da sincronização sumiu do aparelho.");
            return new SyncTls.Material(key, (X509Certificate) certificate);
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IOException("Não deu para preparar a chave da sincronização neste aparelho.", e);
        }
    }

    private static void generate() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, STORE);
        generator.initialize(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY)
            .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_NONE, KeyProperties.DIGEST_SHA256)
            .setCertificateSubject(new X500Principal("CN=Runas-Codex"))
            .setCertificateSerialNumber(new BigInteger(63, new SecureRandom()).add(BigInteger.ONE))
            .build());
        generator.generateKeyPair();
    }
}
