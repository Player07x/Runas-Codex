package dev.runas.codex.sync;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.BindException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLServerSocket;
import javax.net.ssl.SSLSocket;

/**
 * Servidor HTTPS da sincronização (porta TCP 30210 ou a seguinte livre). Só transporta: cada pedido vai ao núcleo
 * (`Handler`, a ponte para o `SyncService` na WebView), que responde com uma mensagem ou com “sirva este arquivo”.
 * O arquivo é conferido (tamanho e data) e mandado daqui, com `Range`, sem os bytes passarem pela ponte.
 */
final class SyncServer {
    static final int IDLE_MS = 30_000;
    private static final int MAX_CONNECTIONS = 16, MAX_REQUESTS = 10_000;

    interface Handler { Reply handle(Incoming request) throws Exception; }

    /** Um arquivo do cofre aberto para servir. */
    interface Source {
        long size();
        long mtime();
        /** Fluxo já posicionado em `offset`. */
        InputStream open(long offset) throws IOException;
    }

    interface Files { Source open(String path) throws IOException; }

    static final class Incoming {
        final String method, path, body, peer, address;
        final Map<String, String> query;
        Incoming(String method, String path, Map<String, String> query, String body, String peer, String address) {
            this.method = method; this.path = path; this.query = query; this.body = body; this.peer = peer; this.address = address;
        }
    }

    static final class Reply {
        final int status;
        final String json, file;
        final long size, mtime;
        private Reply(int status, String json, String file, long size, long mtime) {
            this.status = status; this.json = json; this.file = file; this.size = size; this.mtime = mtime;
        }
        static Reply json(int status, String json) { return new Reply(status, json, null, 0, 0); }
        static Reply file(String path, long size, long mtime) { return new Reply(200, null, path, size, mtime); }
    }

    private final SSLContext context;
    private final Handler handler;
    private final Files files;
    private final SyncActivity activity;
    private final Set<Socket> open = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private final ThreadPoolExecutor pool = new ThreadPoolExecutor(0, MAX_CONNECTIONS, 30, TimeUnit.SECONDS, new SynchronousQueue<>(), runnable -> {
        Thread thread = new Thread(runnable, "runas-sync-conexao");
        thread.setDaemon(true);
        return thread;
    });
    private volatile SSLServerSocket server;
    private volatile boolean closed;

    SyncServer(SSLContext context, Handler handler, Files files, SyncActivity activity) {
        this.context = context; this.handler = handler; this.files = files; this.activity = activity;
    }

    /** Escuta na primeira porta livre a partir de `first`; devolve a porta. */
    synchronized int start(int first, int tries) throws IOException {
        if (server != null) return server.getLocalPort();
        IOException last = null;
        for (int port = first; port < first + tries && port <= 65535; port++) {
            SSLServerSocket socket = (SSLServerSocket) context.getServerSocketFactory().createServerSocket();
            try {
                socket.setReuseAddress(true);
                socket.bind(new InetSocketAddress(port), 50);
            } catch (BindException e) {
                socket.close();
                last = e;
                continue;
            }
            socket.setEnabledProtocols(SyncTls.PROTOCOLS);
            socket.setNeedClientAuth(true);
            server = socket;
            Thread accept = new Thread(() -> accept(socket), "runas-sync-servidor");
            accept.setDaemon(true);
            accept.start();
            return port;
        }
        throw new IOException("Nenhuma porta livre para a sincronização a partir da " + first + ".", last);
    }

    int port() { SSLServerSocket socket = server; return socket == null ? -1 : socket.getLocalPort(); }

    private void accept(SSLServerSocket socket) {
        while (!closed && !socket.isClosed()) {
            Socket client;
            try { client = socket.accept(); } catch (IOException e) { if (closed || socket.isClosed()) return; continue; }
            // Fora da rede local e da VPN, nem o TLS começa.
            if (!SyncAddresses.allowed(client.getInetAddress())) { quiet(client); continue; }
            try { pool.execute(() -> serve((SSLSocket) client)); } catch (RejectedExecutionException e) { quiet(client); }
        }
    }

    private void serve(SSLSocket socket) {
        open.add(socket);
        try {
            socket.setSoTimeout(IDLE_MS);
            socket.startHandshake();
            String peer = SyncTls.peer(socket), address = SyncAddresses.text(socket.getInetAddress());
            InputStream in = new BufferedInputStream(socket.getInputStream(), 16 * 1024);
            OutputStream out = new BufferedOutputStream(socket.getOutputStream(), 64 * 1024);
            for (int served = 0; served < MAX_REQUESTS && !closed; served++) {
                SyncHttp.Request request;
                try {
                    request = SyncHttp.readRequest(in);
                } catch (SocketTimeoutException | EOFException e) {
                    return;
                } catch (SyncHttp.HttpError e) {
                    SyncHttp.writeJson(out, e.status, SyncHttp.errorJson("bad-request"), true, null);
                    return;
                }
                if (request == null) return;
                boolean close = "close".equalsIgnoreCase(String.valueOf(request.header("connection")).trim());
                if (!request.method.equals("GET") && !request.method.equals("POST")) {
                    SyncHttp.writeJson(out, 405, SyncHttp.errorJson("bad-request"), true, null);
                    return;
                }
                boolean work = request.path.equals("/sync/v1/records") || request.path.startsWith("/sync/v1/file/");
                if (work && activity != null) activity.begin();
                try {
                    Reply reply;
                    try {
                        String body = request.body.length == 0 ? null : new String(request.body, StandardCharsets.UTF_8);
                        reply = handler.handle(new Incoming(request.method, request.path, request.query, body, peer, address));
                    } catch (Exception e) {
                        SyncHttp.writeJson(out, 500, SyncHttp.errorJson("bad-request"), true, null);
                        return;
                    }
                    if (reply.file != null) serveFile(out, reply, request.header("range"), close);
                    else SyncHttp.writeJson(out, reply.status, reply.json, close, null);
                } finally {
                    if (work && activity != null) activity.end();
                }
                if (close) return;
            }
        } catch (IOException e) {
            // Conexão caiu, o TLS recusou ou o arquivo mudou no meio do envio: fechar basta.
        } finally {
            open.remove(socket);
            quiet(socket);
        }
    }

    private void serveFile(OutputStream out, Reply reply, String rangeHeader, boolean close) throws IOException {
        Source source;
        try {
            source = files.open(reply.file);
        } catch (IOException e) {
            SyncHttp.writeJson(out, 404, SyncHttp.errorJson("not-found"), close, null);
            return;
        }
        long size = source.size();
        // Como no núcleo: o disco ainda precisa estar como o índice viu.
        if (size != reply.size || Math.abs(source.mtime() - reply.mtime) >= 2) {
            SyncHttp.writeJson(out, 409, SyncHttp.errorJson("changed"), close, null);
            return;
        }
        long[] range = SyncHttp.range(rangeHeader, size);
        if (range == SyncHttp.INVALID) {
            Map<String, String> extra = new LinkedHashMap<>();
            extra.put("Content-Range", "bytes */" + size);
            SyncHttp.writeJson(out, 416, SyncHttp.errorJson("bad-request"), close, extra);
            return;
        }
        long start = range == null ? 0 : range[0], length = range == null ? size : range[1] - range[0] + 1;
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", "application/octet-stream");
        headers.put("Content-Length", String.valueOf(length));
        headers.put("Accept-Ranges", "bytes");
        headers.put("Cache-Control", "no-store");
        if (range != null) headers.put("Content-Range", "bytes " + range[0] + "-" + range[1] + "/" + size);
        if (close) headers.put("Connection", "close");
        try (InputStream in = source.open(start)) {
            SyncHttp.writeHead(out, range == null ? 200 : 206, headers);
            byte[] buffer = new byte[64 * 1024];
            long left = length;
            while (left > 0) {
                int n = in.read(buffer, 0, (int) Math.min(buffer.length, left));
                if (n < 0) throw new EOFException("O arquivo encolheu durante o envio.");
                out.write(buffer, 0, n);
                left -= n;
            }
            out.flush();
        }
    }

    synchronized void close() {
        closed = true;
        SSLServerSocket socket = server;
        server = null;
        if (socket != null) quiet(socket);
        for (Socket client : open) quiet(client);
        pool.shutdownNow();
    }

    private static void quiet(java.io.Closeable closeable) {
        try { closeable.close(); } catch (IOException ignored) { /* já fechado */ }
    }
}
