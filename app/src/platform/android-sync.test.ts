import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { PluginListenerHandle } from "@capacitor/core"
import { errorReply, syncRequests, type IncomingRequest, type SyncReply } from "../core/sync/protocol"

vi.mock("@capacitor/core", () => ({ registerPlugin: () => ({}) }))
import { createAndroidSyncShell, createPairLinkRelay, PAIR_LINK_EVENT, probeResult, type RunasSyncPlugin } from "./android-sync"

const DEVICE = "a".repeat(64)
const FOLDER = "0123456789abcdef0123456789abcdef"

/** O plugin nativo de mentira: guarda os ouvintes e o que a casca mandou. */
function fakePlugin() {
  const listeners = new Map<string, Set<(data: never) => void>>()
  const emit = (event: string, data: unknown) => { for (const listener of listeners.get(event) ?? []) (listener as (data: unknown) => void)(data) }
  const plugin = {
    identity: vi.fn(async () => ({ device: DEVICE, name: "Celular", platform: "android" as const })),
    loadState: vi.fn(async () => ({ text: null })),
    saveState: vi.fn(async () => undefined),
    listen: vi.fn(async () => ({ port: 30210 })),
    close: vi.fn(async () => undefined),
    respond: vi.fn(async () => undefined),
    announce: vi.fn(async () => undefined),
    watchBeacons: vi.fn(async () => undefined),
    addresses: vi.fn(async () => ({ addresses: ["192.168.0.20"] })),
    request: vi.fn(async () => ({ status: 200, body: "{\"ok\":true}" })),
    list: vi.fn(async () => ({ entries: [] })),
    hash: vi.fn(async ({ paths }: { paths: string[] }) => ({ hashes: Object.fromEntries(paths.map(path => [path, "b".repeat(64)])) })),
    download: vi.fn(async () => ({ size: 3, mtime: 10 })),
    keep: vi.fn(async () => undefined),
    copy: vi.fn(async () => ({ size: 3, mtime: 11 })),
    trash: vi.fn(async () => undefined),
    probe: vi.fn(async ({ address }: { address: string }) => (address.startsWith("192.168.0.10:") ? { ok: true, device: DEVICE } : { ok: false, failure: "refused" })),
    resolve: vi.fn(async ({ name }: { name: string }) => ({ addresses: name === "desktop.local" ? ["192.168.0.10", "fe80::1"] : [] })),
    addListener: vi.fn(async (event: string, listener: (data: never) => void): Promise<PluginListenerHandle> => {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener)
      return { remove: async () => { listeners.get(event)!.delete(listener) } }
    }),
  }
  return { plugin: plugin as unknown as RunasSyncPlugin & typeof plugin, emit, listeners }
}

describe("sonda e nomes no Android (U130)", () => {
  it("passa a impressão digital ou o motivo da sonda, e os IPs de um nome", async () => {
    const { plugin } = fakePlugin()
    const shell = createAndroidSyncShell(plugin)
    expect(await shell.probe!("192.168.0.10:30210")).toEqual({ ok: true, device: DEVICE })
    expect(await shell.probe!("192.168.0.11:30210")).toEqual({ ok: false, failure: "refused" })
    expect(plugin.probe).toHaveBeenCalledWith({ address: "192.168.0.10:30210" })
    expect(await shell.resolve!("desktop.local")).toEqual(["192.168.0.10", "fe80::1"])
    expect(await shell.resolve!("sumiu.local")).toEqual([])
    plugin.probe.mockRejectedValueOnce(new Error("sem rede"))
    expect(await shell.probe!("192.168.0.10:30210")).toEqual({ ok: false, failure: "network", detail: "sem rede" })
  })

  it("confere o formato do que o plugin devolve", () => {
    expect(probeResult({ ok: true, device: "curto" })).toEqual({ ok: false, failure: "network" })
    expect(probeResult({ ok: false, failure: "timeout" })).toEqual({ ok: false, failure: "timeout" })
    expect(probeResult({ ok: false, failure: "outro", detail: "x".repeat(100) })).toEqual({ ok: false, failure: "network", detail: "x".repeat(64) })
    expect(probeResult(null)).toEqual({ ok: false, failure: "network" })
  })
})

describe("casca da sincronização no Android", () => {
  it("leva o pedido de outro aparelho ao núcleo e devolve a resposta como JSON", async () => {
    const { plugin, emit } = fakePlugin()
    const shell = createAndroidSyncShell(plugin)
    const seen: IncomingRequest[] = []
    const handler = vi.fn(async (request: IncomingRequest): Promise<SyncReply> => {
      seen.push(request)
      return request.path.includes("/file/") ? { status: 200, file: { path: "Notas/A.md", hash: "c".repeat(64), size: 3, mtime: 7 } } : { status: 200, body: { olá: "mundo" } }
    })
    expect(await shell.listen(handler)).toEqual({ port: 30210 })
    emit("request", { id: "1", method: "POST", path: "/sync/v1/hello", query: {}, body: "{\"nome\":\"Desktop\"}", peer: DEVICE, address: "192.168.0.10" })
    await vi.waitFor(() => expect(plugin.respond).toHaveBeenCalledTimes(1))
    expect(seen[0]).toEqual({ method: "POST", path: "/sync/v1/hello", query: {}, body: { nome: "Desktop" }, peer: DEVICE, address: "192.168.0.10" })
    expect(plugin.respond).toHaveBeenCalledWith({ id: "1", status: 200, body: "{\"olá\":\"mundo\"}" })
    // Arquivo: o plugin serve do disco; pela ponte só vão caminho, tamanho e data.
    emit("request", { id: "2", method: "GET", path: `/sync/v1/file/${"c".repeat(64)}`, query: { folder: FOLDER, path: "Notas/A.md" }, body: null, peer: DEVICE, address: "192.168.0.10" })
    await vi.waitFor(() => expect(plugin.respond).toHaveBeenCalledTimes(2))
    expect(seen[1]!.body).toBeUndefined()
    expect(plugin.respond).toHaveBeenLastCalledWith({ id: "2", file: { path: "Notas/A.md", size: 3, mtime: 7 } })
  })

  it("recusa corpo que não é JSON sem chamar o núcleo, e erro do núcleo vira 500", async () => {
    const { plugin, emit } = fakePlugin()
    const shell = createAndroidSyncShell(plugin)
    const handler = vi.fn(async (): Promise<SyncReply> => { throw new Error("quebrou") })
    await shell.listen(handler)
    emit("request", { id: "1", method: "POST", path: "/sync/v1/hello", query: {}, body: "{quebrado", peer: DEVICE, address: "192.168.0.10" })
    await vi.waitFor(() => expect(plugin.respond).toHaveBeenCalledTimes(1))
    expect(handler).not.toHaveBeenCalled()
    expect(plugin.respond).toHaveBeenCalledWith({ id: "1", status: 400, body: JSON.stringify(errorReply(400, "bad-request").body) })
    emit("request", { id: "2", method: "GET", path: "/sync/v1/pair/status", query: {}, body: null, peer: DEVICE, address: "192.168.0.10" })
    await vi.waitFor(() => expect(plugin.respond).toHaveBeenCalledTimes(2))
    expect(plugin.respond).toHaveBeenLastCalledWith({ id: "2", status: 500, body: JSON.stringify(errorReply(500, "bad-request").body) })
  })

  it("fechar para o servidor e solta o ouvinte dos pedidos", async () => {
    const { plugin, listeners } = fakePlugin()
    const shell = createAndroidSyncShell(plugin)
    await shell.listen(async () => ({ status: 200, body: {} }))
    expect(listeners.get("request")!.size).toBe(1)
    await shell.close()
    expect(plugin.close).toHaveBeenCalled()
    expect(listeners.get("request")!.size).toBe(0)
  })

  it("manda o pedido com o corpo em JSON e lê a resposta", async () => {
    const { plugin } = fakePlugin()
    const shell = createAndroidSyncShell(plugin)
    const target = { device: DEVICE, address: "192.168.0.10:30210" }
    const response = await shell.request(target, syncRequests.records(FOLDER, 5, null))
    expect(plugin.request).toHaveBeenCalledWith({ ...target, method: "GET", path: "/sync/v1/records", query: { folder: FOLDER, since: "5", limit: "2000" } })
    expect(response).toEqual({ status: 200, body: { ok: true } })
    plugin.request.mockResolvedValueOnce({ status: 403, body: "não é json" })
    await shell.request(target, syncRequests.changed({ folder: FOLDER, index: "idx", seq: 2 }))
    expect(plugin.request).toHaveBeenLastCalledWith({ ...target, method: "POST", path: "/sync/v1/changed", query: {}, body: JSON.stringify({ folder: FOLDER, index: "idx", seq: 2 }) })
  })

  it("erro de HTTP no download vira a mensagem do protocolo em português", async () => {
    const { plugin } = fakePlugin()
    const shell = createAndroidSyncShell(plugin)
    plugin.download.mockRejectedValueOnce(Object.assign(new Error("O outro aparelho respondeu com erro (409)."), { code: "http", data: { status: 409, body: JSON.stringify(errorReply(409, "changed").body) } }))
    const hash = "d".repeat(64)
    const file = { device: DEVICE, address: "192.168.0.10:30210", request: syncRequests.file(FOLDER, hash, "Notas/A.md"), path: "Notas/A.md", hash, size: 3 }
    await expect(shell.vault.download(file, "Notas/A.md", null)).rejects.toThrow("mudou")
    expect(plugin.download).toHaveBeenCalledWith({ device: DEVICE, address: "192.168.0.10:30210", method: "GET", path: `/sync/v1/file/${hash}`, query: { folder: FOLDER, path: "Notas/A.md" }, file: { path: "Notas/A.md", hash, size: 3 }, target: "Notas/A.md", expected: null })
    await shell.vault.download(file, "Notas/A.md", { size: 2, mtime: 9 })
    expect(plugin.download).toHaveBeenLastCalledWith(expect.objectContaining({ expected: { size: 2, mtime: 9 } }))
  })

  it("calcula o SHA-256 em lotes e repassa lixeira, cópia e guarda", async () => {
    const { plugin } = fakePlugin()
    const shell = createAndroidSyncShell(plugin)
    const paths = Array.from({ length: 1201 }, (_, i) => `Notas/${i}.md`)
    const hashes = await shell.vault.hash(paths)
    expect(Object.keys(hashes)).toHaveLength(1201)
    expect(plugin.hash).toHaveBeenCalledTimes(3)
    await shell.vault.trash(".runas/mesas/porto/mesa.json", { size: 2, mtime: 5 })
    expect(plugin.trash).toHaveBeenCalledWith({ path: ".runas/mesas/porto/mesa.json", expected: { size: 2, mtime: 5 } })
    expect(await shell.vault.copy("a.md", "b.md", "e".repeat(64), { size: 3, mtime: 1 }, null)).toEqual({ size: 3, mtime: 11 })
    expect(plugin.copy).toHaveBeenCalledWith({ from: "a.md", to: "b.md", hash: "e".repeat(64), expectedFrom: { size: 3, mtime: 1 }, expected: null })
  })

  it("liga o farol uma vez para vários ouvintes e desliga com o último", async () => {
    const { plugin, emit } = fakePlugin()
    const shell = createAndroidSyncShell(plugin)
    const first = vi.fn(), second = vi.fn()
    const stopFirst = shell.onBeacon(first), stopSecond = shell.onBeacon(second)
    await vi.waitFor(() => expect(plugin.watchBeacons).toHaveBeenCalledWith({ on: true }))
    emit("beacon", { message: "{}", host: "192.168.0.10" })
    expect(first).toHaveBeenCalledWith("{}", "192.168.0.10")
    expect(second).toHaveBeenCalledWith("{}", "192.168.0.10")
    stopFirst()
    expect(plugin.watchBeacons).toHaveBeenCalledTimes(1)
    stopSecond()
    await vi.waitFor(() => expect(plugin.watchBeacons).toHaveBeenLastCalledWith({ on: false }))
  })

  it("a identidade é pedida uma vez e tentada de novo se falhou", async () => {
    const { plugin } = fakePlugin()
    plugin.identity.mockRejectedValueOnce(new Error("A sincronização precisa do Android 10 ou mais novo (TLS 1.3)."))
    const shell = createAndroidSyncShell(plugin)
    await expect(shell.identity()).rejects.toThrow("Android 10")
    expect((await shell.identity()).device).toBe(DEVICE)
    await shell.identity()
    expect(plugin.identity).toHaveBeenCalledTimes(2)
  })
})

describe("link de pareamento do Android", () => {
  const events: string[] = []
  const listener = (event: Event) => events.push((event as CustomEvent<string>).detail)
  // Os testes rodam no Node: a janela é um EventTarget com o `setTimeout` do Node.
  beforeEach(() => {
    events.length = 0
    vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout: globalThis.setTimeout }))
    window.addEventListener(PAIR_LINK_EVENT, listener)
  })
  afterEach(() => vi.unstubAllGlobals())

  it("espera o cofre abrir e despacha o link na janela depois desta volta", async () => {
    const { plugin, emit } = fakePlugin()
    const relay = createPairLinkRelay(plugin)
    await vi.waitFor(() => expect(plugin.addListener).toHaveBeenCalledWith("pairLink", expect.any(Function)))
    emit("pairLink", { link: "runas://parear?d=1" })
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(events).toEqual([])
    relay.setReady(true)
    expect(events).toEqual([]) // ainda nesta volta: o SyncProvider pode estar trocando de ouvinte
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(events).toEqual(["runas://parear?d=1"])
    emit("pairLink", { link: "runas://parear?d=2" })
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(events).toEqual(["runas://parear?d=1", "runas://parear?d=2"])
    relay.stop()
  })
})

describe("lista do cofre pelas diferenças (1.11, D4)", () => {
  const entry = (path: string, size = 1, mtime = 1) => ({ path, size, mtime })

  it("monta a lista a partir do que mudou desde a anterior, sem a ponte carregar o cofre inteiro", async () => {
    const { plugin } = fakePlugin()
    const answers = [
      { token: "t1", full: true, entries: [entry("a.md"), entry("b.md"), entry("c.md")], removed: [] },
      { token: "t2", full: false, entries: [entry("b.md", 2, 5), entry("d.md")], removed: ["c.md"] },
      { token: "t3", full: false, entries: [], removed: [] },
    ]
    const listChanges = vi.fn(async () => answers.shift()!)
    Object.assign(plugin, { listChanges })
    const shell = createAndroidSyncShell(plugin)
    const sorted = (files: { path: string }[]) => [...files].sort((a, b) => a.path.localeCompare(b.path))
    expect(sorted(await shell.vault.list()).map(file => file.path)).toEqual(["a.md", "b.md", "c.md"])
    expect(sorted(await shell.vault.list())).toEqual([entry("a.md"), entry("b.md", 2, 5), entry("d.md")])
    expect(sorted(await shell.vault.list())).toHaveLength(3)
    expect(listChanges.mock.calls.map(call => (call as unknown[])[0])).toEqual([{}, { since: "t1" }, { since: "t2" }])
    expect(plugin.list).not.toHaveBeenCalled()
  })

  it("com a lista inteira de novo (outro cofre aberto), esquece a anterior", async () => {
    const { plugin } = fakePlugin()
    const answers = [
      { token: "t1", full: true, entries: [entry("a.md")], removed: [] },
      { token: "x1", full: true, entries: [entry("outro.md")], removed: [] },
    ]
    Object.assign(plugin, { listChanges: vi.fn(async () => answers.shift()!) })
    const shell = createAndroidSyncShell(plugin)
    await shell.vault.list()
    expect((await shell.vault.list()).map(file => file.path)).toEqual(["outro.md"])
  })

  it("falhou no meio: a próxima pede a lista inteira; APK sem o método novo usa a lista antiga", async () => {
    const { plugin } = fakePlugin()
    const listChanges = vi.fn()
      .mockResolvedValueOnce({ token: "t1", full: true, entries: [entry("a.md")], removed: [] })
      .mockRejectedValueOnce(new Error("disco"))
      .mockResolvedValueOnce({ token: "t2", full: true, entries: [entry("a.md")], removed: [] })
      .mockRejectedValueOnce(Object.assign(new Error("não implementado"), { code: "UNIMPLEMENTED" }))
    Object.assign(plugin, { listChanges })
    plugin.list.mockResolvedValue({ entries: [entry("velho.md")] } as never)
    const shell = createAndroidSyncShell(plugin)
    await shell.vault.list()
    await expect(shell.vault.list()).rejects.toThrow("disco")
    await shell.vault.list()
    expect(listChanges.mock.calls[2]![0]).toEqual({})
    expect((await shell.vault.list()).map(file => file.path)).toEqual(["velho.md"])
  })
})
