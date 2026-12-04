package dev.runas.codex.sync;

import static org.junit.Assert.*;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.After;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** TLS 1.3 mútuo de verdade no loopback: impressão digital fixada, mensagens, arquivo com Range e download retomado. */
public class SyncTransportTest {
    @Rule public TemporaryFolder temp = new TemporaryFolder();
    private SyncServer server;
    private SyncClient client;

    /** Arquivos que o servidor de teste serve: caminho → bytes e data. */
    private final Map<String, byte[]> disk = new ConcurrentHashMap<>();
    private final Map<String, Long> dates = new ConcurrentHashMap<>();
    private final AtomicReference<SyncServer.Incoming> last = new AtomicReference<>();
    private final AtomicInteger cut = new AtomicInteger(-1);

    private static int freePort() throws IOException {
        try (ServerSocket socket = new ServerSocket(0)) { return socket.getLocalPort(); }
    }

    private int start(SyncTls.Material host) throws Exception {
        server = new SyncServer(SyncTls.server(host), request -> {
            last.set(request);
            if (request.path.startsWith("/sync/v1/file/")) {
                String path = request.query.get("path");
                byte[] bytes = disk.get(path);
                return bytes == null ? SyncServer.Reply.json(404, SyncHttp.errorJson("not-found")) : SyncServer.Reply.file(path, bytes.length, dates.get(path));
            }
            return SyncServer.Reply.json(200, "{\"eco\":" + (request.body == null ? "null" : request.body) + ",\"peer\":\"" + request.peer + "\"}");
        }, path -> {
            byte[] bytes = disk.get(path);
            if (bytes == null) throw new IOException("sumiu");
            long mtime = dates.get(path);
            return new SyncServer.Source() {
                public long size() { return bytes.length; }
                public long mtime() { return mtime; }
                public InputStream open(long offset) {
                    int end = cut.get() >= 0 ? Math.min(bytes.length, cut.getAndSet(-1)) : bytes.length;
                    // Simula a conexão caindo no meio: manda só até `end` e para.
                    return new ByteArrayInputStream(bytes, (int) offset, Math.max(0, end - (int) offset));
                }
            };
        }, null);
        int first = freePort();
        return server.start(first, 5);
    }

    @After public void stop() {
        if (server != null) server.close();
        if (client != null) client.close();
    }

    @Test public void mensagemVaiComOCertificadoDeQuemPede() throws Exception {
        SyncTls.Material desktop = SyncTestKeys.device("Desktop"), phone = SyncTestKeys.device("Celular");
        int port = start(desktop);
        client = new SyncClient(phone, null);
        Map<String, String> query = new TreeMap<>();
        query.put("folder", "0123456789abcdef0123456789abcdef");
        query.put("since", "0");
        SyncClient.Response response = client.request(desktop.device, "127.0.0.1:" + port, "POST", "/sync/v1/hello", query, "{\"nome\":\"Celular ç\"}");
        assertEquals(200, response.status);
        assertTrue(response.body, response.body.contains("\"eco\":{\"nome\":\"Celular ç\"}"));
        assertEquals(phone.device, last.get().peer);
        assertEquals("127.0.0.1", last.get().address);
        assertEquals("0", last.get().query.get("since"));
        // A segunda mensagem reaproveita a conexão (keep-alive) e continua chegando como o mesmo aparelho.
        assertEquals(200, client.request(desktop.device, "127.0.0.1:" + port, "GET", "/sync/v1/pair/status", null, null).status);
        assertEquals(phone.device, last.get().peer);
    }

    @Test public void sondaLeAImpressaoDigitalSemMandarPedido() throws Exception {
        SyncTls.Material desktop = SyncTestKeys.device("Desktop"), phone = SyncTestKeys.device("Celular");
        int port = start(desktop);
        client = new SyncClient(phone, null);
        SyncClient.Probe probe = client.probe("127.0.0.1:" + port);
        assertEquals(desktop.device, probe.device);
        assertNull(probe.failure);
        // Nenhum pedido chegou ao núcleo; a mensagem seguinte, fixada nessa impressão, passa normalmente.
        assertNull(last.get());
        assertEquals(200, client.request(probe.device, "127.0.0.1:" + port, "GET", "/sync/v1/pair/status", null, null).status);
    }

    @Test public void sondaDizPorQueNaoConectou() throws Exception {
        SyncTls.Material phone = SyncTestKeys.device("Celular");
        client = new SyncClient(phone, null);
        assertEquals("refused", client.probe("127.0.0.1:" + freePort()).failure);
        assertEquals("address", client.probe("8.8.8.8:30210").failure);
        assertEquals("address", client.probe("notebook.local:30210").failure);
        // Outro programa na porta, que responde texto em vez de TLS.
        try (ServerSocket other = new ServerSocket(0)) {
            Thread answer = new Thread(() -> {
                try (java.net.Socket socket = other.accept()) {
                    socket.getOutputStream().write("HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                    socket.getOutputStream().flush();
                    Thread.sleep(200);
                } catch (Exception ignored) { /* o teste já terminou */ }
            });
            answer.start();
            SyncClient.Probe probe = client.probe("127.0.0.1:" + other.getLocalPort());
            assertNull(probe.device);
            assertTrue(probe.failure, probe.failure.equals("tls") || probe.failure.equals("closed"));
            answer.join(2000);
        }
    }

    @Test public void recusaServidorComOutroCertificado() throws Exception {
        SyncTls.Material desktop = SyncTestKeys.device("Desktop"), impostor = SyncTestKeys.device("Outro"), phone = SyncTestKeys.device("Celular");
        int port = start(impostor);
        client = new SyncClient(phone, null);
        assertThrows(IOException.class, () -> client.request(desktop.device, "127.0.0.1:" + port, "POST", "/sync/v1/hello", null, "{}"));
        assertNull(last.get());
    }

    @Test public void clienteSemCertificadoNaoPassaDoTls() throws Exception {
        SyncTls.Material desktop = SyncTestKeys.device("Desktop");
        int port = start(desktop);
        javax.net.ssl.SSLContext anonymous = javax.net.ssl.SSLContext.getInstance("TLSv1.3");
        anonymous.init(null, new javax.net.ssl.TrustManager[] { new javax.net.ssl.X509TrustManager() {
            public void checkClientTrusted(java.security.cert.X509Certificate[] c, String a) {}
            public void checkServerTrusted(java.security.cert.X509Certificate[] c, String a) {}
            public java.security.cert.X509Certificate[] getAcceptedIssuers() { return new java.security.cert.X509Certificate[0]; }
        } }, null);
        try (javax.net.ssl.SSLSocket socket = (javax.net.ssl.SSLSocket) anonymous.getSocketFactory().createSocket("127.0.0.1", port)) {
            socket.setSoTimeout(5000);
            socket.startHandshake();
            socket.getOutputStream().write("GET /sync/v1/pair/status HTTP/1.1\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            socket.getOutputStream().flush();
            // No TLS 1.3 o servidor recusa o cliente depois do handshake: a leitura falha ou volta vazia.
            int read;
            try { read = socket.getInputStream().read(); } catch (IOException expected) { read = -1; }
            assertEquals(-1, read);
        } catch (IOException expected) {
            // Recusado já no handshake.
        }
        assertNull(last.get());
    }

    @Test public void baixaRetomaComRangeEConfereOHash() throws Exception {
        SyncTls.Material desktop = SyncTestKeys.device("Desktop"), phone = SyncTestKeys.device("Celular");
        int port = start(desktop);
        client = new SyncClient(phone, null);
        byte[] bytes = new byte[300_000];
        for (int i = 0; i < bytes.length; i++) bytes[i] = (byte) (i * 31);
        disk.put("Anexos/mapa.png", bytes);
        dates.put("Anexos/mapa.png", 1_700_000_000_123L);
        String hash = SyncClient.sha256(new ByteArrayInputStream(bytes));
        Map<String, String> query = new TreeMap<>();
        query.put("folder", "0123456789abcdef0123456789abcdef");
        query.put("path", "Anexos/mapa.png");
        File partial = new File(temp.newFolder(), hash + ".parcial");
        cut.set(100_000); // a primeira resposta para no meio; a segunda pede `Range: bytes=100000-`
        client.download(desktop.device, "127.0.0.1:" + port, "/sync/v1/file/" + hash, query, partial, bytes.length, hash);
        assertArrayEquals(bytes, Files.readAllBytes(partial.toPath()));
    }

    @Test public void arquivoQueMudouNoDiscoVira409EHashErradoApagaOParcial() throws Exception {
        SyncTls.Material desktop = SyncTestKeys.device("Desktop"), phone = SyncTestKeys.device("Celular");
        int port = start(desktop);
        client = new SyncClient(phone, null);
        disk.put("a.md", "novo".getBytes(StandardCharsets.UTF_8));
        dates.put("a.md", 5L);
        Map<String, String> query = new TreeMap<>();
        query.put("path", "a.md");
        // O núcleo respondeu com o tamanho do índice (4), mas o disco tem outra data: o servidor responde 409.
        server.close();
        server = null;
        SyncServer stale = new SyncServer(SyncTls.server(desktop), request -> SyncServer.Reply.file("a.md", 4, 9L), path -> new SyncServer.Source() {
            public long size() { return 4; }
            public long mtime() { return 5L; }
            public InputStream open(long offset) { return new ByteArrayInputStream(new byte[4]); }
        }, null);
        int stalePort = stale.start(freePort(), 5);
        try {
            File partial = new File(temp.newFolder(), "x.parcial");
            String hash = SyncClient.sha256(new ByteArrayInputStream("novo".getBytes(StandardCharsets.UTF_8)));
            SyncClient.RemoteError error = assertThrows(SyncClient.RemoteError.class, () -> client.download(desktop.device, "127.0.0.1:" + stalePort, "/sync/v1/file/" + hash, query, partial, 4, hash));
            assertEquals(409, error.status);
            assertTrue(error.body, error.body.contains("\"changed\""));
        } finally {
            stale.close();
        }
        server = new SyncServer(SyncTls.server(desktop), request -> SyncServer.Reply.file("a.md", 4, 5L), path -> new SyncServer.Source() {
            public long size() { return 4; }
            public long mtime() { return 5L; }
            public InputStream open(long offset) { return new ByteArrayInputStream("NOVO".getBytes(StandardCharsets.UTF_8), (int) offset, 4); }
        }, null);
        int okPort = server.start(freePort(), 5);
        File partial = new File(temp.newFolder(), "y.parcial");
        String expected = SyncClient.sha256(new ByteArrayInputStream("novo".getBytes(StandardCharsets.UTF_8)));
        assertThrows(IOException.class, () -> client.download(desktop.device, "127.0.0.1:" + okPort, "/sync/v1/file/" + expected, query, partial, 4, expected));
        assertFalse(partial.exists());
    }

    @Test public void portaOcupadaPassaParaASeguinte() throws Exception {
        SyncTls.Material desktop = SyncTestKeys.device("Desktop");
        try (ServerSocket busy = new ServerSocket(0)) {
            int first = busy.getLocalPort();
            server = new SyncServer(SyncTls.server(desktop), request -> SyncServer.Reply.json(200, "{}"), path -> { throw new IOException(); }, null);
            int port = server.start(first, 20);
            assertNotEquals(first, port);
            assertTrue(port > first);
        }
    }

    @Test public void atividadeLigaOServicoEDesligaDepoisDeOcioso() throws Exception {
        AtomicInteger started = new AtomicInteger(), stopped = new AtomicInteger();
        SyncActivity activity = new SyncActivity(new SyncActivity.Hooks() {
            public void started() { started.incrementAndGet(); }
            public void stopped() { stopped.incrementAndGet(); }
        }, 50);
        activity.begin();
        activity.begin();
        activity.end();
        assertEquals(1, started.get());
        activity.end();
        activity.begin(); // volta antes de o prazo vencer: o serviço continua
        Thread.sleep(120);
        assertEquals(0, stopped.get());
        activity.end();
        Thread.sleep(200);
        assertEquals(1, stopped.get());
        assertFalse(activity.running());
        activity.shutdown();
    }
}
