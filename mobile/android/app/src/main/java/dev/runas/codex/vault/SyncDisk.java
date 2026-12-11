package dev.runas.codex.vault;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * O cofre visto pela sincronização (1.10, ADR 0040), no disco ou no SAF. Os caminhos do núcleo são os do cofre; os
 * dados das mesas (`.runas/mesas/…`) e os auxiliares do Runas-Tome (`.runas/tome/…`, ADR 0041) vão pelas áreas
 * confinadas de `VaultTransfer`, como na importação do pacote. Publicar reaproveita `writeBinaryFromFile` (versão
 * esperada, temporário, fsync e troca) sem mudar a gravação segura.
 */
public final class SyncDisk {
    private SyncDisk() {}

    private static boolean world(String path) { return path != null && path.startsWith(VaultTransfer.PREFIX); }
    private static boolean tome(String path) { return path != null && path.startsWith(VaultTransfer.TOME_PREFIX); }

    private static VaultStore.Entry prefixed(String prefix, VaultStore.Entry entry) {
        return new VaultStore.Entry(prefix + entry.path, entry.size, entry.mtime, entry.uri);
    }

    /** A área de um caminho interno (mesas ou Tome); null se ela ainda não existe e `create` é falso. */
    private static VaultFs area(VaultFs store, File journal, String path, boolean create) throws IOException {
        return tome(path) ? VaultTransfer.tome(store, journal, create) : VaultTransfer.worlds(store, journal, create);
    }

    private static String relative(String path) throws IOException {
        return tome(path) ? VaultTransfer.tomeRelative(path) : VaultTransfer.relative(path);
    }

    /** Arquivos visíveis, os dados das mesas e os auxiliares do Tome (o núcleo escolhe o que viaja). */
    public static List<VaultStore.Entry> list(VaultFs store, File journal) throws IOException {
        List<VaultStore.Entry> out = new ArrayList<>(store.list("", false));
        VaultFs worlds = VaultTransfer.worlds(store, journal, false);
        if (worlds != null) for (VaultStore.Entry entry : worlds.list("", false)) out.add(prefixed(VaultTransfer.PREFIX, entry));
        VaultFs tome = VaultTransfer.tome(store, journal, false);
        if (tome != null) for (VaultStore.Entry entry : tome.list("", false)) {
            VaultStore.Entry full = prefixed(VaultTransfer.TOME_PREFIX, entry);
            if (VaultTransfer.acceptsTome(full.path)) out.add(full);
        }
        return out;
    }

    public static VaultStore.Entry entry(VaultFs store, File journal, String path) throws IOException {
        if (!world(path) && !tome(path)) { VaultStore.checkSyncPath(path); return store.entry(path); }
        String relative = relative(path);
        VaultFs area = area(store, journal, path, false);
        if (area == null) throw new VaultStore.VaultError("Arquivo não encontrado no cofre: " + path);
        VaultStore.Entry entry = area.entry(relative);
        return new VaultStore.Entry(path, entry.size, entry.mtime, entry.uri);
    }

    public static InputStream open(VaultFs store, File journal, String path) throws IOException {
        if (!world(path) && !tome(path)) { VaultStore.checkSyncPath(path); return store.openBinary(path); }
        String relative = relative(path);
        VaultFs area = area(store, journal, path, false);
        if (area == null) throw new VaultStore.VaultError("Arquivo não encontrado no cofre: " + path);
        return area.openBinary(relative);
    }

    /**
     * Publica no cofre um arquivo baixado (ou copiado) e já conferido pelo SHA-256, com a versão esperada: `null` só
     * cria. Se o arquivo mudou neste aparelho depois que o plano o viu, recusa (vira conflito na rodada seguinte).
     */
    public static VaultStore.Entry publish(VaultFs store, File journal, String path, File verified, VaultStore.Version expected) throws IOException {
        if (!world(path) && !tome(path)) {
            VaultStore.checkSyncPath(path);
            return store.writeBinaryFromFile(path, verified, expected, expected == null);
        }
        String relative = relative(path);
        VaultFs area = area(store, journal, path, true);
        return prefixed(tome(path) ? VaultTransfer.TOME_PREFIX : VaultTransfer.PREFIX, area.writeBinaryFromFile(relative, verified, expected, expected == null));
    }

    /** Para a `.trash` do cofre, se o arquivo ainda está como o plano viu (aceita os dados das mesas e do Tome). */
    public static String trash(VaultFs store, String path, VaultStore.Version expected) throws IOException {
        if (store instanceof VaultStore) return ((VaultStore) store).trashIfUnchanged(path, expected);
        if (store instanceof DocumentVaultStore) return ((DocumentVaultStore) store).trashIfUnchanged(path, expected);
        throw new VaultStore.VaultError("Modo de cofre sem suporte à sincronização.");
    }

    /** Guarda direto na `.trash` um arquivo conferido (a versão que perdeu um conflito nas mesas ou num auxiliar). */
    public static String keep(VaultFs store, String path, File verified) throws IOException {
        String name = path.substring(path.lastIndexOf('/') + 1);
        if (store instanceof VaultStore) return ((VaultStore) store).keepInTrash(name, verified);
        if (store instanceof DocumentVaultStore) return ((DocumentVaultStore) store).keepInTrash(name, verified);
        throw new VaultStore.VaultError("Modo de cofre sem suporte à sincronização.");
    }
}
