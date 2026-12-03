package dev.runas.codex.sync;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UnsupportedEncodingException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * HTTP/1.1 mínimo da sincronização (o fio combinado com o desktop): pedido com `Content-Length` e JSON, resposta de
 * mensagem em JSON e de arquivo em bytes, com `Range`. Java puro, para os testes rodarem na JVM.
 */
final class SyncHttp {
    /** Teto do corpo de um pedido (hello, changed, pareamento: mensagens curtas). */
    static final int MAX_REQUEST_BODY = 1024 * 1024;
    /** Teto do corpo de uma resposta de mensagem (uma página de registros). */
    static final int MAX_RESPONSE_BODY = 64 * 1024 * 1024;
    private static final int MAX_LINE = 16 * 1024, MAX_HEADERS = 64;
    private static final Pattern RANGE = Pattern.compile("^bytes=(\\d{1,15})-(\\d{0,15})$");

    private SyncHttp() {}

    /** Pedido fora do formato: o servidor responde com `status` e fecha. */
    static final class HttpError extends IOException {
        final int status;
        HttpError(int status, String message) { super(message); this.status = status; }
    }

    static final class Request {
        final String method, path;
        final Map<String, String> query, headers;
        final byte[] body;
        Request(String method, String path, Map<String, String> query, Map<String, String> headers, byte[] body) {
            this.method = method; this.path = path; this.query = query; this.headers = headers; this.body = body;
        }
        String header(String name) { return headers.get(name.toLowerCase(Locale.ROOT)); }
    }

    /** Começo de uma resposta: o corpo fica no fluxo (`body`), já limitado ao tamanho ou decodificado do chunked. */
    static final class Head {
        final int status;
        final Map<String, String> headers;
        final InputStream body;
        /** `true` se o corpo tem fim conhecido e a conexão pode ser reaproveitada depois de lido. */
        final boolean reusable;
        Head(int status, Map<String, String> headers, InputStream body, boolean reusable) {
            this.status = status; this.headers = headers; this.body = body; this.reusable = reusable;
        }
        String header(String name) { return headers.get(name.toLowerCase(Locale.ROOT)); }
        long length() {
            String value = header("content-length");
            try { return value == null ? -1 : Long.parseLong(value.trim()); } catch (NumberFormatException e) { return -1; }
        }
    }

    // ---------- Linhas e cabeçalhos ----------

    /** Uma linha terminada em CRLF (ou LF); `null` no fim do fluxo antes de qualquer byte. */
    static String line(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(128);
        while (true) {
            int b = in.read();
            if (b < 0) {
                if (out.size() == 0) return null;
                throw new EOFException("A conexão fechou no meio de uma linha.");
            }
            if (b == '\n') break;
            if (out.size() >= MAX_LINE) throw new HttpError(431, "Linha longa demais.");
            out.write(b);
        }
        byte[] bytes = out.toByteArray();
        int length = bytes.length > 0 && bytes[bytes.length - 1] == '\r' ? bytes.length - 1 : bytes.length;
        return new String(bytes, 0, length, StandardCharsets.ISO_8859_1);
    }

    private static Map<String, String> headers(InputStream in) throws IOException {
        Map<String, String> out = new LinkedHashMap<>();
        for (int count = 0; ; count++) {
            String line = line(in);
            if (line == null) throw new EOFException("A conexão fechou nos cabeçalhos.");
            if (line.isEmpty()) return out;
            if (count >= MAX_HEADERS) throw new HttpError(431, "Cabeçalhos demais.");
            int colon = line.indexOf(':');
            if (colon <= 0) throw new HttpError(400, "Cabeçalho fora do formato.");
            String name = line.substring(0, colon).trim().toLowerCase(Locale.ROOT), value = line.substring(colon + 1).trim();
            String before = out.get(name);
            out.put(name, before == null ? value : before + ", " + value);
        }
    }

    static byte[] readFully(InputStream in, long length, int max) throws IOException {
        if (length > max) throw new HttpError(413, "Corpo grande demais.");
        byte[] out = new byte[(int) length];
        int at = 0;
        while (at < out.length) {
            int n = in.read(out, at, out.length - at);
            if (n < 0) throw new EOFException("A conexão fechou no meio do corpo.");
            at += n;
        }
        return out;
    }

    /** Lê até o fim (corpo sem tamanho), com teto. */
    static byte[] readAll(InputStream in, int max) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[64 * 1024];
        int n;
        while ((n = in.read(buffer)) >= 0) {
            if (out.size() + n > max) throw new HttpError(413, "Corpo grande demais.");
            out.write(buffer, 0, n);
        }
        return out.toByteArray();
    }

    // ---------- Servidor: pedido ----------

    /** O próximo pedido da conexão; `null` se o outro lado fechou entre um pedido e outro. */
    static Request readRequest(InputStream in) throws IOException {
        String first = line(in);
        if (first == null) return null;
        String[] parts = first.split(" ");
        if (parts.length != 3 || !parts[2].startsWith("HTTP/1.")) throw new HttpError(400, "Pedido fora do formato.");
        String method = parts[0], target = parts[1];
        if (!target.startsWith("/")) throw new HttpError(400, "Pedido fora do formato.");
        Map<String, String> headers = headers(in);
        if (headers.containsKey("transfer-encoding")) throw new HttpError(411, "Mande o corpo com Content-Length.");
        byte[] body = new byte[0];
        String length = headers.get("content-length");
        if (length != null) {
            long size;
            try { size = Long.parseLong(length.trim()); } catch (NumberFormatException e) { throw new HttpError(400, "Content-Length inválido."); }
            if (size < 0) throw new HttpError(400, "Content-Length inválido.");
            body = readFully(in, size, MAX_REQUEST_BODY);
        }
        int question = target.indexOf('?');
        String path = question < 0 ? target : target.substring(0, question);
        Map<String, String> query = question < 0 ? new TreeMap<>() : decodeQuery(target.substring(question + 1));
        return new Request(method, path, query, headers, body);
    }

    // ---------- Query (application/x-www-form-urlencoded, como o URLSearchParams) ----------

    static String encodeQuery(Map<String, String> query) {
        StringBuilder out = new StringBuilder();
        if (query == null) return "";
        for (Map.Entry<String, String> entry : query.entrySet()) {
            if (out.length() > 0) out.append('&');
            out.append(encode(entry.getKey())).append('=').append(encode(entry.getValue() == null ? "" : entry.getValue()));
        }
        return out.toString();
    }

    private static String encode(String value) {
        try { return URLEncoder.encode(value, "UTF-8"); } catch (UnsupportedEncodingException e) { throw new IllegalStateException(e); }
    }

    static Map<String, String> decodeQuery(String text) throws HttpError {
        Map<String, String> out = new TreeMap<>();
        if (text.isEmpty()) return out;
        for (String pair : text.split("&")) {
            if (pair.isEmpty()) continue;
            int equals = pair.indexOf('=');
            String key = equals < 0 ? pair : pair.substring(0, equals), value = equals < 0 ? "" : pair.substring(equals + 1);
            try {
                key = URLDecoder.decode(key, "UTF-8");
                value = URLDecoder.decode(value, "UTF-8");
            } catch (IllegalArgumentException | UnsupportedEncodingException e) {
                throw new HttpError(400, "Parâmetro fora do formato.");
            }
            if (out.containsKey(key)) throw new HttpError(400, "Parâmetro repetido.");
            out.put(key, value);
        }
        return out;
    }

    // ---------- Respostas ----------

    static String reason(int status) {
        switch (status) {
            case 200: return "OK";
            case 206: return "Partial Content";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            case 409: return "Conflict";
            case 411: return "Length Required";
            case 413: return "Payload Too Large";
            case 416: return "Range Not Satisfiable";
            case 431: return "Request Header Fields Too Large";
            case 500: return "Internal Server Error";
            case 503: return "Service Unavailable";
            default: return "Status";
        }
    }

    static void writeHead(OutputStream out, int status, Map<String, String> headers) throws IOException {
        StringBuilder head = new StringBuilder("HTTP/1.1 ").append(status).append(' ').append(reason(status)).append("\r\n");
        for (Map.Entry<String, String> entry : headers.entrySet()) head.append(entry.getKey()).append(": ").append(entry.getValue()).append("\r\n");
        head.append("\r\n");
        out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
    }

    static void writeJson(OutputStream out, int status, String json, boolean close, Map<String, String> extra) throws IOException {
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", "application/json; charset=utf-8");
        headers.put("Content-Length", String.valueOf(body.length));
        headers.put("Cache-Control", "no-store");
        if (extra != null) headers.putAll(extra);
        if (close) headers.put("Connection", "close");
        writeHead(out, status, headers);
        out.write(body);
        out.flush();
    }

    static String errorJson(String code) { return "{\"error\":\"" + code + "\",\"protocol\":1}"; }

    // ---------- Cliente ----------

    static void writeRequest(OutputStream out, String host, String method, String path, Map<String, String> query, byte[] body, Map<String, String> extra) throws IOException {
        String encoded = encodeQuery(query);
        StringBuilder head = new StringBuilder(method).append(' ').append(path);
        if (!encoded.isEmpty()) head.append('?').append(encoded);
        head.append(" HTTP/1.1\r\nHost: ").append(host).append("\r\nUser-Agent: Runas-Codex\r\nAccept: */*\r\n");
        if (extra != null) for (Map.Entry<String, String> entry : extra.entrySet()) head.append(entry.getKey()).append(": ").append(entry.getValue()).append("\r\n");
        if (body != null) head.append("Content-Type: application/json\r\nContent-Length: ").append(body.length).append("\r\n");
        head.append("\r\n");
        out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
        if (body != null) out.write(body);
        out.flush();
    }

    /** Lê o começo da resposta; o corpo fica limitado ao `Content-Length`, decodificado do chunked ou até fechar. */
    static Head readHead(InputStream in) throws IOException {
        String first = line(in);
        if (first == null) throw new EOFException("O outro aparelho fechou a conexão sem responder.");
        String[] parts = first.split(" ", 3);
        if (parts.length < 2 || !parts[0].startsWith("HTTP/1.")) throw new IOException("Resposta fora do formato.");
        int status;
        try { status = Integer.parseInt(parts[1]); } catch (NumberFormatException e) { throw new IOException("Resposta fora do formato."); }
        Map<String, String> headers = headers(in);
        boolean close = "close".equalsIgnoreCase(String.valueOf(headers.get("connection")).trim()) || parts[0].equals("HTTP/1.0");
        String encoding = headers.get("transfer-encoding");
        if (encoding != null && encoding.toLowerCase(Locale.ROOT).contains("chunked")) return new Head(status, headers, new Chunked(in), !close);
        String length = headers.get("content-length");
        if (length != null) {
            long size;
            try { size = Long.parseLong(length.trim()); } catch (NumberFormatException e) { throw new IOException("Resposta fora do formato."); }
            if (size < 0) throw new IOException("Resposta fora do formato.");
            return new Head(status, headers, new Limited(in, size), !close);
        }
        if (status == 204 || status == 304) return new Head(status, headers, new Limited(in, 0), !close);
        return new Head(status, headers, in, false);
    }

    /** Corpo com tamanho conhecido: lê só até ele, sem consumir o próximo pedido da conexão. */
    static final class Limited extends InputStream {
        private final InputStream in;
        private long left;
        Limited(InputStream in, long size) { this.in = in; this.left = size; }
        long left() { return left; }
        @Override public int read() throws IOException {
            if (left <= 0) return -1;
            int b = in.read();
            if (b < 0) throw new EOFException("A conexão fechou no meio da resposta.");
            left--;
            return b;
        }
        @Override public int read(byte[] buffer, int offset, int length) throws IOException {
            if (left <= 0) return -1;
            int n = in.read(buffer, offset, (int) Math.min(length, left));
            if (n < 0) throw new EOFException("A conexão fechou no meio da resposta.");
            left -= n;
            return n;
        }
    }

    /** `Transfer-Encoding: chunked` (o Node usa quando não sabe o tamanho). */
    static final class Chunked extends InputStream {
        private final InputStream in;
        private long left = 0;
        private boolean done = false;
        Chunked(InputStream in) { this.in = in; }
        private boolean next() throws IOException {
            if (done) return false;
            if (left > 0) return true;
            String size = line(in);
            if (size == null) throw new EOFException("A conexão fechou no meio da resposta.");
            int semicolon = size.indexOf(';');
            try { left = Long.parseLong((semicolon < 0 ? size : size.substring(0, semicolon)).trim(), 16); } catch (NumberFormatException e) { throw new IOException("Resposta fora do formato."); }
            if (left < 0) throw new IOException("Resposta fora do formato.");
            if (left == 0) {
                done = true;
                while (true) { String trailer = line(in); if (trailer == null || trailer.isEmpty()) break; }
                return false;
            }
            return true;
        }
        @Override public int read() throws IOException {
            byte[] one = new byte[1];
            int n = read(one, 0, 1);
            return n < 0 ? -1 : one[0] & 255;
        }
        @Override public int read(byte[] buffer, int offset, int length) throws IOException {
            if (!next()) return -1;
            int n = in.read(buffer, offset, (int) Math.min(length, left));
            if (n < 0) throw new EOFException("A conexão fechou no meio da resposta.");
            left -= n;
            if (left == 0 && line(in) == null) throw new EOFException("A conexão fechou no meio da resposta.");
            return n;
        }
    }

    // ---------- Range ----------

    /** Mesmas regras de `parseByteRange` (protocol.ts): `null` = sem Range; `INVALID` = 416. */
    static final long[] INVALID = new long[0];

    static long[] range(String header, long size) {
        if (header == null || header.isEmpty()) return null;
        Matcher match = RANGE.matcher(header.trim());
        if (!match.matches()) return INVALID;
        long start = Long.parseLong(match.group(1));
        long end = match.group(2).isEmpty() ? size - 1 : Math.min(Long.parseLong(match.group(2)), size - 1);
        return start < size && start <= end ? new long[] { start, end } : INVALID;
    }
}
