package dev.runas.codex.sync;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.UUID;

/**
 * Estado da sincronização fora do cofre, na pasta privada do app: `device/` (pares, nome) vale para o aparelho;
 * `vault/<SHA-256 do cofre>/` (índice, pasta sincronizada) é de cada cofre aberto. Nada disso viaja nem aparece no
 * Obsidian (regra 5).
 */
final class SyncState {
    private static final long MAX = 256L * 1024 * 1024;
    private final File base;

    SyncState(File base) { this.base = base; }

    private File file(String scope, String vault, String name) throws IOException {
        if (name == null || !name.matches("[0-9A-Za-z_-]{1,40}")) throw new IOException("Nome de estado inválido.");
        if ("device".equals(scope)) return new File(new File(base, "device"), name + ".json");
        if (!"vault".equals(scope)) throw new IOException("Escopo de estado inválido.");
        if (vault == null) throw new IOException("Nenhum cofre aberto. Escolha a pasta em Configurações.");
        return new File(new File(new File(base, "vault"), digest(vault)), name + ".json");
    }

    static String digest(String text) {
        try {
            StringBuilder out = new StringBuilder(64);
            for (byte b : MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8))) out.append(String.format(Locale.ROOT, "%02x", b & 255));
            return out.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    synchronized String load(String scope, String vault, String name) throws IOException {
        File file = file(scope, vault, name);
        if (!file.isFile()) return null;
        if (file.length() > MAX) throw new IOException("Estado da sincronização grande demais.");
        return new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
    }

    /** Temporário, fsync e troca: um índice pela metade nunca fica no lugar do anterior. */
    synchronized void save(String scope, String vault, String name, String text) throws IOException {
        File file = file(scope, vault, name), folder = file.getParentFile();
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX) throw new IOException("Estado da sincronização grande demais.");
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("Não deu para guardar o estado da sincronização.");
        File temp = new File(folder, "." + name + "." + UUID.randomUUID() + ".tmp");
        try {
            try (FileOutputStream out = new FileOutputStream(temp)) {
                out.write(bytes);
                out.getFD().sync();
            }
            if (!temp.renameTo(file)) throw new IOException("Não deu para guardar o estado da sincronização.");
        } finally {
            if (temp.exists()) temp.delete();
        }
    }
}
