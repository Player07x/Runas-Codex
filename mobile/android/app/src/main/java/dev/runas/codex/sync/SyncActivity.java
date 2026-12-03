package dev.runas.codex.sync;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/**
 * Quando há uma rodada andando (S4): a casca não vê o começo e o fim da rodada, que é do núcleo, mas vê o trabalho de
 * verdade (páginas de registros, arquivos baixados e servidos, SHA-256). Do primeiro trabalho até alguns segundos
 * depois do último, o Android mantém o serviço em primeiro plano, para a rodada terminar se a pessoa sair do app.
 */
final class SyncActivity {
    interface Hooks { void started(); void stopped(); }

    private final Hooks hooks;
    private final long lingerMs;
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(runnable -> {
        Thread thread = new Thread(runnable, "runas-sync-rodada");
        thread.setDaemon(true);
        return thread;
    });
    private int active;
    private boolean running;
    private ScheduledFuture<?> stopping;

    SyncActivity(Hooks hooks, long lingerMs) {
        this.hooks = hooks;
        this.lingerMs = lingerMs;
    }

    synchronized void begin() {
        active++;
        if (stopping != null) { stopping.cancel(false); stopping = null; }
        if (!running) {
            running = true;
            hooks.started();
        }
    }

    synchronized void end() {
        if (active == 0) return;
        if (--active > 0 || !running) return;
        stopping = timer.schedule(this::linger, lingerMs, TimeUnit.MILLISECONDS);
    }

    private synchronized void linger() {
        stopping = null;
        if (active > 0 || !running) return;
        running = false;
        hooks.stopped();
    }

    synchronized boolean running() { return running; }

    /** O app vai fechar: para o serviço já. */
    synchronized void shutdown() {
        if (stopping != null) stopping.cancel(false);
        stopping = null;
        active = 0;
        if (running) { running = false; hooks.stopped(); }
        timer.shutdownNow();
    }
}
