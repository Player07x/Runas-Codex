package dev.runas.codex.vault;

import static org.junit.Assert.*;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** O cofre no disco visto pela sincronização (1.10): listar, publicar com a versão esperada, lixeira e mesas. */
public class SyncDiskTest {
    @Rule public TemporaryFolder temp = new TemporaryFolder();

    private File file(String text) throws IOException {
        File out = temp.newFile();
        Files.write(out.toPath(), text.getBytes(StandardCharsets.UTF_8));
        return out;
    }

    private static List<String> paths(List<VaultStore.Entry> entries) {
        List<String> out = new ArrayList<>();
        for (VaultStore.Entry entry : entries) out.add(entry.path);
        return out;
    }

    @Test public void listaOsVisiveisEOsDadosDasMesasSemOutrosOcultos() throws Exception {
        File root = temp.newFolder(), journal = temp.newFolder();
        VaultStore store = new VaultStore(root);
        store.writeText("Notas/A.md", "a", null, true);
        new File(root, ".obsidian").mkdirs();
        Files.write(new File(root, ".obsidian/app.json").toPath(), "{}".getBytes(StandardCharsets.UTF_8));
        assertEquals(1, SyncDisk.list(store, journal).size());
        SyncDisk.publish(store, journal, ".runas/mesas/porto/mesa.json", file("{\"nome\":\"Porto\"}"), null);
        List<String> listed = paths(SyncDisk.list(store, journal));
        assertTrue(listed.toString(), listed.contains("Notas/A.md"));
        assertTrue(listed.toString(), listed.contains(".runas/mesas/porto/mesa.json"));
        assertFalse(listed.toString(), listed.contains(".obsidian/app.json"));
        try (InputStream in = SyncDisk.open(store, journal, ".runas/mesas/porto/mesa.json")) {
            assertEquals("{\"nome\":\"Porto\"}", new String(in.readAllBytes(), StandardCharsets.UTF_8));
        }
        assertEquals(16, SyncDisk.entry(store, journal, ".runas/mesas/porto/mesa.json").size);
    }

    @Test public void publicaSoComAVersaoEsperada() throws Exception {
        File root = temp.newFolder(), journal = temp.newFolder();
        VaultStore store = new VaultStore(root);
        VaultStore.Entry created = SyncDisk.publish(store, journal, "Notas/Nova.md", file("primeira"), null);
        assertEquals("primeira", new String(Files.readAllBytes(new File(root, "Notas/Nova.md").toPath()), StandardCharsets.UTF_8));
        // `null` só cria: já existe, recusa.
        assertThrows(IOException.class, () -> SyncDisk.publish(store, journal, "Notas/Nova.md", file("outra"), null));
        // A pessoa mexeu depois que o plano viu: recusa e o arquivo dela fica.
        Files.write(new File(root, "Notas/Nova.md").toPath(), "editada aqui".getBytes(StandardCharsets.UTF_8));
        assertThrows(IOException.class, () -> SyncDisk.publish(store, journal, "Notas/Nova.md", file("do par"), new VaultStore.Version(created.size, created.mtime)));
        assertEquals("editada aqui", new String(Files.readAllBytes(new File(root, "Notas/Nova.md").toPath()), StandardCharsets.UTF_8));
        VaultStore.Entry now = store.entry("Notas/Nova.md");
        VaultStore.Entry published = SyncDisk.publish(store, journal, "Notas/Nova.md", file("do par"), new VaultStore.Version(now.size, now.mtime));
        assertEquals(6, published.size);
        // Nada oculto fora das mesas, nada fora da área das mesas.
        for (String path : new String[] { ".obsidian/app.json", ".runas/config.json", ".runas/mesas/porto/script.js", "../fora.md" }) {
            assertThrows(path, IOException.class, () -> SyncDisk.publish(store, journal, path, file("x"), null));
        }
        // Sem temporários no cofre.
        try (java.util.stream.Stream<java.nio.file.Path> files = Files.walk(root.toPath())) {
            assertEquals(0, files.filter(path -> path.getFileName().toString().endsWith(".runas-tmp")).count());
        }
    }

    @Test public void lixeiraConfereAVersaoEAceitaAsMesas() throws Exception {
        File root = temp.newFolder(), journal = temp.newFolder();
        VaultStore store = new VaultStore(root);
        VaultStore.Entry note = SyncDisk.publish(store, journal, "Notas/Velha.md", file("velha"), null);
        assertThrows(IOException.class, () -> SyncDisk.trash(store, "Notas/Velha.md", new VaultStore.Version(note.size + 1, note.mtime)));
        assertTrue(new File(root, "Notas/Velha.md").isFile());
        assertEquals(".trash/Velha.md", SyncDisk.trash(store, "Notas/Velha.md", new VaultStore.Version(note.size, note.mtime)));
        assertFalse(new File(root, "Notas/Velha.md").exists());
        VaultStore.Entry scene = SyncDisk.publish(store, journal, ".runas/mesas/porto/cenas/abc.json", file("{}"), null);
        // Os dados das mesas vão para a lixeira do cofre, não para uma `.trash` dentro da mesa.
        assertEquals(".trash/abc.json", SyncDisk.trash(store, ".runas/mesas/porto/cenas/abc.json", new VaultStore.Version(scene.size, scene.mtime)));
        assertTrue(new File(root, ".trash/abc.json").isFile());
        assertFalse(new File(root, ".runas/mesas/.trash").exists());
        assertThrows(IOException.class, () -> SyncDisk.trash(store, ".obsidian/app.json", new VaultStore.Version(0, 0)));
    }

    @Test public void osAuxiliaresDoTomeVaoPelaAreaDelesEParaALixeiraDoCofre() throws Exception {
        File root = temp.newFolder(), journal = temp.newFolder();
        VaultStore store = new VaultStore(root);
        store.writeText("Livros/Cap.md", "---\ntome: 7f3c9a\n---\n# Cap\n", null, true);
        VaultStore.Entry aux = SyncDisk.publish(store, journal, ".runas/tome/7f3c9a.json", file("{\"formato\":1}"), null);
        assertEquals(".runas/tome/7f3c9a.json", aux.path);
        assertTrue(new File(root, ".runas/tome/7f3c9a.json").isFile());
        // Outros arquivos na pasta (de outro app) não entram na lista; as cópias de conflito entram, como no núcleo.
        Files.write(new File(root, ".runas/tome/notas.txt").toPath(), "x".getBytes(StandardCharsets.UTF_8));
        SyncDisk.publish(store, journal, ".runas/tome/7f3c9a.sync-conflict-20261210-100908-AAAAAAA.json", file("{}"), null);
        List<String> listed = paths(SyncDisk.list(store, journal));
        assertTrue(listed.toString(), listed.contains(".runas/tome/7f3c9a.json"));
        assertTrue(listed.toString(), listed.contains(".runas/tome/7f3c9a.sync-conflict-20261210-100908-AAAAAAA.json"));
        assertFalse(listed.toString(), listed.contains(".runas/tome/notas.txt"));
        try (InputStream in = SyncDisk.open(store, journal, ".runas/tome/7f3c9a.json")) {
            assertEquals("{\"formato\":1}", new String(in.readAllBytes(), StandardCharsets.UTF_8));
        }
        assertEquals(13, SyncDisk.entry(store, journal, ".runas/tome/7f3c9a.json").size);
        // Nada fora do formato do auxiliar, nem subpastas.
        for (String path : new String[] { ".runas/tome/sub/x.json", ".runas/tome/x.js", ".runas/tome/.x.json", ".runas/tome/ação.json" }) {
            assertThrows(path, IOException.class, () -> SyncDisk.publish(store, journal, path, file("x"), null));
        }
        // A versão que perde vai para a lixeira do cofre.
        assertEquals(".trash/7f3c9a.json", SyncDisk.trash(store, ".runas/tome/7f3c9a.json", new VaultStore.Version(aux.size, aux.mtime)));
        assertFalse(new File(root, ".runas/tome/7f3c9a.json").exists());
        assertEquals(".trash/7f3c9a 1.json", SyncDisk.keep(store, ".runas/tome/7f3c9a.json", file("perdeu")));
    }

    @Test public void guardaNaLixeiraSemSubstituirNada() throws Exception {
        File root = temp.newFolder();
        VaultStore store = new VaultStore(root);
        assertEquals(".trash/mesa.json", SyncDisk.keep(store, ".runas/mesas/porto/mesa.json", file("perdeu 1")));
        assertEquals(".trash/mesa 1.json", SyncDisk.keep(store, ".runas/mesas/porto/mesa.json", file("perdeu 2")));
        assertEquals("perdeu 1", new String(Files.readAllBytes(new File(root, ".trash/mesa.json").toPath()), StandardCharsets.UTF_8));
        assertEquals("perdeu 2", new String(Files.readAllBytes(new File(root, ".trash/mesa 1.json").toPath()), StandardCharsets.UTF_8));
        assertThrows(IOException.class, () -> SyncDisk.keep(store, "Notas/.oculto", file("x")));
        File[] left = new File(root, ".trash").listFiles((dir, name) -> name.endsWith(".runas-tmp"));
        assertEquals(0, left.length);
    }
}
