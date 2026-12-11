package dev.runas.codex.vault;

import java.io.File;
import java.io.IOException;
import java.util.List;

/**
 * Áreas ocultas transportáveis: as mesas do programa e os auxiliares do Runas-Tome (ADR 0041); demais preferências e
 * arquivos de controle ficam de fora.
 */
final class VaultTransfer {
    static final String PREFIX = ".runas/mesas/";
    /** Os auxiliares do Tome: um arquivo por capítulo, direto na pasta, e as cópias de conflito deles (como no núcleo). */
    static final String TOME_PREFIX = ".runas/tome/";
    private static final java.util.regex.Pattern TOME_FILE =
        java.util.regex.Pattern.compile("\\.runas/tome/[A-Za-z0-9_-]{1,64}(\\.sync-conflict-\\d{8}-\\d{6}-[A-Za-z0-9]{1,7})?\\.json");

    static boolean acceptsTome(String path) {
        return path != null && TOME_FILE.matcher(path).matches();
    }

    static String tomeRelative(String path) throws IOException {
        if (!acceptsTome(path)) throw new VaultStore.VaultError("Caminho inválido para o auxiliar do Tome.");
        return path.substring(TOME_PREFIX.length());
    }

    /** O auxiliar que a tela do Tome lê e grava: só o do capítulo, nunca uma cópia de conflito (a sincronização as funde). */
    static String tomeAuxRelative(String path) throws IOException {
        if (path != null && path.contains(".sync-conflict-")) throw new VaultStore.VaultError("Caminho inválido para o auxiliar do Tome.");
        return tomeRelative(path);
    }

    /** O texto do auxiliar e a versão dele, ou null se ele (ou a pasta `.runas/tome`) não existe. Ler não cria a pasta. */
    static Object[] readTomeAux(VaultFs store, File journal, String path) throws IOException {
        String relative = tomeAuxRelative(path);
        VaultFs area = tome(store, journal, false);
        if (area == null) return null;
        String text = area.readTexts(java.util.Collections.singletonList(relative)).get(relative);
        if (text == null) return null;
        VaultStore.Entry entry = area.entry(relative);
        return new Object[] { text, new VaultStore.Entry(path, entry.size, entry.mtime, entry.uri) };
    }

    /** Grava o auxiliar com a versão lida (`createOnly` só cria), como as notas. */
    static VaultStore.Entry writeTomeAux(VaultFs store, File journal, String path, String content, VaultStore.Version expected, boolean createOnly) throws IOException {
        String relative = tomeAuxRelative(path);
        if (!createOnly && (expected == null || expected.size < 0 || !Double.isFinite(expected.mtime) || expected.mtime <= 0)) throw new VaultStore.VaultError("A versão lida é obrigatória para gravar o auxiliar do Tome.");
        VaultStore.Entry entry = tome(store, journal, true).writeText(relative, content, expected, createOnly);
        return new VaultStore.Entry(path, entry.size, entry.mtime, entry.uri);
    }
    private static final java.util.regex.Pattern LIBRARY_ITEM =
        java.util.regex.Pattern.compile("\\.runas/mesas/biblioteca/cenas/[A-Za-z0-9_-]{1,64}\\.json");

    static boolean isLibraryItem(String path) {
        return path != null && LIBRARY_ITEM.matcher(path).matches();
    }

    static String relative(String path) throws IOException {
        if (path == null || !path.startsWith(PREFIX) || path.indexOf('\\') >= 0) throw new VaultStore.VaultError("Caminho inválido para os dados da mesa.");
        String value = path.substring(PREFIX.length());
        List<String> parts = VaultStore.split(value);
        if (parts.size() < 2 || !String.join("/", parts).equals(value)) throw new VaultStore.VaultError("Caminho inválido para os dados da mesa.");
        for (String part : parts) if (part.startsWith(".") || part.indexOf('\0') >= 0) throw new VaultStore.VaultError("Caminho oculto inválido para a mesa.");
        String rest = value.substring(value.indexOf('/') + 1);
        if (!rest.equals("mesa.json") && !rest.equals("outros.json") && !rest.matches("cenas/[^/]+\\.json") && !rest.matches("assets/(maps|tokens|tiles|audio)/[^/]+")) throw new VaultStore.VaultError("Arquivo interno não autorizado para importar a mesa.");
        return value;
    }
    static boolean accepts(String path) {
        try { relative(path); return true; } catch (IOException e) { return false; }
    }
    static VaultFs worlds(VaultFs store, File journal, boolean create) throws IOException {
        return area(store, journal, "mesas", create);
    }
    /** A pasta dos auxiliares do Tome (`.runas/tome`) como subcofre, como a das mesas. */
    static VaultFs tome(VaultFs store, File journal, boolean create) throws IOException {
        return area(store, journal, "tome", create);
    }
    private static VaultFs area(VaultFs store, File journal, String name, boolean create) throws IOException {
        if (store instanceof DocumentVaultStore) return ((DocumentVaultStore) store).area(journal, name, create);
        if (!(store instanceof VaultStore)) throw new VaultStore.VaultError("Modo de cofre sem suporte à pasta .runas/" + name + ".");
        File root = ((VaultStore) store).root().getCanonicalFile(), folder = root;
        for (String part : new String[] { ".runas", name }) {
            folder = new File(folder, part);
            if (!folder.exists()) {
                if (!create) return null;
                if (!folder.mkdir() && !folder.isDirectory()) throw new VaultStore.VaultError("Não deu para criar a pasta .runas/" + name + ".");
            }
            if (!folder.isDirectory() || !folder.getCanonicalFile().equals(folder.getAbsoluteFile()) || !folder.getCanonicalPath().startsWith(root.getPath() + File.separator)) {
                throw new VaultStore.VaultError("A pasta .runas/" + name + " não pode ser um link simbólico, arquivo ou caminho fora do cofre.");
            }
        }
        return new VaultStore(folder);
    }
}
