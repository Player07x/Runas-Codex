package dev.runas.codex.sync;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Endereços que a casca aceita (ADR 0040): loopback, faixas privadas, a faixa da VPN pessoal (100.64.0.0/10) e o
 * IPv6 local (fc00::/7). O núcleo (`app/src/core/sync/addresses.ts`) confere de novo, com a opção da VPN; aqui é a
 * segunda porta, para nada de fora nem chegar ao TLS.
 */
final class SyncAddresses {
    private static final Pattern ADDRESS = Pattern.compile("^(?:\\[([0-9a-fA-F:]{2,39})\\]|(\\d{1,3}(?:\\.\\d{1,3}){3})):(\\d{1,5})$");

    private SyncAddresses() {}

    static boolean allowed(InetAddress address) {
        if (address == null) return false;
        if (address.isLoopbackAddress()) return true;
        byte[] b = address.getAddress();
        if (b.length == 16 && isMapped(b)) b = new byte[] { b[12], b[13], b[14], b[15] };
        if (b.length == 4) {
            int a = b[0] & 255, c = b[1] & 255;
            return a == 10 || (a == 172 && c >= 16 && c <= 31) || (a == 192 && c == 168) || (a == 100 && c >= 64 && c <= 127);
        }
        return b.length == 16 && (b[0] & 0xfe) == 0xfc;
    }

    private static boolean isMapped(byte[] b) {
        for (int i = 0; i < 10; i++) if (b[i] != 0) return false;
        return (b[10] & 255) == 255 && (b[11] & 255) == 255;
    }

    /** `192.168.0.12:30210` ou `[fd7a::1]:30210`; só IP escrito (nunca um nome, para não consultar DNS) e numa faixa aceita. */
    static InetSocketAddress parse(String text) throws IOException {
        Matcher match = ADDRESS.matcher(text == null ? "" : text.trim());
        if (!match.matches()) throw new IOException("Endereço inválido: " + text);
        String host = match.group(1) != null ? match.group(1) : match.group(2);
        int port = Integer.parseInt(match.group(3));
        if (port < 1 || port > 65535) throw new IOException("Endereço inválido: " + text);
        if (match.group(2) != null) for (String part : host.split("\\.")) if (Integer.parseInt(part) > 255) throw new IOException("Endereço inválido: " + text);
        InetAddress address = InetAddress.getByName(host); // IP escrito: o Java só converte, sem DNS
        if (!allowed(address)) throw new IOException("A sincronização só conversa com a rede local e a VPN pessoal.");
        return new InetSocketAddress(address, port);
    }

    private static final Pattern NAME = Pattern.compile("^(?=.{1,253}\\.?$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\\.?$");

    /** U130: nome de aparelho digitado (`notebook.local`, o nome na VPN), como `isHostName` do núcleo; nunca um IP. */
    static boolean isName(String text) {
        if (text == null) return false;
        String name = text.toLowerCase(java.util.Locale.ROOT);
        if (!NAME.matcher(name).matches()) return false;
        String[] labels = name.replaceAll("\\.$", "").split("\\.");
        return !labels[labels.length - 1].matches("\\d+");
    }

    /** O IP como o núcleo lê (`normalizeHost` desfaz o IPv4 mapeado e a zona). */
    static String text(InetAddress address) {
        String host = address.getHostAddress();
        int zone = host.indexOf('%');
        return zone >= 0 ? host.substring(0, zone) : host;
    }
}
