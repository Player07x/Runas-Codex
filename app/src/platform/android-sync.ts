import { registerPlugin, type PluginListenerHandle } from "@capacitor/core"
import { errorReply, isHex64, syncErrorMessage, type IncomingRequest, type SyncIdentity, type SyncReply, type SyncRequest, type SyncResponse } from "../core/sync/protocol"
import { CONNECT_FAILURES, type ConnectFailure, type ProbeResult, type RemoteFile, type ShellVault, type StateScope, type SyncShell, type SyncTarget } from "../core/sync/shell"
import type { FileStat, SyncFile } from "../core/sync/types"

/**
 * A casca da sincronização no Android (U127, ADR 0040), sobre o plugin nativo `RunasSync`
 * (mobile/android/app/src/main/java/dev/runas/codex/sync/). O plugin faz o TLS 1.3 mútuo, o farol, o SHA-256 e os
 * arquivos; aqui só se traduz entre a `SyncShell` do núcleo e a ponte do Capacitor. Os corpos das mensagens passam
 * como texto JSON, iguais ao fio; os bytes dos arquivos nunca passam pela ponte.
 */

type Expected = { size: number; mtime: number } | null
interface NativeTarget { device: string; address: string }
interface NativeCall extends NativeTarget { method: "GET" | "POST"; path: string; query: Record<string, string>; body?: string }
interface NativeFile extends NativeCall { file: { path: string; hash: string; size: number } }
interface NativeIncoming { id: string; method: string; path: string; query: Record<string, string>; body: string | null; peer: string; address: string }
type NativeAnswer = { id: string; status: number; body: string } | { id: string; file: { path: string; size: number; mtime: number } }

export interface ListChanges { token: string; full: boolean; entries: SyncFile[]; removed: string[] }

export interface RunasSyncPlugin {
  identity(): Promise<SyncIdentity>
  loadState(options: { scope: StateScope; name: string }): Promise<{ text: string | null }>
  saveState(options: { scope: StateScope; name: string; text: string }): Promise<void>
  listen(): Promise<{ port: number }>
  close(): Promise<void>
  respond(options: NativeAnswer): Promise<void>
  announce(options: { message: string | null }): Promise<void>
  watchBeacons(options: { on: boolean }): Promise<void>
  addresses(): Promise<{ addresses: string[] }>
  request(options: NativeCall): Promise<{ status: number; body: string }>
  list(): Promise<{ entries: SyncFile[] }>
  /**
   * 1.11 (D4): a lista pelas diferenças desde a resposta de `since`: o lado nativo guarda a anterior e manda só o que
   * mudou (`entries`) e o que sumiu (`removed`). `full`: veio a lista inteira (primeira vez, outro cofre, número velho).
   */
  listChanges(options: { since?: string }): Promise<ListChanges>
  hash(options: { paths: string[] }): Promise<{ hashes: Record<string, string> }>
  download(options: NativeFile & { target: string; expected: Expected }): Promise<FileStat>
  keep(options: NativeFile): Promise<void>
  copy(options: { from: string; to: string; hash: string; expectedFrom: Expected; expected: Expected }): Promise<FileStat>
  trash(options: { path: string; expected: Expected }): Promise<void>
  /** U130: a impressão digital de quem está no endereço, sem mandar pedido. */
  probe(options: { address: string }): Promise<{ ok: boolean; device?: string; failure?: string; detail?: string }>
  /** U130: os IPs de um nome, pelo resolvedor do Android. */
  resolve(options: { name: string }): Promise<{ addresses: string[] }>
  addListener(event: "request", listener: (data: NativeIncoming) => void): Promise<PluginListenerHandle>
  addListener(event: "beacon", listener: (data: { message: string; host: string }) => void): Promise<PluginListenerHandle>
  addListener(event: "pairLink", listener: (data: { link: string }) => void): Promise<PluginListenerHandle>
}

export const RunasSync = registerPlugin<RunasSyncPlugin>("RunasSync")

/** Evento que o `SyncProvider` (PR E) escuta com um link `runas://parear?…`. */
export const PAIR_LINK_EVENT = "runas-codex:parear"

/** O hash por lote vai em pedaços, para a ponte não carregar uma lista de dezenas de milhares de caminhos de uma vez. */
const HASH_BATCH = 500

const version = (stat: FileStat | null): Expected => (stat ? { size: stat.size, mtime: stat.mtime } : null)

/** Corpo que chegou como texto: JSON ou nada. `undefined` = não era JSON. */
function parseBody(text: string | null | undefined): { ok: true; value: unknown } | { ok: false } {
  if (text === null || text === undefined || text === "") return { ok: true, value: undefined }
  try { return { ok: true, value: JSON.parse(text) as unknown } } catch { return { ok: false } }
}

const call = (target: SyncTarget, request: SyncRequest): NativeCall => ({
  device: target.device,
  address: target.address,
  method: request.method,
  path: request.path,
  query: { ...(request.query ?? {}) },
  ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
})

/** Erro de HTTP do download (o plugin manda o status e o corpo): vira a mensagem do protocolo, em português. */
function downloadError(error: unknown): unknown {
  const data = (error as { code?: string; data?: { status?: unknown; body?: unknown } } | null)
  if (data?.code !== "http" || typeof data.data?.status !== "number") return error
  const body = parseBody(typeof data.data.body === "string" ? data.data.body : null)
  return syncErrorMessage({ status: data.data.status, body: body.ok ? body.value : null }, "O outro aparelho")
}

/** A resposta da sonda conferida (o plugin é de confiança, mas o formato é o do núcleo). */
export function probeResult(raw: { ok?: unknown; device?: unknown; failure?: unknown; detail?: unknown } | null | undefined): ProbeResult {
  if (raw?.ok === true && isHex64(raw.device)) return { ok: true, device: raw.device }
  const failure = CONNECT_FAILURES.find(item => item === raw?.failure) ?? ("network" satisfies ConnectFailure)
  return { ok: false, failure, ...(typeof raw?.detail === "string" && raw.detail ? { detail: raw.detail.slice(0, 64) } : {}) }
}

class AndroidSyncVault implements ShellVault {
  constructor(private readonly plugin: RunasSyncPlugin) {}

  /** A lista como a tela a montou pelas diferenças (D4), e o número da resposta que a deixou assim. */
  private files: Map<string, SyncFile> | null = null
  private token: string | null = null
  /** Uma lista por vez: a resposta de uma diferença só vale sobre a lista que a pediu. */
  private listing: Promise<unknown> = Promise.resolve()

  list(): Promise<SyncFile[]> {
    const run = this.listing.then(() => this.refresh())
    this.listing = run.catch(() => undefined)
    return run
  }

  private async refresh(): Promise<SyncFile[]> {
    let answer: ListChanges
    try {
      answer = await this.plugin.listChanges(this.token && this.files ? { since: this.token } : {})
    } catch (error) {
      // APK sem o método novo (atualizado só pela metade, como no Live Reload): a lista inteira, como antes.
      if ((error as { code?: string } | null)?.code !== "UNIMPLEMENTED") { this.files = this.token = null; throw error }
      return (await this.plugin.list()).entries
    }
    const files = answer.full || !this.files ? new Map<string, SyncFile>() : this.files
    for (const entry of answer.entries) files.set(entry.path, { path: entry.path, size: entry.size, mtime: entry.mtime })
    for (const path of answer.removed) files.delete(path)
    this.files = files
    this.token = answer.token
    return [...files.values()]
  }

  async hash(paths: string[]) {
    const result: Record<string, string> = {}
    for (let i = 0; i < paths.length; i += HASH_BATCH) Object.assign(result, (await this.plugin.hash({ paths: paths.slice(i, i + HASH_BATCH) })).hashes)
    return result
  }

  private file(file: RemoteFile): NativeFile {
    return { ...call(file, file.request), file: { path: file.path, hash: file.hash, size: file.size } }
  }

  async download(file: RemoteFile, target: string, expected: FileStat | null) {
    try { return await this.plugin.download({ ...this.file(file), target, expected: version(expected) }) } catch (error) { throw downloadError(error) }
  }

  async copy(from: string, to: string, hash: string, expectedFrom: FileStat, expected: FileStat | null) {
    return this.plugin.copy({ from, to, hash, expectedFrom: version(expectedFrom), expected: version(expected) })
  }

  async trash(path: string, expected: FileStat) {
    await this.plugin.trash({ path, expected: version(expected) })
  }

  async keep(file: RemoteFile) {
    try { await this.plugin.keep(this.file(file)) } catch (error) { throw downloadError(error) }
  }
}

export function createAndroidSyncShell(plugin: RunasSyncPlugin = RunasSync): SyncShell {
  let me: Promise<SyncIdentity> | null = null
  let serving: Promise<PluginListenerHandle> | null = null
  const hearing = new Set<(message: string, host: string) => void>()
  let beacons: Promise<PluginListenerHandle> | null = null

  /** Pedido de outro aparelho: o núcleo responde; um arquivo o plugin serve do disco. */
  const answer = async (handler: (request: IncomingRequest) => Promise<SyncReply>, incoming: NativeIncoming): Promise<void> => {
    let reply: SyncReply
    const body = parseBody(incoming.body)
    if (!body.ok || (incoming.method !== "GET" && incoming.method !== "POST")) reply = errorReply(400, "bad-request")
    else {
      const request: IncomingRequest = { method: incoming.method, path: incoming.path, query: { ...incoming.query }, peer: incoming.peer, address: incoming.address, ...(body.value === undefined ? {} : { body: body.value }) }
      try { reply = await handler(request) } catch { reply = errorReply(500, "bad-request") }
    }
    const native: NativeAnswer = "file" in reply
      ? { id: incoming.id, file: { path: reply.file.path, size: reply.file.size, mtime: reply.file.mtime } }
      : { id: incoming.id, status: reply.status, body: JSON.stringify(reply.body ?? null) }
    await plugin.respond(native)
  }

  const stopServing = async () => {
    const handle = serving
    serving = null
    if (handle) await (await handle).remove()
  }

  return {
    identity: () => (me ??= plugin.identity().catch((error: unknown) => { me = null; throw error })),
    loadState: async (scope, name) => (await plugin.loadState({ scope, name })).text,
    saveState: async (scope, name, text) => { await plugin.saveState({ scope, name, text }) },
    vault: new AndroidSyncVault(plugin),

    async listen(handler) {
      await stopServing()
      serving = plugin.addListener("request", (incoming) => { void answer(handler, incoming).catch(() => undefined) })
      await serving
      try { return await plugin.listen() } catch (error) { await stopServing(); throw error }
    },

    async close() {
      await plugin.close()
      await stopServing()
    },

    announce: (message) => plugin.announce({ message }),

    onBeacon(listener) {
      hearing.add(listener)
      if (!beacons) {
        beacons = plugin.addListener("beacon", ({ message, host }) => { for (const each of [...hearing]) each(message, host) })
        void beacons.then(() => plugin.watchBeacons({ on: true })).catch(() => undefined)
      }
      return () => {
        if (!hearing.delete(listener) || hearing.size || !beacons) return
        const handle = beacons
        beacons = null
        void handle.then(async (h) => { await h.remove(); await plugin.watchBeacons({ on: false }) }).catch(() => undefined)
      }
    },

    async request(target, request): Promise<SyncResponse> {
      const response = await plugin.request(call(target, request))
      const body = parseBody(response.body)
      return { status: response.status, body: body.ok ? (body.value ?? null) : null }
    },

    addresses: async () => (await plugin.addresses()).addresses,

    async probe(address) {
      try { return probeResult(await plugin.probe({ address })) } catch (error) { return { ok: false, failure: "network", detail: error instanceof Error ? error.message.slice(0, 64) : "erro" } }
    },

    async resolve(name) {
      try {
        const { addresses } = await plugin.resolve({ name })
        return Array.isArray(addresses) ? addresses.filter((item): item is string => typeof item === "string").slice(0, 16) : []
      } catch {
        return []
      }
    },
  }
}

/**
 * Links `runas://parear?…` que o Android entregou (o plugin guarda até alguém ouvir). Só despacha com o cofre aberto e
 * depois desta volta do laço de eventos, para o `SyncProvider` já estar ouvindo com o cofre atual.
 */
export function createPairLinkRelay(plugin: Pick<RunasSyncPlugin, "addListener"> = RunasSync) {
  const waiting: string[] = []
  let ready = false
  const flush = () => {
    if (!ready) return
    for (const link of waiting.splice(0)) window.setTimeout(() => window.dispatchEvent(new CustomEvent(PAIR_LINK_EVENT, { detail: link })), 0)
  }
  const handle = plugin.addListener("pairLink", ({ link }) => { if (typeof link === "string") { waiting.push(link); flush() } })
  return {
    /** O cofre abriu (ou fechou): com ele aberto, os links esperando seguem. */
    setReady(value: boolean) { ready = value; flush() },
    stop() { void handle.then((h) => h.remove()).catch(() => undefined) },
  }
}
