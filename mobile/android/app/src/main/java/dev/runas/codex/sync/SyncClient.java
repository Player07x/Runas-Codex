package dev.runas.codex.sync;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.InetSocketAddress;
import java.net.NoRouteToHostException;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLSocket;

/**
 * Cliente HTTPS da sincronização: mensagens JSON e downloads para um `.parcial` fora do cofre, retomados com `Range`
 * se a conexão cair e conferidos pelo tamanho e pelo SHA-256. Cada conexão só fecha com o aparelho pedido
 * (impressão digital fixada); as conexões ociosas são reaproveitadas por alguns segundos, para uma rodada com
 * milhares de arquivos não fazer milhares de apresentações TLS.
 */
final class SyncClient {
    static final int CONNECT_MS = 5_000, HANDSHAKE_MS = 15_000;
    /** O primeiro `/records` pode esperar o outro aparelho varrer um cofre grande. */
    static final int MESSAGE_MS = 5 * 60_000;
    static final int FILE_MS = 60_000;
    private static final long KEEP_IDLE_MS = 20_000;
    private static final int KEEP_PER_PEER = 2, ATTEMPTS = 4;
    private static final Pattern CONTENT_RANGE = Pattern.compile("^bytes (\\d+)-(\\d+)/(\\d+|\\*)$");

    /** Resposta de erro do outro aparelho (o JS traduz com `syncErrorMessage`). */
    static final class RemoteError extends IOException {
        final int status;
        final String body;
        RemoteError(int status, String body) { super("O outro aparelho respondeu com erro (" + status + ")."); this.status = status; this.body = body; }
    }

    /**
     * U130: o que a sonda achou: a impressão digital de quem está no endereço (`device`), ou por que não conectou
     * (`failure`, um dos motivos de `ConnectFailure` em `app/src/core/sync/shell.ts`).
     */
    static final class Probe {
        final String device, failure, detail;
        private Probe(String device, String failure, String detail) { this.device = device; this.failure = failure; this.detail = detail; }
        static Probe found(String device) { return new Probe(device, null, null); }
        static Probe failed(String failure, String detail) { return new Probe(null, failure, detail); }
    }

    static final class Response {
        final int status;
        final String body;
        Response(int status, String body) { this.status = status; this.body = body; }
    }

    private static final class Connection {
        final String key;
        final SSLSocket socket;
        final InputStream in;
        final OutputStream out;
        long idleSince;
        boolean reused;
        Connection(String key, SSLSocket socket) throws IOException {
            this.key = key;
            this.socket = socket;
            this.in = new BufferedInputStream(socket.getInputStream(), 64 * 1024);
            this.out = new BufferedOutputStream(socket.getOutputStream(), 16 * 1024);
        }
        void close() { try { socket.close(); } catch (IOException ignored) { /* já fechada */ } }
    }

    private final SyncTls.Material material;
    private final SyncActivity activity;
    private final Map<String, SSLContext> contexts = new HashMap<>();
    private final Map<String, ArrayDeque<Connection>> idle = new HashMap<>();
    private final Map<String, Object> locks = new HashMap<>();

    SyncClient(SyncTls.Material material, SyncActivity activity) {
        this.material = material;
        this.activity = activity;
    }

    // ---------- Conexões ----------

    private synchronized SSLContext context(String device) throws IOException {
        if (!device.matches("[0-9a-f]{64}")) throw new IOException("Aparelho inválido.");
        SSLContext context = contexts.get(device);
        if (context == null) {
            try { context = SyncTls.client(material, device); } catch (GeneralSecurityException e) { throw new IOException("Não deu para preparar a conexão segura.", e); }
            contexts.put(device, context);
        }
        return context;
    }

    private Connection connect(String device, String address) throws IOException {
        String key = device + "@" + address;
        synchronized (this) {
            ArrayDeque<Connection> queue = idle.get(key);
            while (queue != null && !queue.isEmpty()) {
                Connection connection = queue.pollLast();
                if (System.currentTimeMillis() - connection.idleSince < KEEP_IDLE_MS && !connection.socket.isClosed()) {
                    connection.reused = true;
                    return connection;
                }
                connection.close();
            }
        }
        InetSocketAddress target = SyncAddresses.parse(address);
        Socket raw = new Socket();
        try {
            raw.connect(target, CONNECT_MS);
            SSLSocket socket = (SSLSocket) context(device).getSocketFactory().createSocket(raw, target.getAddress().getHostAddress(), target.getPort(), true);
            SyncTls.restrict(socket);
            socket.setUseClientMode(true);
            socket.setSoTimeout(HANDSHAKE_MS);
            socket.startHandshake();
            // O TrustManager já recusou outro certificado; confere de novo, por garantia.
            if (!device.equals(SyncTls.peer(socket))) { socket.close(); throw new IOException("O certificado do outro aparelho não confere com o pareado."); }
            return new Connection(key, socket);
        } catch (IOException e) {
            try { raw.close(); } catch (IOException ignored) { /* nada a fechar */ }
            throw e;
        }
    }

    private SSLContext probeContext;

    private synchronized SSLContext probeContext() throws IOException {
        if (probeContext == null) {
            try { probeContext = SyncTls.probe(material); } catch (GeneralSecurityException e) { throw new IOException("Não deu para preparar a conexão segura.", e); }
        }
        return probeContext;
    }

    /**
     * U130: abre a conexão TLS 1.3 com `address` só para ler a impressão digital do certificado do outro lado e fecha,
     * sem mandar nenhum pedido e sem fixar nada (“Testar conexão” compara com o par; parear digitando o endereço
     * autentica pelo código de 6 dígitos). O prazo de conectar vale para o TCP e, de novo, para o TLS. Nunca lança.
     */
    Probe probe(String address) {
        InetSocketAddress target;
        try { target = SyncAddresses.parse(address); } catch (IOException e) { return Probe.failed("address", null); }
        Socket raw = new Socket();
        boolean connected = false;
        try {
            raw.connect(target, CONNECT_MS);
            connected = true;
            try (SSLSocket socket = (SSLSocket) probeContext().getSocketFactory().createSocket(raw, target.getAddress().getHostAddress(), target.getPort(), true)) {
                SyncTls.restrict(socket);
                socket.setUseClientMode(true);
                socket.setSoTimeout(CONNECT_MS);
                socket.startHandshake();
                return Probe.found(SyncTls.peer(socket));
            }
        } catch (SocketTimeoutException e) {
            // TCP aberto e TLS mudo: outro programa na porta.
            return Probe.failed(connected ? "tls" : "timeout", null);
        } catch (NoRouteToHostException e) {
            return Probe.failed("unreachable", null);
        } catch (ConnectException e) {
            String text = String.valueOf(e.getMessage());
            if (text.contains("ENETUNREACH") || text.contains("EHOSTUNREACH") || text.contains("unreachable")) return Probe.failed("unreachable", null);
            if (text.contains("ETIMEDOUT") || text.contains("timed out")) return Probe.failed("timeout", null);
            return Probe.failed("refused", null);
        } catch (SSLException e) {
            // O outro lado fechou no meio do handshake (recusou este endereço) ou não fala TLS.
            boolean closed = e.getCause() instanceof EOFException || String.valueOf(e.getMessage()).contains("terminated");
            return Probe.failed(closed ? "closed" : "tls", null);
        } catch (IOException e) {
            return Probe.failed(connected ? "closed" : "network", e.getClass().getSimpleName());
        } finally {
            try { raw.close(); } catch (IOException ignored) { /* já fechada */ }
        }
    }

    private synchronized void release(Connection connection, boolean reusable) {
        if (!reusable) { connection.close(); return; }
        connection.idleSince = System.currentTimeMillis();
        connection.reused = false;
        ArrayDeque<Connection> queue = idle.computeIfAbsent(connection.key, key -> new ArrayDeque<>());
        while (queue.size() >= KEEP_PER_PEER) queue.pollFirst().close();
        queue.addLast(connection);
    }

    synchronized void close() {
        for (ArrayDeque<Connection> queue : idle.values()) for (Connection connection : queue) connection.close();
        idle.clear();
    }

    // ---------- Mensagens ----------

    /** Uma mensagem; qualquer status volta ao núcleo (que decide), só falha de rede vira erro. */
    Response request(String device, String address, String method, String path, Map<String, String> query, String body) throws IOException {
        if (!method.equals("GET") && !method.equals("POST")) throw new IOException("Método inválido.");
        if (!path.startsWith("/sync/v1/")) throw new IOException("Caminho fora do protocolo.");
        boolean work = path.equals("/sync/v1/records");
        if (work && activity != null) activity.begin();
        try {
            byte[] bytes = body == null ? null : body.getBytes(StandardCharsets.UTF_8);
            for (int attempt = 0; ; attempt++) {
                Connection connection = connect(device, address);
                boolean reused = connection.reused, answered = false;
                try {
                    connection.socket.setSoTimeout(MESSAGE_MS);
                    SyncHttp.writeRequest(connection.out, address, method, path, query, bytes, null);
                    SyncHttp.Head head = SyncHttp.readHead(connection.in);
                    answered = true;
                    long length = head.length();
                    byte[] content = length >= 0 && head.body instanceof SyncHttp.Limited ? SyncHttp.readFully(head.body, length, SyncHttp.MAX_RESPONSE_BODY) : SyncHttp.readAll(head.body, SyncHttp.MAX_RESPONSE_BODY);
                    release(connection, head.reusable);
                    return new Response(head.status, new String(content, StandardCharsets.UTF_8));
                } catch (IOException e) {
                    connection.close();
                    // Conexão guardada que o servidor já tinha fechado: tenta uma vez numa nova.
                    if (reused && !answered && attempt == 0) continue;
                    throw e;
                }
            }
        } finally {
            if (work && activity != null) activity.end();
        }
    }

    // ---------- Arquivos ----------

    private Object lock(String hash) {
        synchronized (locks) { return locks.computeIfAbsent(hash, key -> new Object()); }
    }

    /**
     * Baixa para `partial` (retomando o que já tem) e confere tamanho e SHA-256. Se não conferir, apaga o `.parcial`:
     * o arquivo mudou no outro aparelho durante a rodada.
     */
    void download(String device, String address, String path, Map<String, String> query, File partial, long size, String hash) throws IOException {
        if (!path.startsWith("/sync/v1/file/")) throw new IOException("Caminho fora do protocolo.");
        if (!hash.matches("[0-9a-f]{64}") || size < 0) throw new IOException("Arquivo inválido.");
        File folder = partial.getParentFile();
        if (folder != null && !folder.isDirectory() && !folder.mkdirs()) throw new IOException("Não deu para preparar o download.");
        if (activity != null) activity.begin();
        try {
            synchronized (lock(hash)) {
                fetch(device, address, path, query, partial, size);
                if (partial.length() != size || !hash.equals(sha256(partial))) {
                    partial.delete();
                    throw new IOException("O arquivo mudou no outro aparelho durante a rodada.");
                }
            }
        } finally {
            if (activity != null) activity.end();
        }
    }

    private void fetch(String device, String address, String path, Map<String, String> query, File partial, long size) throws IOException {
        IOException last = null;
        for (int attempt = 0; attempt < ATTEMPTS; attempt++) {
            long have = partial.isFile() ? partial.length() : 0;
            if (have > size) { partial.delete(); have = 0; }
            if (have == size) {
                if (!partial.isFile()) new FileOutputStream(partial).close();
                return;
            }
            Connection connection = connect(device, address);
            boolean reused = connection.reused;
            long before = have;
            try {
                connection.socket.setSoTimeout(FILE_MS);
                Map<String, String> extra = new LinkedHashMap<>();
                if (have > 0) extra.put("Range", "bytes=" + have + "-");
                SyncHttp.writeRequest(connection.out, address, "GET", path, query, null, extra);
                SyncHttp.Head head = SyncHttp.readHead(connection.in);
                if (head.status == 416 && have > 0) {
                    drain(head);
                    release(connection, head.reusable);
                    partial.delete();
                    continue;
                }
                boolean append;
                if (head.status == 206) {
                    Matcher match = CONTENT_RANGE.matcher(String.valueOf(head.header("content-range")).trim());
                    if (!match.matches() || Long.parseLong(match.group(1)) != have) throw new IOException("Resposta fora do formato.");
                    append = true;
                } else if (head.status == 200) {
                    append = false;
                    have = 0;
                } else {
                    byte[] error = SyncHttp.readAll(head.body, 64 * 1024);
                    release(connection, head.reusable);
                    throw new RemoteError(head.status, new String(error, StandardCharsets.UTF_8));
                }
                long received = have;
                try (FileOutputStream out = new FileOutputStream(partial, append)) {
                    byte[] buffer = new byte[64 * 1024];
                    int n;
                    while ((n = head.body.read(buffer)) >= 0) {
                        received += n;
                        if (received > size) throw new IOException("O arquivo mudou no outro aparelho durante a rodada.");
                        out.write(buffer, 0, n);
                    }
                    out.getFD().sync();
                }
                release(connection, head.reusable);
                if (received == size) return;
                last = new EOFException("A conexão fechou antes do fim do arquivo.");
            } catch (RemoteError e) {
                throw e;
            } catch (IOException e) {
                connection.close();
                last = e;
                long now = partial.isFile() ? partial.length() : 0;
                // Nada chegou numa conexão nova: o outro lado não está respondendo, não adianta insistir.
                if (now <= before && !reused) throw e;
            }
        }
        throw last != null ? last : new IOException("O download não terminou.");
    }

    private static void drain(SyncHttp.Head head) throws IOException {
        byte[] buffer = new byte[8192];
        while (head.body.read(buffer) >= 0) { /* descarta */ }
    }

    static String sha256(File file) throws IOException {
        try (InputStream in = new FileInputStream(file)) { return sha256(in); }
    }

    static String sha256(InputStream in) throws IOException {
        MessageDigest digest;
        try { digest = MessageDigest.getInstance("SHA-256"); } catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
        byte[] buffer = new byte[128 * 1024];
        int n;
        while ((n = in.read(buffer)) >= 0) digest.update(buffer, 0, n);
        StringBuilder out = new StringBuilder(64);
        for (byte b : digest.digest()) out.append(String.format(Locale.ROOT, "%02x", b & 255));
        return out.toString();
    }
}
