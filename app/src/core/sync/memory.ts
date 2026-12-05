import { Sha256 } from "../transfer/sha256"
import { inScope } from "./sync-index"
import { addressKind, formatAddress, parseAddress } from "./addresses"
import { SYNC_PORT, syncErrorMessage, type IncomingRequest, type SyncIdentity, type SyncReply, type SyncRequest, type SyncResponse } from "./protocol"
import type { ProbeResult, RemoteFile, ShellVault, StateScope, SyncShell, SyncTarget } from "./shell"
import type { DeviceId, FileStat, SyncFile } from "./types"

/**
 * Sincronização em memória (U125): a mesma casca dos sistemas, sem disco nem rede. Serve aos testes e ao app no
 * navegador, que ganha um “Desktop de exemplo” para conferir as telas. As mensagens passam por JSON, como na rede, e
 * cada conexão confere a impressão digital do outro lado, como o TLS faz.
 */

export const sha256Hex = (bytes: Uint8Array): string => new Sha256().update(bytes).hex()

/** Lê um arquivo do cofre para servi-lo a um par (a casca real lê do disco). */
export interface MemoryFiles { read(path: string): Promise<{ bytes: Uint8Array; size: number; mtime: number } | null> }

/** Baixa um arquivo de um par (pela rede em memória, ou direto do cofre do outro nos testes do motor). */
export type FetchFile = (file: RemoteFile) => Promise<Uint8Array>

interface MemoryFile { bytes: Uint8Array; mtime: number }

/**
 * Cofre em memória com as mesmas regras que a casca cumpre (versão esperada, conteúdo conferido pelo SHA-256, lixeira).
 */
export class MemorySyncVault implements ShellVault, MemoryFiles {
  readonly files = new Map<string, MemoryFile>()
  readonly trashed: { path: string; bytes: Uint8Array }[] = []
  /** Chamado a cada mudança, como o observador do cofre. */
  onChange: () => void = () => undefined

  constructor(readonly device: DeviceId, private readonly clock: () => number, private readonly fetch: FetchFile) {}

  private stat(path: string): FileStat | null {
    const file = this.files.get(path)
    return file ? { size: file.bytes.length, mtime: file.mtime } : null
  }

  private check(path: string, expected: FileStat | null): void {
    const current = this.stat(path)
    if (expected === null ? current !== null : !current || current.size !== expected.size || current.mtime !== expected.mtime) throw new Error(`${path} mudou neste aparelho.`)
  }

  private put(path: string, bytes: Uint8Array): FileStat {
    this.files.set(path, { bytes: bytes.slice(), mtime: this.clock() })
    this.onChange()
    return this.stat(path)!
  }

  /** Edição feita pela pessoa neste aparelho. */
  write(path: string, content: string | Uint8Array): void {
    this.put(path, typeof content === "string" ? new TextEncoder().encode(content) : content)
  }

  remove(path: string): void {
    if (this.files.delete(path)) this.onChange()
  }

  rename(from: string, to: string): void {
    const file = this.files.get(from)
    if (!file || this.files.has(to)) return
    this.files.delete(from)
    this.files.set(to, file)
    this.onChange()
  }

  text(path: string): string | undefined {
    const file = this.files.get(path)
    return file && new TextDecoder().decode(file.bytes)
  }

  /** Caminho → SHA-256 de tudo o que está no cofre (para comparar aparelhos). */
  snapshot(): Record<string, string> {
    return Object.fromEntries([...this.files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, file]) => [path, sha256Hex(file.bytes)]))
  }

  async read(path: string) {
    const file = this.files.get(path)
    return file ? { bytes: file.bytes, size: file.bytes.length, mtime: file.mtime } : null
  }

  async list(): Promise<SyncFile[]> {
    this.listings.full++
    return [...this.files].map(([path, file]) => ({ path, size: file.bytes.length, mtime: file.mtime }))
  }

  /** Quantas vezes o cofre foi listado inteiro e por caminhos (os testes conferem que a digitação não lista tudo). */
  readonly listings = { full: 0, paths: 0 }

  async listPaths(paths: string[]): Promise<SyncFile[]> {
    this.listings.paths++
    const within = inScope(paths)
    return [...this.files].filter(([path]) => within(path)).map(([path, file]) => ({ path, size: file.bytes.length, mtime: file.mtime }))
  }

  async hash(paths: string[]): Promise<Record<string, string>> {
    const result: Record<string, string> = {}
    for (const path of paths) { const file = this.files.get(path); if (file) result[path] = sha256Hex(file.bytes) }
    return result
  }

  private async fetchChecked(file: RemoteFile): Promise<Uint8Array> {
    const bytes = await this.fetch(file)
    if (bytes.length !== file.size || sha256Hex(bytes) !== file.hash) throw new Error(`${file.path} mudou no outro aparelho durante a rodada.`)
    return bytes
  }

  async download(file: RemoteFile, target: string, expected: FileStat | null): Promise<FileStat> {
    const bytes = await this.fetchChecked(file)
    this.check(target, expected)
    return this.put(target, bytes)
  }

  async copy(from: string, to: string, hash: string, expectedFrom: FileStat, expected: FileStat | null): Promise<FileStat> {
    this.check(from, expectedFrom)
    const file = this.files.get(from)!
    if (sha256Hex(file.bytes) !== hash) throw new Error(`${from} mudou neste aparelho.`)
    this.check(to, expected)
    return this.put(to, file.bytes)
  }

  async keep(file: RemoteFile): Promise<void> {
    this.trashed.push({ path: file.path, bytes: await this.fetchChecked(file) })
  }

  async readTexts(paths: string[]): Promise<Record<string, string>> {
    const result: Record<string, string> = {}
    // Como a casca: o texto inteiro, com o BOM se houver (`ignoreBOM`).
    for (const path of paths) { const file = this.files.get(path); if (file) result[path] = new TextDecoder("utf-8", { ignoreBOM: true }).decode(file.bytes) }
    return result
  }

  async writeText(path: string, text: string, expected: FileStat): Promise<FileStat> {
    this.check(path, expected)
    return this.put(path, new TextEncoder().encode(text))
  }

  async trash(path: string, expected: FileStat): Promise<void> {
    this.check(path, expected)
    this.trashed.push({ path, bytes: this.files.get(path)!.bytes })
    this.files.delete(path)
    this.onChange()
  }
}

type Handler = (request: IncomingRequest) => Promise<SyncReply>
interface Server { device: DeviceId; host: string; handler: Handler; files: MemoryFiles }
interface Node { device: DeviceId; host: string }

const wire = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T))

/** A rede local em memória: servidores por endereço, faróis e aparelhos que saem e voltam. */
export class MemorySyncNetwork {
  private readonly servers = new Map<string, Server>()
  private readonly beacons = new Map<DeviceId, { host: string; message: string }>()
  private readonly hearing = new Set<{ host: string; listener: (message: string, host: string) => void }>()
  private readonly offline = new Set<string>()
  /** U130: aparelhos que existem na rede (para a sonda dizer “recusou” em vez de “não respondeu”). */
  private readonly hosts = new Set<string>()
  /** U130: aparelhos atrás de um firewall que descarta tudo (a sonda espera e diz que não respondeu). */
  private readonly firewalled = new Set<string>()
  /** U130: nomes que a rede resolve (`notebook.local`, o nome na VPN). */
  private readonly names = new Map<string, string[]>()
  /** Requisições feitas (para os testes conferirem o que passou pela rede). */
  readonly log: { from: DeviceId; to: DeviceId; path: string }[] = []

  shell(identity: SyncIdentity, host: string, vault: ShellVault & MemoryFiles, port = SYNC_PORT): MemorySyncShell {
    this.hosts.add(host)
    return new MemorySyncShell(this, identity, host, vault, port)
  }

  /** Um firewall em `host` passa a descartar as conexões (ou volta a deixar). */
  setFirewall(host: string, on: boolean): void {
    if (on) this.firewalled.add(host)
    else this.firewalled.delete(host)
  }

  /** O nome passa a apontar para estes IPs (lista vazia: deixa de existir). */
  setName(name: string, hosts: string[]): void {
    if (hosts.length) this.names.set(name.toLowerCase(), [...hosts])
    else this.names.delete(name.toLowerCase())
  }

  /** Tira um aparelho da rede (ou devolve). */
  setOffline(host: string, offline: boolean): void {
    if (offline) this.offline.add(host)
    else { this.offline.delete(host); this.beat() }
  }

  /** Entrega de novo os faróis de agora (a casca real repete a cada 30 s). */
  beat(): void {
    for (const [, beacon] of this.beacons) this.deliver(beacon.host, beacon.message)
  }

  /** @internal */ listen(address: string, server: Server): void {
    if (this.servers.has(address)) throw new Error(`A porta de ${address} já está em uso.`)
    this.servers.set(address, server)
  }

  /** @internal */ unlisten(address: string, device: DeviceId): void {
    if (this.servers.get(address)?.device === device) this.servers.delete(address)
    this.beacons.delete(device)
  }

  /** @internal */ announce(device: DeviceId, host: string, message: string | null): void {
    if (message === null) { this.beacons.delete(device); return }
    this.beacons.set(device, { host, message })
    this.deliver(host, message)
  }

  /** @internal */ onBeacon(host: string, listener: (message: string, host: string) => void): () => void {
    const entry = { host, listener }
    this.hearing.add(entry)
    // Quem começa a ouvir recebe logo os faróis que estão no ar (o próximo chegaria em até 30 s).
    queueMicrotask(() => { for (const [, beacon] of this.beacons) if (this.hearing.has(entry) && beacon.host !== host && this.carries(beacon.host, host)) listener(beacon.message, beacon.host) })
    return () => { this.hearing.delete(entry) }
  }

  /** O farol vai de um aparelho a outro: os dois na rede, e nenhum só pela VPN (o Tailscale não leva broadcast). */
  private carries(from: string, to: string): boolean {
    return !this.offline.has(from) && !this.offline.has(to) && addressKind(from) !== "vpn" && addressKind(to) !== "vpn"
  }

  private deliver(from: string, message: string): void {
    for (const entry of [...this.hearing]) if (entry.host !== from && this.carries(from, entry.host)) entry.listener(message, from)
  }

  private server(from: Node, target: SyncTarget): Server {
    if (this.offline.has(from.host)) throw new Error("Sem rede neste aparelho.")
    const server = this.servers.get(target.address)
    if (!server || this.offline.has(server.host) || this.firewalled.has(server.host)) throw new Error(`Ninguém respondeu em ${target.address}.`)
    if (server.device !== target.device) throw new Error("O certificado do outro aparelho não confere com o pareado.")
    return server
  }

  /**
   * @internal A sonda (U130): quem está no endereço, sem conferir o certificado. Ninguém na rede ou com firewall: não
   * responde; o aparelho existe mas nada escuta na porta: recusa.
   */
  async probe(from: Node, address: string): Promise<ProbeResult> {
    const parsed = parseAddress(address)
    if (!parsed) return { ok: false, failure: "address" }
    if (this.offline.has(from.host)) return { ok: false, failure: "unreachable" }
    if (this.offline.has(parsed.host) || this.firewalled.has(parsed.host) || !this.hosts.has(parsed.host)) return { ok: false, failure: "timeout" }
    const server = this.servers.get(formatAddress(parsed.host, parsed.port))
    return server ? { ok: true, device: server.device } : { ok: false, failure: "refused" }
  }

  /** @internal */ resolve(name: string): string[] {
    return [...(this.names.get(name.toLowerCase().replace(/\.$/, "")) ?? [])]
  }

  /** @internal */ async request(from: Node, target: SyncTarget, request: SyncRequest): Promise<SyncResponse> {
    const server = this.server(from, target)
    this.log.push({ from: from.device, to: target.device, path: request.path })
    const reply = await server.handler({ ...wire(request), query: { ...request.query }, peer: from.device, address: from.host })
    if ("file" in reply) throw new Error("Resposta de arquivo para uma mensagem.")
    return { status: reply.status, body: wire(reply.body) }
  }

  /** @internal */ async fetch(from: Node, file: RemoteFile): Promise<Uint8Array> {
    const server = this.server(from, file)
    this.log.push({ from: from.device, to: file.device, path: file.request.path })
    const reply = await server.handler({ ...wire(file.request), query: { ...file.request.query }, peer: from.device, address: from.host })
    if (!("file" in reply)) throw syncErrorMessage(reply, "O outro aparelho")
    // Como a casca: confere que o disco ainda está como o índice diz antes de mandar.
    const current = await server.files.read(reply.file.path)
    if (!current || current.size !== reply.file.size || current.mtime !== reply.file.mtime) throw new Error(`${file.path} mudou no outro aparelho durante a rodada.`)
    return current.bytes.slice()
  }
}

export class MemorySyncShell implements SyncShell {
  private readonly state = new Map<string, string>()
  private address: string | null = null

  constructor(private readonly network: MemorySyncNetwork, private readonly me: SyncIdentity, readonly host: string, readonly vault: ShellVault & MemoryFiles, private readonly port: number) {}

  async identity() { return this.me }
  async loadState(scope: StateScope, name: string) { return this.state.get(`${scope}:${name}`) ?? null }
  async saveState(scope: StateScope, name: string, text: string) { this.state.set(`${scope}:${name}`, text) }

  /** O que ficou guardado (para os testes). */
  stored(scope: StateScope, name: string): string | null { return this.state.get(`${scope}:${name}`) ?? null }

  async listen(handler: Handler) {
    const address = formatAddress(this.host, this.port)
    this.network.listen(address, { device: this.me.device, host: this.host, handler, files: this.vault })
    this.address = address
    return { port: this.port }
  }

  async close() {
    if (this.address) this.network.unlisten(this.address, this.me.device)
    this.address = null
  }

  async announce(message: string | null) { this.network.announce(this.me.device, this.host, message) }
  onBeacon(listener: (message: string, host: string) => void) { return this.network.onBeacon(this.host, listener) }
  request(target: SyncTarget, request: SyncRequest) { return this.network.request({ device: this.me.device, host: this.host }, target, request) }
  async addresses() { return [this.host] }
  probe(address: string) { return this.network.probe({ device: this.me.device, host: this.host }, address) }
  async resolve(name: string) { return this.network.resolve(name) }

  /** Para criar o cofre deste aparelho antes da casca: o download passa por esta rede. */
  static fetcher(network: MemorySyncNetwork, node: { device: DeviceId; host: string }): FetchFile {
    return file => network.fetch(node, file)
  }
}
