import { lookup } from "node:dns/promises"
import { rm } from "node:fs/promises"
import { networkInterfaces } from "node:os"
import { basename, join } from "node:path"
import { isHostName } from "../../../../app/src/core/sync/addresses"
import { syncPathStatus } from "../../../../app/src/core/sync/paths"
import { errorReply, syncErrorMessage, type SyncIdentity, type SyncReply, type SyncRequest, type SyncResponse } from "../../../../app/src/core/sync/protocol"
import type { ProbeResult } from "../../../../app/src/core/sync/shell"
import type { FileStat, SyncFile } from "../../../../app/src/core/sync/types"
import { SyncBeacon, type BeaconOptions } from "./beacon"
import { cleanPartials, downloadVerified, hashSyncFiles, isSyncText, keepInTrash, listSyncFiles, listSyncPaths, locateSyncFile, publishSyncFile, readSyncTexts, stageLocalCopy, stageSyncText, trashSyncFile, type FileResponse } from "./files"
import { deviceIdentity, loadOrCreateCredentials, type DeviceCredentials } from "./identity"
import { SyncStateStore, type StateScope } from "./state"
import { DEFAULT_TIMEOUTS, SyncClient, SyncServer, type IncomingSyncRequest, type SyncTarget, type TransportTimeouts } from "./transport"

/**
 * A casca da sincronização no desktop, sem o Electron (U126, ADR 0040): identidade, estado fora do cofre, servidor e
 * cliente TLS, farol e disco. O `DesktopSync` a liga à janela pelo IPC; os testes a usam direto, com dois aparelhos no
 * loopback.
 *
 * Cada serviço de cofre pede uma sessão (`forVault`) presa ao cofre aberto naquela hora. Uma sessão nova invalida as
 * anteriores: o que o serviço do cofre antigo ainda pedir é recusado, para nada dele cair no cofre novo. A sessão 0 é
 * “o cofre aberto agora”.
 */

/** Um arquivo para baixar de um par, já conferido na entrada (o mesmo que `RemoteFile` do núcleo). */
export interface HostRemoteFile extends SyncTarget { request: SyncRequest; path: string; hash: string; size: number }

export interface SyncHostOptions {
  /** Onde ficam chave, certificado, estado e `.parcial` (fora do cofre). */
  folder: string
  /** O cofre aberto agora. */
  root(): string | null
  /** Grava no cofre na fila e no ritmo das gravações do app; recusa se o cofre trocou ou não está liberado. */
  write<T>(root: string, path: string, task: () => Promise<T>): Promise<T>
  /** Onde o servidor escuta (`::` fora do smoke e dos testes). */
  host?: string
  ports?: number[]
  beacon?: Partial<Omit<BeaconOptions, "onMessage">>
  onBeacon?(text: string, host: string): void
  timeouts?: TransportTimeouts
}

/** IPs deste aparelho (o núcleo escolhe os que valem para o QR). */
export function localAddresses(interfaces = networkInterfaces()): string[] {
  const hosts: string[] = []
  for (const list of Object.values(interfaces)) for (const item of list ?? []) if (!item.internal && !item.address.toLowerCase().startsWith("fe80:")) hosts.push(item.address)
  return hosts
}

/** Um nome que o sistema não acha logo não vai achar: a tela não fica esperando o resolvedor desistir. */
const RESOLVE_TIMEOUT = 5_000

export class SyncHost {
  private credentials: Promise<DeviceCredentials> | null = null
  private syncClient: SyncClient | null = null
  private server: SyncServer | null = null
  private starting: Promise<SyncServer> | null = null
  /** A sessão cujo serviço atende os pedidos que chegam, e quem responde. */
  private serverSession = 0
  private handler: ((request: IncomingSyncRequest) => Promise<SyncReply>) | null = null
  private readonly sessions = new Map<number, string>()
  private nextSession = 1
  private readonly beacon: SyncBeacon
  private readonly state: SyncStateStore
  private cleaned = false

  constructor(private readonly options: SyncHostOptions) {
    this.beacon = new SyncBeacon({ ...options.beacon, onMessage: (text, host) => options.onBeacon?.(text, host) })
    this.state = new SyncStateStore(options.folder)
  }

  private get partials(): string { return join(this.options.folder, "parciais") }

  private keys(): Promise<DeviceCredentials> {
    this.credentials ??= loadOrCreateCredentials(this.options.folder).catch(error => { this.credentials = null; throw error })
    return this.credentials
  }

  private async client(): Promise<SyncClient> {
    const keys = await this.keys()
    return (this.syncClient ??= new SyncClient(keys, this.options.timeouts ?? DEFAULT_TIMEOUTS))
  }

  async identity(): Promise<SyncIdentity> {
    return deviceIdentity((await this.keys()).device)
  }

  /** Uma sessão nova para o cofre aberto; as anteriores deixam de valer. */
  forVault(): number {
    const root = this.options.root()
    if (!root) throw new Error("Nenhum cofre aberto.")
    const id = this.nextSession++
    this.sessions.clear()
    this.sessions.set(id, root)
    return id
  }

  /** O cofre de uma sessão, se ainda é o aberto. */
  root(session: number): string {
    const current = this.options.root()
    if (!current) throw new Error("Nenhum cofre aberto.")
    if (session !== 0 && this.sessions.get(session) !== current) throw new Error("O cofre mudou; a sincronização reabre com o cofre novo.")
    return current
  }

  async loadState(session: number, scope: StateScope, name: string): Promise<string | null> {
    return this.state.load(scope, name, scope === "vault" ? this.root(session) : null)
  }

  async saveState(session: number, scope: StateScope, name: string, text: string): Promise<void> {
    return this.state.save(scope, name, scope === "vault" ? this.root(session) : null, text)
  }

  async list(session: number): Promise<SyncFile[]> {
    return listSyncFiles(this.root(session))
  }

  async listPaths(session: number, paths: string[]): Promise<SyncFile[]> {
    return listSyncPaths(this.root(session), paths)
  }

  async hash(session: number, paths: string[]): Promise<Record<string, string>> {
    return hashSyncFiles(this.root(session), paths)
  }

  private async fetch(file: HostRemoteFile): Promise<string> {
    const client = await this.client()
    return downloadVerified(this.partials, file, offset => client.file(file, file.request, offset), (response: FileResponse) => syncErrorMessage((response.error as SyncResponse | null) ?? { status: response.status, body: null }, "O outro aparelho"))
  }

  /** Baixa para o `.parcial`, confere e publica com a versão esperada. */
  async download(session: number, file: HostRemoteFile, target: string, expected: FileStat | null): Promise<FileStat> {
    const root = this.root(session)
    const partial = await this.fetch(file)
    // O `.parcial` só some depois de publicar: se a gravação for recusada, a próxima rodada não baixa de novo.
    return this.options.write(root, target, async () => {
      const stat = await publishSyncFile(root, target, partial, file.size, expected)
      await rm(partial, { force: true })
      return stat
    })
  }

  async copy(session: number, from: string, to: string, hash: string, expectedFrom: FileStat, expected: FileStat | null): Promise<FileStat> {
    const root = this.root(session)
    const staged = await stageLocalCopy(this.partials, root, from, hash, expectedFrom)
    try {
      return await this.options.write(root, to, () => publishSyncFile(root, to, staged, expectedFrom.size, expected))
    } finally {
      await rm(staged, { force: true })
    }
  }

  /** 1.11 (C4): o texto das notas, para juntar um conflito e guardar a base. */
  async readTexts(session: number, paths: string[]): Promise<Record<string, string>> {
    return readSyncTexts(this.root(session), paths)
  }

  /** 1.11 (C4): grava a nota juntada, se ela ainda está como o motor viu, pela mesma gravação segura do download. */
  async writeText(session: number, path: string, text: string, expected: FileStat): Promise<FileStat> {
    if (!isSyncText(path)) throw new Error(`A sincronização só junta notas e auxiliares do Tome, não “${path}”.`)
    const root = this.root(session)
    const staged = await stageSyncText(this.partials, text)
    try {
      return await this.options.write(root, path, () => publishSyncFile(root, path, staged.path, staged.size, expected))
    } finally {
      await rm(staged.path, { force: true })
    }
  }

  async trash(session: number, path: string, expected: FileStat): Promise<void> {
    const root = this.root(session)
    await this.options.write(root, path, () => trashSyncFile(root, path, expected))
  }

  async keep(session: number, file: HostRemoteFile): Promise<void> {
    const root = this.root(session)
    if (syncPathStatus(file.path, true).kind !== "sync") throw new Error(`A sincronização não guarda “${file.path}”.`)
    const partial = await this.fetch(file)
    const name = basename(file.path)
    await this.options.write(root, `.trash/${name}`, () => keepInTrash(root, partial, name))
    await rm(partial, { force: true })
  }

  /** Liga o servidor (ou só troca quem atende, se já está ligado). */
  async listen(session: number, handler: (request: IncomingSyncRequest) => Promise<SyncReply>): Promise<{ port: number }> {
    this.root(session)
    this.serverSession = session
    this.handler = handler
    if (!this.server) {
      this.starting ??= this.keys()
        .then(credentials => SyncServer.start({ credentials, ...(this.options.host ? { host: this.options.host } : {}), ...(this.options.ports ? { ports: this.options.ports } : {}), handle: request => this.incoming(request), locate: path => locateSyncFile(this.root(this.serverSession), path) }))
        .finally(() => { this.starting = null })
      this.server = await this.starting
    }
    if (!this.cleaned) {
      this.cleaned = true
      void cleanPartials(this.partials).catch(() => undefined)
    }
    return { port: this.server.port }
  }

  private incoming(request: IncomingSyncRequest): Promise<SyncReply> {
    try { this.root(this.serverSession) } catch { return Promise.resolve(errorReply(503, "folder")) }
    return this.handler ? this.handler(request) : Promise.resolve(errorReply(503, "bad-request"))
  }

  /** Só a sessão que ligou o servidor o desliga (o serviço de um cofre anterior não derruba o do cofre novo). */
  async close(session: number): Promise<void> {
    if (session !== 0 && session !== this.serverSession) return
    const server = this.server
    this.server = null
    this.handler = null
    await this.beacon.announce(null)
    await server?.close()
  }

  announce(message: string | null): Promise<void> {
    return this.beacon.announce(message)
  }

  hear(on: boolean): Promise<void> {
    return this.beacon.hear(on)
  }

  async request(target: SyncTarget, request: SyncRequest): Promise<SyncResponse> {
    return (await this.client()).request(target, request)
  }

  addresses(): string[] {
    // Servidor preso a um endereço (o loopback do `--smoke`): o QR leva esse, o único em que alguém conecta.
    const host = this.options.host
    return host && host !== "::" && host !== "0.0.0.0" ? [host] : localAddresses()
  }

  /** U130: quem está no endereço (a impressão digital), sem mandar pedido. */
  async probe(address: string): Promise<ProbeResult> {
    return (await this.client()).probe(address)
  }

  /**
   * U130: os IPs de um nome digitado, pelo resolvedor do sistema (o mesmo do navegador: `/etc/hosts`, mDNS `.local`, o
   * DNS da VPN). Só quando a pessoa digita um nome ou a rodada chega nele; o núcleo recusa o IP de fora das faixas.
   */
  async resolve(name: string): Promise<string[]> {
    if (!isHostName(name)) return []
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<string[]>(resolve => { timer = setTimeout(() => resolve([]), RESOLVE_TIMEOUT) })
    try {
      return await Promise.race([lookup(name, { all: true, verbatim: true }).then(list => list.map(item => item.address), () => []), late])
    } finally {
      clearTimeout(timer)
    }
  }

  /** Sem janela (recarregou, caiu, o app vai sair): servidor, farol e sessões param. */
  async reset(): Promise<void> {
    this.sessions.clear()
    this.serverSession = 0
    this.handler = null
    const server = this.server
    this.server = null
    await this.beacon.close()
    await server?.close()
  }

  async stop(): Promise<void> {
    await this.reset()
    this.syncClient?.close()
    this.syncClient = null
  }
}
