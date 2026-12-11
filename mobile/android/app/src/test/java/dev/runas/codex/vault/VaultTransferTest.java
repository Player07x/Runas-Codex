package dev.runas.codex.vault;

import static org.junit.Assert.*;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class VaultTransferTest {
    @Rule public TemporaryFolder temporary = new TemporaryFolder();
    @Test public void leituraNaoCriaPastasInternas() throws Exception {
        VaultStore store = new VaultStore(temporary.newFolder());
        assertNull(VaultTransfer.worlds(store, temporary.newFolder(), false));
        assertEquals(0, store.root().list().length);
    }
    @Test public void escreveSomenteNoSubcofreComVersaoEsperada() throws Exception {
        VaultStore root = new VaultStore(temporary.newFolder());
        VaultFs worlds = VaultTransfer.worlds(root, temporary.newFolder(), true);
        String relative = VaultTransfer.relative(".runas/mesas/porto/mesa.json");
        VaultStore.Entry first = worlds.writeBinary(relative, "original".getBytes(StandardCharsets.UTF_8), null, true);
        assertThrows(java.io.IOException.class, () -> worlds.writeBinary(relative, new byte[] {1}, null, true));
        VaultStore.Entry equal = worlds.writeBinary(relative, "original".getBytes(StandardCharsets.UTF_8), new VaultStore.Version(first.size, first.mtime), false);
        assertEquals(first.mtime, equal.mtime, 0);
        Files.write(new File(root.root(), ".runas/mesas/porto/mesa.json").toPath(), "externo maior".getBytes(StandardCharsets.UTF_8));
        assertThrows(java.io.IOException.class, () -> worlds.writeBinary(relative, new byte[] {1}, new VaultStore.Version(first.size, first.mtime), false));
    }
    @Test public void recusaCaminhosOcultosOuForaDaAreaDeMesas() {
        for (String path : new String[] { ".obsidian/app.json", ".runas/senhas.json", ".runas/mesas/p/../fora.json", ".runas/mesas/p/.oculto", ".runas/mesas/p/arquivo.js" }) {
            assertFalse(path, VaultTransfer.accepts(path));
        }
        assertTrue(VaultTransfer.accepts(".runas/mesas/porto/mesa.json"));
        assertTrue(VaultTransfer.accepts(".runas/mesas/porto/assets/maps/mapa.png"));
    }
    @Test public void auxiliarDoTomeLidoEGravadoComVersaoEsperada() throws Exception {
        VaultStore root = new VaultStore(temporary.newFolder());
        File journal = temporary.newFolder();
        String path = ".runas/tome/abc123DEF456.json";
        assertNull(VaultTransfer.readTomeAux(root, journal, path));
        assertFalse(new File(root.root(), ".runas").exists());
        VaultStore.Entry first = VaultTransfer.writeTomeAux(root, journal, path, "{\"v\":1}", null, true);
        assertEquals(path, first.path);
        assertThrows(java.io.IOException.class, () -> VaultTransfer.writeTomeAux(root, journal, path, "{}", null, true));
        assertThrows(java.io.IOException.class, () -> VaultTransfer.writeTomeAux(root, journal, path, "{}", null, false));
        Object[] read = VaultTransfer.readTomeAux(root, journal, path);
        assertEquals("{\"v\":1}", read[0]);
        VaultStore.Entry second = VaultTransfer.writeTomeAux(root, journal, path, "{\"v\":2}", new VaultStore.Version(first.size, first.mtime), false);
        Files.write(new File(root.root(), path).toPath(), "externo maior que antes".getBytes(StandardCharsets.UTF_8));
        assertThrows(java.io.IOException.class, () -> VaultTransfer.writeTomeAux(root, journal, path, "{}", new VaultStore.Version(second.size, second.mtime), false));
        for (String bad : new String[] { ".runas/tome/abc.sync-conflict-20261211-101010-ABCDEFG.json", ".runas/tome/sub/abc.json", ".runas/mesas/porto/mesa.json", "Livros/abc.json" }) {
            assertThrows(bad, java.io.IOException.class, () -> VaultTransfer.writeTomeAux(root, journal, bad, "{}", null, true));
        }
    }
    @Test public void recusaLinkNaPastaInternaSemCriarArquivosForaDoCofre() throws Exception {
        File root = temporary.newFolder(), outside = temporary.newFolder();
        Files.createSymbolicLink(new File(root, ".runas").toPath(), outside.toPath());
        assertThrows(java.io.IOException.class, () -> VaultTransfer.worlds(new VaultStore(root), temporary.newFolder(), true));
        assertEquals(0, outside.list().length);
    }
}
