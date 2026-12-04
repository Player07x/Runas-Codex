package dev.runas.codex.sync;

import java.net.Socket;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.Principal;
import java.security.PrivateKey;
import java.security.cert.Certificate;
import java.security.cert.CertificateEncodingException;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Locale;

import javax.net.ssl.KeyManager;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLEngine;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509ExtendedKeyManager;
import javax.net.ssl.X509ExtendedTrustManager;

/**
 * TLS 1.3 mútuo com a impressão digital fixada (ADR 0040). Não há autoridade certificadora: cada aparelho tem um
 * certificado próprio e o id dele é o SHA-256 do certificado. O servidor aceita qualquer certificado e diz ao núcleo
 * qual chegou (o núcleo recusa quem não está pareado); o cliente só fecha a conexão com o aparelho que pediu.
 */
final class SyncTls {
    static final String[] PROTOCOLS = { "TLSv1.3" };
    private static final String ALIAS = "runas-codex";
    /** Marca da sonda no `Trust` (nunca é uma impressão digital: tem 1 caractere). */
    private static final String ANY_SERVER = "*";

    private SyncTls() {}

    /** A chave e o certificado deste aparelho (no Android, do AndroidKeyStore; nos testes, gerados na hora). */
    static final class Material {
        final PrivateKey key;
        final X509Certificate[] chain;
        final String device;
        Material(PrivateKey key, X509Certificate certificate) throws CertificateEncodingException {
            this.key = key;
            this.chain = new X509Certificate[] { certificate };
            this.device = fingerprint(certificate);
        }
    }

    static String fingerprint(Certificate certificate) throws CertificateEncodingException {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded());
            StringBuilder out = new StringBuilder(64);
            for (byte b : digest) out.append(String.format(Locale.ROOT, "%02x", b & 255));
            return out.toString();
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Contexto do servidor: pede o certificado do outro lado e aceita qualquer um (quem decide é o núcleo). */
    static SSLContext server(Material material) throws GeneralSecurityException {
        return context(material, new Trust(null));
    }

    /** Contexto do cliente para falar com `device`: o certificado do servidor precisa ter essa impressão digital. */
    static SSLContext client(Material material, String device) throws GeneralSecurityException {
        return context(material, new Trust(device));
    }

    /**
     * U130: contexto da sonda, que aceita o certificado de qualquer servidor para ler a impressão digital dele. Só serve
     * a `SyncClient.probe`, que fecha a conexão sem mandar nenhum pedido; as mensagens usam sempre `client`.
     */
    static SSLContext probe(Material material) throws GeneralSecurityException {
        return context(material, new Trust(ANY_SERVER));
    }

    private static SSLContext context(Material material, X509ExtendedTrustManager trust) throws GeneralSecurityException {
        SSLContext context = SSLContext.getInstance("TLSv1.3");
        context.init(new KeyManager[] { new Keys(material) }, new TrustManager[] { trust }, null);
        return context;
    }

    /** Só TLS 1.3 em cada conexão. */
    static void restrict(SSLSocket socket) {
        socket.setEnabledProtocols(PROTOCOLS);
    }

    /** Impressão digital do certificado que o outro lado apresentou. */
    static String peer(SSLSocket socket) throws java.io.IOException {
        Certificate[] chain = socket.getSession().getPeerCertificates();
        if (chain == null || chain.length == 0) throw new javax.net.ssl.SSLPeerUnverifiedException("Sem certificado do outro aparelho.");
        try { return fingerprint(chain[0]); } catch (CertificateEncodingException e) { throw new javax.net.ssl.SSLPeerUnverifiedException("Certificado ilegível."); }
    }

    private static final class Keys extends X509ExtendedKeyManager {
        private final Material material;
        Keys(Material material) { this.material = material; }
        @Override public String[] getClientAliases(String keyType, Principal[] issuers) { return new String[] { ALIAS }; }
        @Override public String chooseClientAlias(String[] keyType, Principal[] issuers, Socket socket) { return ALIAS; }
        @Override public String[] getServerAliases(String keyType, Principal[] issuers) { return new String[] { ALIAS }; }
        @Override public String chooseServerAlias(String keyType, Principal[] issuers, Socket socket) { return ALIAS; }
        @Override public String chooseEngineClientAlias(String[] keyType, Principal[] issuers, SSLEngine engine) { return ALIAS; }
        @Override public String chooseEngineServerAlias(String keyType, Principal[] issuers, SSLEngine engine) { return ALIAS; }
        @Override public X509Certificate[] getCertificateChain(String alias) { return ALIAS.equals(alias) ? material.chain.clone() : null; }
        @Override public PrivateKey getPrivateKey(String alias) { return ALIAS.equals(alias) ? material.key : null; }
    }

    /** `pinned == null`: servidor (aceita qualquer cliente com certificado). Senão: cliente fixado no aparelho. */
    private static final class Trust extends X509ExtendedTrustManager {
        private final String pinned;
        Trust(String pinned) { this.pinned = pinned; }

        private void client(X509Certificate[] chain) throws CertificateException {
            if (chain == null || chain.length == 0) throw new CertificateException("Sem certificado do outro aparelho.");
        }

        private void server(X509Certificate[] chain) throws CertificateException {
            if (pinned == null) throw new CertificateException("Este contexto só serve de servidor.");
            if (ANY_SERVER.equals(pinned) && chain != null && chain.length > 0) return;
            if (chain == null || chain.length == 0 || !pinned.equals(fingerprint(chain[0]))) {
                throw new CertificateException("O certificado do outro aparelho não confere com o pareado.");
            }
        }

        @Override public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException { client(chain); }
        @Override public void checkClientTrusted(X509Certificate[] chain, String authType, Socket socket) throws CertificateException { client(chain); }
        @Override public void checkClientTrusted(X509Certificate[] chain, String authType, SSLEngine engine) throws CertificateException { client(chain); }
        @Override public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException { server(chain); }
        @Override public void checkServerTrusted(X509Certificate[] chain, String authType, Socket socket) throws CertificateException { server(chain); }
        @Override public void checkServerTrusted(X509Certificate[] chain, String authType, SSLEngine engine) throws CertificateException { server(chain); }
        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }
}
