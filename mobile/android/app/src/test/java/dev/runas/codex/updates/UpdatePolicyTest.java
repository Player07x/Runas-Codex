package dev.runas.codex.updates;
import static org.junit.Assert.*;
import org.junit.Test;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

public class UpdatePolicyTest {
    @Test public void recusaOrigemRedirecionamentosEEnderecosArbitrarios() {
        String base = UpdatePolicy.DOWNLOAD + "v0.1.0-beta.14/Runas-Codex-0.1.0-beta.14-android.apk";
        assertTrue(UpdatePolicy.trustedDownload(base));
        for (String url : new String[] {"http://github.com/Player07x/Runas-Codex/releases/download/x/a", base+"?token=x",base+"#parte", base.replace("github.com","github.com.evil.test"), base.replace("github.com","user@github.com"), base.replace("beta.14/", "beta.14/../"), base.replace("beta.14/", "beta.14/%2f"), "file:///tmp/apk"}) assertFalse(url, UpdatePolicy.trustedDownload(url));
        assertTrue(UpdatePolicy.trustedRedirect("https://release-assets.githubusercontent.com/asset?sig=abc"));
        assertFalse(UpdatePolicy.trustedRedirect("https://exemplo.test/apk"));
        assertFalse(UpdatePolicy.trustedRedirect("http://objects.githubusercontent.com/apk"));
    }
    @Test public void semAApiLeATagSoDeUmaPaginaDeVersaoDesteRepositorio() throws Exception {
        assertEquals("v1.10.0", UpdatePolicy.latestTag(UpdatePolicy.TAG_PAGE + "v1.10.0", UpdatePolicy.TAG_PAGE));
        assertEquals("v1.11.0-beta.1", UpdatePolicy.latestTag(UpdatePolicy.TAG_PAGE + "v1.11.0-beta.1", UpdatePolicy.TAG_PAGE));
        for (String location : new String[] {null, "https://github.com/Player07x/Runas-Codex/releases", "https://github.com/outro/Runas-Codex/releases/tag/v9.9.9", "https://github.com.evil.test/Player07x/Runas-Codex/releases/tag/v9.9.9", UpdatePolicy.TAG_PAGE + "v1.10.0/../x", UpdatePolicy.TAG_PAGE + "v1.10.0?x=1", UpdatePolicy.TAG_PAGE + "nao-e-versao"})
            assertThrows(String.valueOf(location), IOException.class, () -> UpdatePolicy.latestTag(location, UpdatePolicy.TAG_PAGE));
    }
    @Test public void semAApiOsAnexosSaoOsArquivosComSoma() {
        String hash = new String(new char[64]).replace('\0','a');
        String sums = hash + "  Runas-Codex-1.10.0-android.apk\r\n" + hash + " *Runas-Codex-Setup-1.10.0.exe\n" + hash + "  ../fora.apk\n" + hash + "  ..\nlinha qualquer\n";
        assertEquals(java.util.Arrays.asList("Runas-Codex-1.10.0-android.apk", "Runas-Codex-Setup-1.10.0.exe", "SHA256SUMS.txt"), UpdatePolicy.sumNames(sums));
        assertEquals(java.util.Collections.singletonList("SHA256SUMS.txt"), UpdatePolicy.sumNames(""));
    }
    @Test public void exigeUmaSomaExataDoArquivoEscolhido() throws Exception {
        String hash = new String(new char[64]).replace('\0','a');
        assertEquals(hash, UpdatePolicy.checksum(hash+" *arquivo.apk\r\n", "arquivo.apk"));
        assertThrows(IOException.class, () -> UpdatePolicy.checksum(hash+"  outro.apk", "arquivo.apk"));
        assertThrows(IOException.class, () -> UpdatePolicy.checksum(hash+"  a.apk\n"+hash+"  a.apk", "a.apk"));
    }
    @Test public void medeOsBytesERecusaDownloadsIncompletosOuMaioresQueAPrevia() throws Exception {
        byte[] bytes = "abc".getBytes(StandardCharsets.UTF_8); ByteArrayOutputStream output = new ByteArrayOutputStream();
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", UpdatePolicy.copy(new ByteArrayInputStream(bytes), output, 3, (received,total)->{}));
        assertArrayEquals(bytes, output.toByteArray());
        for (long size : new long[] {0,2,4,UpdatePolicy.MAX_APK+1}) assertThrows(IOException.class, () -> UpdatePolicy.copy(new ByteArrayInputStream(bytes), new ByteArrayOutputStream(), size, (r,t)->{}));
    }
    @Test public void comparaAplicativoVersaoEAssinaturaSemAceitarArquivoIncompativel() throws Exception {
        String[] signers={"certificado"};
        UpdatePolicy.identity("app","app",100,101,"beta.14","beta.14",signers,signers);
        assertThrows(IOException.class, () -> UpdatePolicy.identity("app","outro",100,101,"14","14",signers,signers));
        assertThrows(IOException.class, () -> UpdatePolicy.identity("app","app",100,100,"14","14",signers,signers));
        assertThrows(IOException.class, () -> UpdatePolicy.identity("app","app",100,101,"14","15",signers,signers));
        assertThrows(IOException.class, () -> UpdatePolicy.identity("app","app",100,101,"14","14",signers,new String[]{"outra"}));
        assertThrows(IOException.class, () -> UpdatePolicy.identity("app","app",100,101,"14","14",new String[0],new String[0]));
    }
}
