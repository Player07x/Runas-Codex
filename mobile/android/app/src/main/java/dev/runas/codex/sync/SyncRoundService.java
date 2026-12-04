package dev.runas.codex.sync;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import dev.runas.codex.MainActivity;
import dev.runas.codex.R;

/**
 * Serviço em primeiro plano durante a rodada (S4, ADR 0040): se a pessoa sair do app no meio, a rodada termina em vez
 * de o Android congelar o processo. Só começa com o app aberto (o Android recusa em segundo plano) e para sozinho
 * pouco depois do último arquivo. Fechar o app pela lista de recentes encerra tudo (`stopWithTask`).
 */
public class SyncRoundService extends Service {
    private static final String CHANNEL = "runas-sync";
    private static final int NOTIFICATION = 7302;
    /** Teto de uma rodada sob o serviço; o Android 15 limita `dataSync` a 6 h por dia. */
    private static final long MAX_MS = 60L * 60 * 1000;
    private static volatile boolean wanted;
    private static volatile SyncRoundService running;
    private PowerManager.WakeLock cpu;
    private WifiManager.WifiLock wifi;
    private final Handler main = new Handler(Looper.getMainLooper());

    /** Pede o serviço; devolve `false` se o Android recusou (app em segundo plano). */
    static boolean start(Context context) {
        wanted = true;
        if (running != null) return true;
        try {
            ContextCompat.startForegroundService(context, new Intent(context, SyncRoundService.class));
            return true;
        } catch (RuntimeException e) {
            // ForegroundServiceStartNotAllowedException (Android 12+): a rodada segue enquanto o processo viver.
            wanted = false;
            return false;
        }
    }

    /** Sem `stopService`: parar antes de `startForeground` derruba o app no Android 8+. O serviço para a si mesmo. */
    static void stop() {
        wanted = false;
        SyncRoundService service = running;
        if (service != null) service.main.post(service::finish);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        running = this;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Sincronização", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Aparece enquanto o cofre troca arquivos com os seus aparelhos.");
            channel.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_runa)
            .setContentTitle("Sincronizando o cofre")
            .setContentText("Trocando arquivos com os seus aparelhos na rede local.")
            .setContentIntent(open)
            .setOngoing(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(NOTIFICATION, notification);
        if (cpu == null) {
            cpu = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RunasCodex:Sincronizacao");
            cpu.setReferenceCounted(false);
            cpu.acquire(MAX_MS);
            WifiManager manager = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            if (manager != null) {
                wifi = manager.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "RunasCodex:Sincronizacao");
                wifi.setReferenceCounted(false);
                wifi.acquire();
            }
            main.postDelayed(this::expire, MAX_MS);
        }
        // Pediram para parar antes de o serviço subir: sobe (o Android exige) e já para.
        if (!wanted) finish();
        return START_NOT_STICKY;
    }

    /** Passou do teto: solta o serviço mesmo com trabalho andando (a rodada segue enquanto o app estiver aberto). */
    private void expire() {
        wanted = false;
        finish();
    }

    private void finish() {
        if (wanted && running == this) return;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onTimeout(int startId, int fgsType) {
        // Android 15: o tempo de `dataSync` do dia acabou.
        expire();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        expire();
    }

    @Override
    public void onDestroy() {
        if (running == this) running = null;
        main.removeCallbacksAndMessages(null);
        if (cpu != null && cpu.isHeld()) cpu.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
