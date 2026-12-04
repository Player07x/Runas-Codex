package dev.runas.codex.sync;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/**
 * Farol da sincronização na rede local (UDP 30211): manda a mensagem do núcleo (`beaconMessage`) por broadcast IPv4 a
 * cada 30 s e escuta a dos outros aparelhos. No Android, o Wi-Fi descarta broadcast sem um `MulticastLock`: quem
 * escuta segura a trava (`Lock`) só enquanto ouve.
 */
final class SyncBeacon {
    static final int MAX_MESSAGE = 1024;
    static final long EVERY_MS = 30_000;

    interface Listener { void heard(String message, String host); }
    interface Lock { void acquire(); void release(); }

    private final int port;
    private final Lock lock;
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(runnable -> {
        Thread thread = new Thread(runnable, "runas-sync-farol");
        thread.setDaemon(true);
        return thread;
    });
    private volatile String message;
    private ScheduledFuture<?> repeating;
    private DatagramSocket receiver;
    private Listener listener;
    private boolean closed;

    SyncBeacon(int port, Lock lock) {
        this.port = port;
        this.lock = lock;
    }

    /** Mensagem do farol; `null` para de anunciar. Mudou: manda já, sem esperar os 30 s. */
    synchronized void announce(String text) {
        if (closed) return;
        if (text != null && text.getBytes(StandardCharsets.UTF_8).length > MAX_MESSAGE) throw new IllegalArgumentException("Farol grande demais.");
        message = text;
        if (repeating != null) { repeating.cancel(false); repeating = null; }
        if (text != null) repeating = timer.scheduleWithFixedDelay(this::send, 0, EVERY_MS, TimeUnit.MILLISECONDS);
    }

    private void send() {
        String text = message;
        if (text == null) return;
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        try (DatagramSocket socket = new DatagramSocket()) {
            socket.setBroadcast(true);
            for (InetAddress target : broadcasts()) {
                try { socket.send(new DatagramPacket(bytes, bytes.length, target, port)); } catch (IOException ignored) { /* interface caiu: as outras seguem */ }
            }
        } catch (SocketException ignored) {
            // Sem rede agora: tenta de novo daqui a 30 s.
        }
    }

    /** 255.255.255.255 e o broadcast de cada interface IPv4 ligada (Wi-Fi, hotspot, cabo). */
    static List<InetAddress> broadcasts() {
        Set<InetAddress> out = new LinkedHashSet<>();
        try { out.add(InetAddress.getByAddress(new byte[] { (byte) 255, (byte) 255, (byte) 255, (byte) 255 })); } catch (IOException ignored) { /* endereço fixo */ }
        try {
            for (NetworkInterface face : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!face.isUp() || face.isLoopback()) continue;
                for (InterfaceAddress address : face.getInterfaceAddresses()) {
                    InetAddress broadcast = address.getBroadcast();
                    if (broadcast instanceof Inet4Address && SyncAddresses.allowed(address.getAddress())) out.add(broadcast);
                }
            }
        } catch (SocketException | NullPointerException ignored) {
            // Sem a lista de interfaces, fica o broadcast geral.
        }
        return new ArrayList<>(out);
    }

    /** Começa a ouvir (ou troca quem ouve). */
    synchronized void listen(Listener next) throws IOException {
        if (closed) throw new IOException("O farol já fechou.");
        listener = next;
        if (receiver != null) return;
        DatagramSocket socket = new DatagramSocket(null);
        socket.setReuseAddress(true);
        socket.setBroadcast(true);
        socket.bind(new InetSocketAddress(port));
        receiver = socket;
        lock.acquire();
        Thread thread = new Thread(() -> receive(socket), "runas-sync-farol-escuta");
        thread.setDaemon(true);
        thread.start();
    }

    private void receive(DatagramSocket socket) {
        byte[] buffer = new byte[MAX_MESSAGE + 1];
        while (!socket.isClosed()) {
            DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
            try { socket.receive(packet); } catch (IOException e) { if (socket.isClosed()) return; continue; }
            if (packet.getLength() > MAX_MESSAGE || !SyncAddresses.allowed(packet.getAddress())) continue;
            Listener current;
            synchronized (this) { current = receiver == socket ? listener : null; }
            if (current != null) current.heard(new String(packet.getData(), packet.getOffset(), packet.getLength(), StandardCharsets.UTF_8), SyncAddresses.text(packet.getAddress()));
        }
    }

    synchronized void stopListening() {
        listener = null;
        if (receiver == null) return;
        receiver.close();
        receiver = null;
        lock.release();
    }

    synchronized boolean listening() { return receiver != null; }

    synchronized void close() {
        stopListening();
        message = null;
        if (repeating != null) repeating.cancel(false);
        repeating = null;
        closed = true;
        timer.shutdownNow();
    }
}
