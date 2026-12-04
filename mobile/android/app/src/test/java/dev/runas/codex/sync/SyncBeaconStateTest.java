package dev.runas.codex.sync;

import static org.junit.Assert.*;

import java.io.File;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class SyncBeaconStateTest {
    @Rule public TemporaryFolder temp = new TemporaryFolder();

    private static int freeUdpPort() throws IOException {
        try (DatagramSocket socket = new DatagramSocket(0)) { return socket.getLocalPort(); }
    }

    @Test public void farolOuveComATravaEDescartaMensagemGrande() throws Exception {
        AtomicInteger locked = new AtomicInteger();
        int port = freeUdpPort();
        SyncBeacon beacon = new SyncBeacon(port, new SyncBeacon.Lock() {
            public void acquire() { locked.incrementAndGet(); }
            public void release() { locked.decrementAndGet(); }
        });
        BlockingQueue<String[]> heard = new ArrayBlockingQueue<>(4);
        beacon.listen((message, host) -> heard.add(new String[] { message, host }));
        assertEquals(1, locked.get());
        try (DatagramSocket sender = new DatagramSocket()) {
            byte[] big = new byte[SyncBeacon.MAX_MESSAGE + 1];
            sender.send(new DatagramPacket(big, big.length, InetAddress.getLoopbackAddress(), port));
            byte[] bytes = "{\"runas\":\"sync\"}".getBytes(StandardCharsets.UTF_8);
            sender.send(new DatagramPacket(bytes, bytes.length, InetAddress.getLoopbackAddress(), port));
        }
        String[] first = heard.poll(5, TimeUnit.SECONDS);
        assertNotNull(first);
        assertEquals("{\"runas\":\"sync\"}", first[0]);
        assertEquals("127.0.0.1", first[1]);
        assertNull(heard.poll(200, TimeUnit.MILLISECONDS));
        beacon.stopListening();
        assertEquals(0, locked.get());
        assertFalse(beacon.listening());
        beacon.close();
    }

    @Test public void farolRecusaMensagemGrandeParaAnunciar() {
        SyncBeacon beacon = new SyncBeacon(1, new SyncBeacon.Lock() { public void acquire() {} public void release() {} });
        char[] big = new char[SyncBeacon.MAX_MESSAGE + 1];
        java.util.Arrays.fill(big, 'a');
        assertThrows(IllegalArgumentException.class, () -> beacon.announce(new String(big)));
        beacon.close();
        assertFalse(SyncBeacon.broadcasts().isEmpty());
    }

    @Test public void estadoDoAparelhoEDeCadaCofreFicamSeparados() throws Exception {
        File base = temp.newFolder();
        SyncState state = new SyncState(base);
        assertNull(state.load("device", null, "aparelhos"));
        state.save("device", null, "aparelhos", "[1]");
        state.save("vault", "/storage/emulated/0/Cofre A", "indice", "{\"a\":1}");
        state.save("vault", "content://tree/Cofre B", "indice", "{\"b\":2}");
        assertEquals("[1]", state.load("device", null, "aparelhos"));
        assertEquals("{\"a\":1}", state.load("vault", "/storage/emulated/0/Cofre A", "indice"));
        assertEquals("{\"b\":2}", state.load("vault", "content://tree/Cofre B", "indice"));
        state.save("vault", "/storage/emulated/0/Cofre A", "indice", "{\"a\":3}");
        assertEquals("{\"a\":3}", state.load("vault", "/storage/emulated/0/Cofre A", "indice"));
        assertThrows(IOException.class, () -> state.load("vault", null, "indice"));
        assertThrows(IOException.class, () -> state.save("device", null, "../fora", "x"));
        assertThrows(IOException.class, () -> state.save("outro", null, "x", "x"));
        // Nenhum temporário fica para trás.
        try (java.util.stream.Stream<java.nio.file.Path> files = java.nio.file.Files.walk(base.toPath())) {
            assertEquals(0, files.filter(path -> path.getFileName().toString().endsWith(".tmp")).count());
        }
    }
}
