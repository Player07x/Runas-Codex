package dev.runas.codex.sync;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginHandle;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.EOFException;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import dev.runas.codex.vault.RunasVaultPlugin;
import dev.runas.codex.vault.SyncDisk;
import dev.runas.codex.vault.VaultFs;
import dev.runas.codex.vault.VaultStore;

/**
 * A casca da sincronização no Android (U127, ADR 0040), para `app/src/platform/android-sync.ts`: identidade no
 * AndroidKeyStore, servidor e cliente HTTPS com TLS 1.3 mútuo, farol UDP com `MulticastLock`, SHA-256 em lote, servir
 * e baixar arquivos (direto no disco ou pelo SAF) e o serviço em primeiro plano durante a rodada. Quem decide o que
 * pedir, responder e gravar é o núcleo na WebView; os bytes dos arquivos nunca passam pela ponte.
 */
@CapacitorPlugin(name = "RunasSync")
public class RunasSyncPlugin extends Plugin {
    private static final int PORT = 30210, BEACON_PORT = 30211, PORT_TRIES = 20;
    /** Quanto o servidor espera o núcleo responder (o primeiro `/records` pode varrer o cofre inteiro). */
    private static final long ANSWER_MINUTES = 5;
    private static final long PARTIAL_DAYS = 7;

    private final ExecutorService io = Executors.newCachedThreadPool(runnable -> {
        Thread thread = new Thread(runnable, "runas-sync-io");
        thread.setDaemon(true);
        return thread;
    });
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, CompletableFuture<SyncServer.Reply>> pending = new ConcurrentHashMap<>();
    private SyncState state;
    private SyncActivity activity;
    private SyncBeacon beacon;
    private SyncTls.Material material;
    private SyncClient client;
    private SyncServer server;
    private WifiManager.MulticastLock multicast;
    private boolean lockWanted, paused;

    @Override
    public void load() {
        File base = new File(getContext().getFilesDir(), "sync");
        state = new SyncState(base);
        activity = new SyncActivity(new SyncActivity.Hooks() {
            public void started() { SyncRoundService.start(getContext()); }
            public void stopped() { SyncRoundService.stop(); }
        }, 10_000);
        beacon = new SyncBeacon(BEACON_PORT, new SyncBeacon.Lock() {
            public void acquire() { setMulticast(true); }
            public void release() { setMulticast(false); }
        });
        io.execute(this::cleanPartials);
        Intent intent = getActivity().getIntent();
        if (pairLink(intent)) {
            // O link já foi entregue: reabrir a atividade não repete o pareamento.
            intent.setAction(Intent.ACTION_MAIN);
            intent.setData(null);
        }
    }

    // ---------- Link de pareamento (`runas://parear?…`, o QR lido pela câmera do sistema) ----------

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        pairLink(intent);
    }

    /**
     * Guarda o link até alguém ouvir (`retainUntilConsumed`): no app recém-aberto, a interface ainda não montou. O
     * `AndroidRuntime` espera o cofre abrir e despacha `runas-codex:parear` na janela, que o `SyncProvider` escuta.
     */
    private boolean pairLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return false;
        Uri data = intent.getData();
        if (data == null || !"runas".equalsIgnoreCase(data.getScheme()) || !"parear".equalsIgnoreCase(data.getHost())) return false;
        String link = data.toString();
        if (link.length() > 4096) return false;
        JSObject event = new JSObject();
        event.put("link", link);
        notifyListeners("pairLink", event, true);
        return true;
    }

    // ---------- Ciclo de vida ----------

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        synchronized (this) { paused = true; applyMulticast(); }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        synchronized (this) { paused = false; applyMulticast(); }
    }

    @Override
    protected void handleOnDestroy() {
        closeServer();
        beacon.close();
        activity.shutdown();
        synchronized (this) { if (client != null) client.close(); }
        io.shutdownNow();
        super.handleOnDestroy();
    }

    /** O Wi-Fi só entrega broadcast com a trava; com o app em segundo plano, o farol não precisa ser ouvido (S4). */
    private synchronized void setMulticast(boolean wanted) {
        lockWanted = wanted;
        applyMulticast();
    }

    private synchronized void applyMulticast() {
        boolean hold = lockWanted && !paused;
        if (hold && multicast == null) {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifi == null) return;
            multicast = wifi.createMulticastLock("RunasCodex:Farol");
            multicast.setReferenceCounted(false);
            multicast.acquire();
        } else if (!hold && multicast != null) {
            if (multicast.isHeld()) multicast.release();
            multicast = null;
        }
    }

    // ---------- Apoio ----------

    private interface Task { void run(PluginCall call) throws Exception; }

    private void background(PluginCall call, Task task) {
        io.execute(() -> {
            try {
                task.run(call);
            } catch (SyncClient.RemoteError e) {
                JSObject data = new JSObject();
                data.put("status", e.status);
                data.put("body", e.body);
                call.reject(e.getMessage(), "http", data);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    private synchronized SyncTls.Material material() throws IOException {
        if (material == null) material = SyncKeys.load();
        return material;
    }

    private synchronized SyncClient client() throws IOException {
        if (client == null) client = new SyncClient(material(), activity);
        return client;
    }

    private RunasVaultPlugin vault() throws IOException {
        PluginHandle handle = getBridge().getPlugin("RunasVault");
        if (handle == null || !(handle.getInstance() instanceof RunasVaultPlugin)) throw new IOException("O cofre não está disponível.");
        return (RunasVaultPlugin) handle.getInstance();
    }

    private static Map<String, String> strings(JSObject object) {
        Map<String, String> out = new TreeMap<>();
        if (object == null) return out;
        for (Iterator<String> keys = object.keys(); keys.hasNext(); ) {
            String key = keys.next();
            out.put(key, object.optString(key, ""));
        }
        return out;
    }

    private static long number(JSONObject object, String key) throws IOException {
        double value = object.optDouble(key, Double.NaN);
        if (!Double.isFinite(value) || value < 0 || value > 9.0e15 || value != Math.floor(value)) throw new IOException("Número inválido em “" + key + "”.");
        return (long) value;
    }

    /** `expected`: `null` = só cria; `{size, mtime}` = só se o arquivo ainda for essa versão. */
    private static VaultStore.Version version(PluginCall call, String key) throws IOException {
        if (!call.getData().has(key) || call.getData().isNull(key)) return null;
        JSObject expected = call.getObject(key);
        if (expected == null) throw new IOException("Versão inválida.");
        return new VaultStore.Version(number(expected, "size"), number(expected, "mtime"));
    }

    private static JSObject stat(VaultStore.Entry entry) {
        JSObject out = new JSObject();
        out.put("size", entry.size);
        out.put("mtime", entry.mtime);
        return out;
    }

    private File partials() { return new File(new File(getContext().getFilesDir(), "sync"), "parcial"); }

    /** O `.parcial` fica fora do cofre, por arquivo e por par (duas rodadas não escrevem no mesmo). */
    private File partial(String hash, String device) throws IOException {
        if (!hash.matches("[0-9a-f]{64}") || !device.matches("[0-9a-f]{64}")) throw new IOException("Arquivo inválido.");
        return new File(partials(), hash + "-" + device.substring(0, 16) + ".parcial");
    }

    /** Download interrompido há dias não volta mais: libera o espaço. */
    private void cleanPartials() {
        File[] files = partials().listFiles();
        if (files == null) return;
        long limit = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(PARTIAL_DAYS);
        for (File file : files) if (file.lastModified() < limit) file.delete();
    }

    // ---------- Identidade e estado ----------

    private String deviceName() {
        String name = null;
        if (Build.VERSION.SDK_INT >= 25) name = Settings.Global.getString(getContext().getContentResolver(), Settings.Global.DEVICE_NAME);
        if (name == null || name.trim().isEmpty()) name = Build.MODEL;
        name = name == null ? "" : name.replaceAll("[\\u0000-\\u001f\\u007f]", "").trim();
        if (name.length() > 64) name = name.substring(0, 64).trim();
        return name.isEmpty() ? "Android" : name;
    }

    @PluginMethod
    public void identity(PluginCall call) {
        background(call, c -> {
            JSObject out = new JSObject();
            out.put("device", material().device);
            out.put("name", deviceName());
            out.put("platform", "android");
            c.resolve(out);
        });
    }

    private String scopeVault(PluginCall call) throws IOException {
        return "vault".equals(call.getString("scope")) ? vault().syncStore(false).identity() : null;
    }

    @PluginMethod
    public void loadState(PluginCall call) {
        background(call, c -> {
            JSObject out = new JSObject();
            String text = state.load(c.getString("scope"), scopeVault(c), c.getString("name"));
            out.put("text", text == null ? JSONObject.NULL : text);
            c.resolve(out);
        });
    }

    @PluginMethod
    public void saveState(PluginCall call) {
        background(call, c -> {
            String text = c.getString("text");
            if (text == null) throw new IOException("Estado vazio.");
            state.save(c.getString("scope"), scopeVault(c), c.getString("name"), text);
            c.resolve();
        });
    }

    // ---------- Servidor ----------

    @PluginMethod
    public void listen(PluginCall call) {
        background(call, c -> {
            int port;
            synchronized (this) {
                if (server == null) {
                    SyncServer next;
                    try { next = new SyncServer(SyncTls.server(material()), this::handle, this::source, activity); } catch (GeneralSecurityException e) { throw new IOException("Não deu para preparar a conexão segura.", e); }
                    next.start(PORT, PORT_TRIES);
                    server = next;
                }
                port = server.port();
            }
            JSObject out = new JSObject();
            out.put("port", port);
            c.resolve(out);
        });
    }

    /** Um pedido de outro aparelho: vai à WebView (evento `request`) e espera `respond`. */
    private SyncServer.Reply handle(SyncServer.Incoming request) throws Exception {
        String id = UUID.randomUUID().toString();
        CompletableFuture<SyncServer.Reply> answer = new CompletableFuture<>();
        pending.put(id, answer);
        JSObject event = new JSObject();
        event.put("id", id);
        event.put("method", request.method);
        event.put("path", request.path);
        JSObject query = new JSObject();
        for (Map.Entry<String, String> entry : request.query.entrySet()) query.put(entry.getKey(), entry.getValue());
        event.put("query", query);
        event.put("body", request.body == null ? JSONObject.NULL : request.body);
        event.put("peer", request.peer);
        event.put("address", request.address);
        main.post(() -> { if (pending.containsKey(id)) notifyListeners("request", event); });
        try {
            return answer.get(ANSWER_MINUTES, TimeUnit.MINUTES);
        } catch (TimeoutException e) {
            return SyncServer.Reply.json(503, SyncHttp.errorJson("bad-request"));
        } finally {
            pending.remove(id);
        }
    }

    @PluginMethod
    public void respond(PluginCall call) {
        CompletableFuture<SyncServer.Reply> answer = pending.get(call.getString("id", ""));
        if (answer == null) { call.resolve(); return; }
        try {
            JSObject file = call.getObject("file", null);
            if (file != null) {
                String path = file.getString("path");
                if (path == null || path.isEmpty()) throw new IOException("Arquivo inválido.");
                answer.complete(SyncServer.Reply.file(path, number(file, "size"), number(file, "mtime")));
            } else {
                Integer status = call.getInt("status");
                String body = call.getString("body");
                if (status == null || status < 100 || status > 599) throw new IOException("Status inválido.");
                answer.complete(SyncServer.Reply.json(status, body == null ? "null" : body));
            }
            call.resolve();
        } catch (IOException e) {
            answer.complete(SyncServer.Reply.json(500, SyncHttp.errorJson("bad-request")));
            call.reject(e.getMessage());
        }
    }

    /** O arquivo que o núcleo mandou servir, do cofre aberto (disco ou SAF, com as mesas). */
    private SyncServer.Source source(String path) throws IOException {
        RunasVaultPlugin plugin = vault();
        VaultFs store = plugin.syncStore(false);
        File journal = plugin.syncJournal();
        VaultStore.Entry entry = SyncDisk.entry(store, journal, path);
        return new SyncServer.Source() {
            public long size() { return entry.size; }
            public long mtime() { return entry.mtime; }
            public InputStream open(long offset) throws IOException {
                InputStream in = SyncDisk.open(store, journal, path);
                try {
                    skip(in, offset);
                    return in;
                } catch (IOException e) {
                    in.close();
                    throw e;
                }
            }
        };
    }

    private static void skip(InputStream in, long offset) throws IOException {
        long left = offset;
        byte[] buffer = null;
        while (left > 0) {
            long skipped = in.skip(left);
            if (skipped > 0) { left -= skipped; continue; }
            if (buffer == null) buffer = new byte[64 * 1024];
            int n = in.read(buffer, 0, (int) Math.min(buffer.length, left));
            if (n < 0) throw new EOFException("O arquivo encolheu.");
            left -= n;
        }
    }

    private void closeServer() {
        SyncServer current;
        synchronized (this) { current = server; server = null; }
        if (current != null) current.close();
        for (CompletableFuture<SyncServer.Reply> answer : pending.values()) answer.complete(SyncServer.Reply.json(503, SyncHttp.errorJson("bad-request")));
        pending.clear();
    }

    @PluginMethod
    public void close(PluginCall call) {
        background(call, c -> {
            closeServer();
            beacon.announce(null);
            synchronized (this) { if (client != null) client.close(); }
            c.resolve();
        });
    }

    // ---------- Farol ----------

    @PluginMethod
    public void announce(PluginCall call) {
        background(call, c -> {
            String message = c.getData().isNull("message") ? null : c.getString("message");
            beacon.announce(message);
            c.resolve();
        });
    }

    @PluginMethod
    public void watchBeacons(PluginCall call) {
        background(call, c -> {
            if (Boolean.TRUE.equals(c.getBoolean("on", false))) {
                beacon.listen((message, host) -> {
                    JSObject event = new JSObject();
                    event.put("message", message);
                    event.put("host", host);
                    main.post(() -> notifyListeners("beacon", event));
                });
            } else {
                beacon.stopListening();
            }
            c.resolve();
        });
    }

    @PluginMethod
    public void addresses(PluginCall call) {
        background(call, c -> {
            JSONArray out = new JSONArray();
            for (NetworkInterface face : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!face.isUp() || face.isLoopback()) continue;
                for (InetAddress address : Collections.list(face.getInetAddresses())) {
                    if (!address.isLoopbackAddress() && SyncAddresses.allowed(address)) out.put(SyncAddresses.text(address));
                }
            }
            JSObject result = new JSObject();
            result.put("addresses", out);
            c.resolve(result);
        });
    }

    // ---------- Cliente ----------

    @PluginMethod
    public void request(PluginCall call) {
        background(call, c -> {
            SyncClient.Response response = client().request(c.getString("device", ""), c.getString("address", ""), c.getString("method", ""), c.getString("path", ""), strings(c.getObject("query", null)), c.getString("body"));
            JSObject out = new JSObject();
            out.put("status", response.status);
            out.put("body", response.body);
            c.resolve(out);
        });
    }

    /** U130: a impressão digital de quem está no endereço, sem mandar pedido (“Testar conexão”, parear pelo endereço). */
    @PluginMethod
    public void probe(PluginCall call) {
        background(call, c -> {
            SyncClient.Probe probe = client().probe(c.getString("address", ""));
            JSObject out = new JSObject();
            out.put("ok", probe.device != null);
            if (probe.device != null) out.put("device", probe.device);
            else {
                out.put("failure", probe.failure);
                if (probe.detail != null) out.put("detail", probe.detail);
            }
            c.resolve(out);
        });
    }

    /**
     * U130: os IPs de um nome digitado, pelo resolvedor do sistema (o DNS da rede ou da VPN). O núcleo recusa o IP que
     * não for da rede local ou da VPN pessoal; um nome que não existe volta vazio.
     */
    @PluginMethod
    public void resolve(PluginCall call) {
        background(call, c -> {
            String name = c.getString("name", "");
            JSONArray out = new JSONArray();
            if (SyncAddresses.isName(name)) {
                try {
                    for (InetAddress address : InetAddress.getAllByName(name)) out.put(SyncAddresses.text(address));
                } catch (java.net.UnknownHostException ignored) {
                    // Nome que esta rede não conhece.
                }
            }
            JSObject result = new JSObject();
            result.put("addresses", out);
            c.resolve(result);
        });
    }

    // ---------- Arquivos do cofre ----------

    @PluginMethod
    public void list(PluginCall call) {
        background(call, c -> {
            RunasVaultPlugin plugin = vault();
            JSONArray entries = new JSONArray();
            for (VaultStore.Entry entry : SyncDisk.list(plugin.syncStore(false), plugin.syncJournal())) {
                JSObject item = stat(entry);
                item.put("path", entry.path);
                entries.put(item);
            }
            JSObject out = new JSObject();
            out.put("entries", entries);
            c.resolve(out);
        });
    }

    // 1.11 (D4): a última lista mandada à tela (tamanho e data por caminho), para a próxima levar só as diferenças.
    private final Object listedLock = new Object();
    private String listedVault = null;
    private String listedToken = null;
    private Map<String, long[]> listed = null;

    /**
     * Como `list`, mas pela ponte vai só o que mudou desde a lista de `since` (o número que a resposta anterior trouxe):
     * os arquivos novos ou com tamanho ou data diferentes em `entries` e os que sumiram em `removed`. Sem `since`, com
     * outro número ou com outro cofre aberto, vai a lista inteira e `full` é verdadeiro.
     */
    @PluginMethod
    public void listChanges(PluginCall call) {
        background(call, c -> {
            RunasVaultPlugin plugin = vault();
            VaultFs store = plugin.syncStore(false);
            String identity = store.identity();
            List<VaultStore.Entry> current = SyncDisk.list(store, plugin.syncJournal());
            String since = c.getString("since");
            JSObject out = new JSObject();
            synchronized (listedLock) {
                boolean diff = since != null && listed != null && since.equals(listedToken) && identity != null && identity.equals(listedVault);
                Map<String, long[]> next = new HashMap<>(current.size() * 2);
                JSONArray entries = new JSONArray();
                for (VaultStore.Entry entry : current) {
                    next.put(entry.path, new long[] { entry.size, entry.mtime });
                    long[] before = diff ? listed.get(entry.path) : null;
                    if (before != null && before[0] == entry.size && before[1] == entry.mtime) continue;
                    JSObject item = stat(entry);
                    item.put("path", entry.path);
                    entries.put(item);
                }
                JSONArray removed = new JSONArray();
                if (diff) for (String path : listed.keySet()) if (!next.containsKey(path)) removed.put(path);
                listedVault = identity;
                listed = next;
                listedToken = UUID.randomUUID().toString();
                out.put("token", listedToken);
                out.put("full", !diff);
                out.put("entries", entries);
                out.put("removed", removed);
            }
            c.resolve(out);
        });
    }

    /** SHA-256 em lote, lido do disco aqui; um caminho que não deu para ler fica de fora. */
    @PluginMethod
    public void hash(PluginCall call) {
        background(call, c -> {
            RunasVaultPlugin plugin = vault();
            VaultFs store = plugin.syncStore(false);
            File journal = plugin.syncJournal();
            JSONArray paths = c.getArray("paths");
            JSObject hashes = new JSObject();
            activity.begin();
            try {
                for (int i = 0; paths != null && i < paths.length(); i++) {
                    String path = paths.getString(i);
                    try (InputStream in = SyncDisk.open(store, journal, path)) {
                        hashes.put(path, SyncClient.sha256(in));
                    } catch (IOException e) {
                        // Sumiu ou não deu para ler: o núcleo trata como “não está no disco agora”.
                    }
                }
            } finally {
                activity.end();
            }
            JSObject out = new JSObject();
            out.put("hashes", hashes);
            c.resolve(out);
        });
    }

    /** O arquivo pedido ao par: a requisição já montada pelo núcleo (`syncRequests.file`) e o que conferir. */
    private File fetch(PluginCall call) throws IOException {
        JSObject file = call.getObject("file", null);
        if (file == null) throw new IOException("Arquivo inválido.");
        String device = call.getString("device", ""), hash = file.getString("hash", "");
        File partial = partial(hash, device);
        client().download(device, call.getString("address", ""), call.getString("path", ""), strings(call.getObject("query", null)), partial, number(file, "size"), hash);
        return partial;
    }

    /** Baixa para o `.parcial`, confere o SHA-256 e publica com a versão esperada (avisa a interface como de fora). */
    @PluginMethod
    public void download(PluginCall call) {
        background(call, c -> {
            RunasVaultPlugin plugin = vault();
            VaultFs store = plugin.syncStore(true);
            String target = c.getString("target", "");
            VaultStore.Version expected = version(c, "expected");
            File partial = fetch(c);
            VaultStore.Entry entry = SyncDisk.publish(store, plugin.syncJournal(), target, partial, expected);
            partial.delete();
            c.resolve(stat(entry));
        });
    }

    /** Versão que perdeu um conflito nos dados das mesas: direto para a `.trash` do cofre. */
    @PluginMethod
    public void keep(PluginCall call) {
        background(call, c -> {
            VaultFs store = vault().syncStore(true);
            JSObject file = c.getObject("file", null);
            File partial = fetch(c);
            SyncDisk.keep(store, file.getString("path", ""), partial);
            partial.delete();
            c.resolve();
        });
    }

    /** Cópia dentro do cofre (renomeação, cópia de conflito): confere a origem e o hash e publica com a versão esperada. */
    @PluginMethod
    public void copy(PluginCall call) {
        background(call, c -> {
            RunasVaultPlugin plugin = vault();
            VaultFs store = plugin.syncStore(true);
            File journal = plugin.syncJournal();
            String from = c.getString("from", ""), to = c.getString("to", ""), hash = c.getString("hash", "");
            VaultStore.Version expectedFrom = version(c, "expectedFrom"), expected = version(c, "expected");
            if (expectedFrom == null || !hash.matches("[0-9a-f]{64}")) throw new IOException("Cópia inválida.");
            if (!VaultStore.sameVersion(SyncDisk.entry(store, journal, from), expectedFrom)) throw new IOException(from + " mudou neste aparelho.");
            File folder = partials();
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("Não deu para preparar a cópia.");
            File temp = new File(folder, "copia-" + UUID.randomUUID() + ".parcial");
            try {
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream in = SyncDisk.open(store, journal, from); FileOutputStream out = new FileOutputStream(temp)) {
                    byte[] buffer = new byte[128 * 1024];
                    int n;
                    while ((n = in.read(buffer)) >= 0) { digest.update(buffer, 0, n); out.write(buffer, 0, n); }
                    out.getFD().sync();
                }
                StringBuilder hex = new StringBuilder(64);
                for (byte b : digest.digest()) hex.append(String.format(Locale.ROOT, "%02x", b & 255));
                if (!hash.equals(hex.toString()) || !VaultStore.sameVersion(SyncDisk.entry(store, journal, from), expectedFrom)) throw new IOException(from + " mudou neste aparelho.");
                c.resolve(stat(SyncDisk.publish(store, journal, to, temp, expected)));
            } finally {
                temp.delete();
            }
        });
    }

    /** Para a `.trash` do cofre, se ainda está como o plano viu (aceita os dados das mesas). */
    @PluginMethod
    public void trash(PluginCall call) {
        background(call, c -> {
            VaultStore.Version expected = version(c, "expected");
            if (expected == null) throw new IOException("Versão inválida.");
            SyncDisk.trash(vault().syncStore(true), c.getString("path", ""), expected);
            c.resolve();
        });
    }
}
