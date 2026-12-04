package dev.runas.codex.sync;

import static org.junit.Assert.*;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.Test;

public class SyncHttpTest {
    private static InputStream text(String value) { return new ByteArrayInputStream(value.getBytes(StandardCharsets.UTF_8)); }

    @Test public void leOPedidoComQueryDoUrlSearchParamsECorpoJson() throws IOException {
        String body = "{\"folder\":\"a\"}";
        InputStream in = text("POST /sync/v1/changed?folder=abc&path=Notas%2FCaf%C3%A9+com+leite%2B.md HTTP/1.1\r\nHost: 192.168.0.2:30210\r\nContent-Type: application/json\r\nContent-Length: " + body.length() + "\r\n\r\n" + body + "GET /sync/v1/pair/status HTTP/1.1\r\n\r\n");
        SyncHttp.Request first = SyncHttp.readRequest(in);
        assertEquals("POST", first.method);
        assertEquals("/sync/v1/changed", first.path);
        assertEquals("Notas/Café com leite+.md", first.query.get("path"));
        assertEquals(body, new String(first.body, StandardCharsets.UTF_8));
        // Keep-alive: o próximo pedido começa onde o corpo terminou.
        SyncHttp.Request second = SyncHttp.readRequest(in);
        assertEquals("/sync/v1/pair/status", second.path);
        assertNull(SyncHttp.readRequest(in));
    }

    @Test public void queryVaiEVoltaIgual() throws IOException {
        Map<String, String> query = new LinkedHashMap<>();
        query.put("folder", "0123456789abcdef0123456789abcdef");
        query.put("path", "Mesas/Á & B=C/100% +certo?.md");
        Map<String, String> back = SyncHttp.decodeQuery(SyncHttp.encodeQuery(query));
        assertEquals(query.get("path"), back.get("path"));
        assertEquals(query.get("folder"), back.get("folder"));
    }

    @Test public void recusaPedidoForaDoFormato() {
        for (String raw : new String[] {
            "GET sync HTTP/1.1\r\n\r\n",
            "POST /x HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n",
            "POST /x HTTP/1.1\r\nContent-Length: 2000000\r\n\r\n",
            "GET /x?a=1&a=2 HTTP/1.1\r\n\r\n",
            "GET /x?a=%zz HTTP/1.1\r\n\r\n",
            "GET /x HTTP/1.1\r\nsem dois pontos\r\n\r\n",
        }) {
            SyncHttp.HttpError error = assertThrows(SyncHttp.HttpError.class, () -> SyncHttp.readRequest(text(raw)));
            assertTrue(raw, error.status >= 400);
        }
    }

    @Test public void leRespostaComTamanhoChunkedOuAteFechar() throws IOException {
        SyncHttp.Head sized = SyncHttp.readHead(text("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}resto"));
        assertTrue(sized.reusable);
        assertEquals("{}", new String(SyncHttp.readAll(sized.body, 100), StandardCharsets.UTF_8));
        SyncHttp.Head chunked = SyncHttp.readHead(text("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n4\r\nabcd\r\n3;x=y\r\nefg\r\n0\r\n\r\n"));
        assertEquals("abcdefg", new String(SyncHttp.readAll(chunked.body, 100), StandardCharsets.UTF_8));
        SyncHttp.Head closing = SyncHttp.readHead(text("HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n{\"error\":\"changed\"}"));
        assertFalse(closing.reusable);
        assertEquals(409, closing.status);
        assertEquals("{\"error\":\"changed\"}", new String(SyncHttp.readAll(closing.body, 100), StandardCharsets.UTF_8));
        assertThrows(IOException.class, () -> SyncHttp.readAll(SyncHttp.readHead(text("HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\ncurto")).body, 100));
    }

    @Test public void rangeTemAsMesmasRegrasDoNucleo() {
        assertNull(SyncHttp.range(null, 10));
        assertNull(SyncHttp.range("", 10));
        assertArrayEquals(new long[] { 4, 9 }, SyncHttp.range("bytes=4-", 10));
        assertArrayEquals(new long[] { 0, 3 }, SyncHttp.range("bytes=0-3", 10));
        assertArrayEquals(new long[] { 2, 9 }, SyncHttp.range(" bytes=2-99 ", 10));
        assertSame(SyncHttp.INVALID, SyncHttp.range("bytes=10-", 10));
        assertSame(SyncHttp.INVALID, SyncHttp.range("bytes=5-4", 10));
        assertSame(SyncHttp.INVALID, SyncHttp.range("bytes=-4", 10));
        assertSame(SyncHttp.INVALID, SyncHttp.range("bytes=0-1,3-4", 10));
        assertSame(SyncHttp.INVALID, SyncHttp.range("bytes=0-", 0));
    }

    @Test public void respostaJsonLevaTamanhoEFechaQuandoPedido() throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        SyncHttp.writeJson(out, 403, SyncHttp.errorJson("not-paired"), true, null);
        String raw = out.toString("UTF-8");
        assertTrue(raw, raw.startsWith("HTTP/1.1 403 Forbidden\r\n"));
        assertTrue(raw, raw.contains("Content-Length: 35\r\n"));
        assertTrue(raw, raw.contains("Connection: close\r\n"));
        assertTrue(raw, raw.endsWith("\r\n\r\n{\"error\":\"not-paired\",\"protocol\":1}"));
    }

    @Test public void nomeDigitadoSegueAsRegrasDoNucleo() {
        assertTrue(SyncAddresses.isName("notebook.local"));
        assertTrue(SyncAddresses.isName("Desktop.tail1234.ts.net."));
        assertTrue(SyncAddresses.isName("celular"));
        assertFalse(SyncAddresses.isName("192.168.0.12"));
        assertFalse(SyncAddresses.isName("note book"));
        assertFalse(SyncAddresses.isName("-notebook"));
        assertFalse(SyncAddresses.isName("cão.local"));
        assertFalse(SyncAddresses.isName(""));
        assertFalse(SyncAddresses.isName(null));
    }

    @Test public void soAceitaRedeLocalLoopbackEVpn() throws IOException {
        for (String ok : new String[] { "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.12", "100.64.0.1", "100.127.255.254", "::1", "fd7a:115c:a1e0::1", "::ffff:192.168.1.4" }) {
            assertTrue(ok, SyncAddresses.allowed(InetAddress.getByName(ok)));
        }
        for (String no : new String[] { "8.8.8.8", "172.32.0.1", "100.128.0.1", "169.254.1.1", "2001:db8::1", "fe80::1", "::ffff:8.8.8.8" }) {
            assertFalse(no, SyncAddresses.allowed(InetAddress.getByName(no)));
        }
        assertEquals(30210, SyncAddresses.parse("192.168.0.12:30210").getPort());
        assertEquals(30211, SyncAddresses.parse("[fd7a::1]:30211").getPort());
        for (String bad : new String[] { "exemplo.com:30210", "8.8.8.8:30210", "192.168.0.300:1", "192.168.0.1", "[fd7a::1]", "192.168.0.1:0", "192.168.0.1:70000" }) {
            assertThrows(bad, IOException.class, () -> SyncAddresses.parse(bad));
        }
    }

}
