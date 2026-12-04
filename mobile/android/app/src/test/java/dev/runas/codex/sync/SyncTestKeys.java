package dev.runas.codex.sync;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.spec.ECGenParameterSpec;

/**
 * Aparelhos de teste: chave EC P-256 e certificado autoassinado em ECDSA-SHA256, como o AndroidKeyStore gera no
 * celular. O DER é montado aqui para os testes não dependerem de biblioteca nem de classe interna do JDK.
 */
final class SyncTestKeys {
    private static final byte[] ECDSA_SHA256 = { 0x06, 0x08, 0x2a, (byte) 0x86, 0x48, (byte) 0xce, 0x3d, 0x04, 0x03, 0x02 };
    private static final byte[] COMMON_NAME = { 0x06, 0x03, 0x55, 0x04, 0x03 };

    private SyncTestKeys() {}

    static SyncTls.Material device(String name) throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair pair = generator.generateKeyPair();
        byte[] algorithm = der(0x30, ECDSA_SHA256);
        byte[] subject = der(0x30, der(0x31, der(0x30, COMMON_NAME, der(0x0c, name.getBytes(StandardCharsets.UTF_8)))));
        byte[] validity = der(0x30, der(0x17, "250101000000Z".getBytes(StandardCharsets.US_ASCII)), der(0x18, "20991231235959Z".getBytes(StandardCharsets.US_ASCII)));
        byte[] tbs = der(0x30,
            der(0xa0, der(0x02, new byte[] { 2 })),
            der(0x02, new BigInteger(63, new java.security.SecureRandom()).add(BigInteger.ONE).toByteArray()),
            algorithm, subject, validity, subject,
            pair.getPublic().getEncoded());
        Signature signer = Signature.getInstance("SHA256withECDSA");
        signer.initSign(pair.getPrivate());
        signer.update(tbs);
        byte[] signature = signer.sign();
        byte[] bits = new byte[signature.length + 1];
        System.arraycopy(signature, 0, bits, 1, signature.length);
        byte[] certificate = der(0x30, tbs, algorithm, der(0x03, bits));
        X509Certificate parsed = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(certificate));
        return new SyncTls.Material(pair.getPrivate(), parsed);
    }

    private static byte[] der(int tag, byte[]... parts) {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        for (byte[] part : parts) body.write(part, 0, part.length);
        int length = body.size();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(tag);
        if (length < 128) out.write(length);
        else if (length < 256) { out.write(0x81); out.write(length); }
        else { out.write(0x82); out.write(length >> 8); out.write(length & 255); }
        byte[] bytes = body.toByteArray();
        out.write(bytes, 0, bytes.length);
        return out.toByteArray();
    }
}
