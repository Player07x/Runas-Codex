import { addressKind, formatAddress, hostAllowed, normalizeHost, parseTypedAddress, syncAddress, typedText, type AddressOptions, type TypedAddress } from "./addresses"
import { certificateMessage, connectFailureMessage, TYPED_ADDRESS_HELP, type ConnectionProblem, type ConnectionTest } from "./connection"
import { addTypedAddress, MAX_MANUAL_ADDRESSES, parseDevices, parseFolder, rememberAddress, removeTypedAddress, serializeDevices, serializeFolder, type PairedDevice } from "./devices"
import { SyncEngine, type EngineMetrics, type PullOptions, type SyncPeer, type SyncVault } from "./engine"
import { commitmentOf, newNonce, newToken, PAIRING_TTL, pairedFolder, pairingCode, pairingLink, parseConfirm, parsePairStart, parsePairStartReply, parsePairState, parseReveal, systemRandom, type PairStartReply, type PairState, type RandomBytes } from "./pairing"
import { syncPathStatus } from "./paths"
import { stateBaseStore } from "./bases"
import { recordSyncIndexSave, recordSyncScan } from "./scan-log"
import { otherSynchronizer, type FirstSyncPreview } from "./preview"
import { beaconMessage, errorCode, errorReply, parseBeacon, parseChanged, parseHello, parseRecordBatch, protocolProblem, routeOf, SYNC_PORT, SYNC_PROTOCOL, syncErrorMessage, SyncRemoteError, syncRequests, type Hello, type IncomingRequest, type SyncIdentity, type SyncReply, type SyncResponse } from "./protocol"
import type { ProbeResult, RemoteFile, ShellVault, SyncShell, SyncTarget } from "./shell"
import type { DeviceId, FileStat, SyncProblem, WireRecord } from "./types"

/**
 * A sincronização de um cofre neste aparelho (U125): junta o motor (engine.ts), o protocolo e o pareamento sobre a
 * casca. Atende os pares (`handle`), faz as rodadas, avisa os pares quando o cofre muda e conduz o pareamento nos
 * dois papéis. As telas (PR E) só leem `status()` e chamam os métodos públicos.
 */

export interface Timers { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void }
const systemTimers: Timers = { set: (callback, ms) => setTimeout(callback, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }

export interface SyncServiceOptions {
  /** Versão do app, para o outro aparelho mostrar “atualize”. */
  app: string
  /** “Incluir as mesas do VTT” neste aparelho. */
  includeWorlds: boolean
  /** “Sincronizar sozinho”: rodada quando um par aparece ou avisa que mudou, e aviso aos pares quando este cofre muda. */
  auto: boolean
  /** Aceitar a faixa da VPN pessoal (100.64.0.0/10). */
  vpn: boolean
  /** Caminhos que não podem mudar agora (mesa aberta, sala ligada). */
  busy?: (path: string) => boolean
  now?: () => number
  timers?: Timers
  random?: RandomBytes
  /** Espera entre as consultas do convidado enquanto o anfitrião não confirma. */
  pollMs?: number
}

/**
 * Juntar as mudanças do cofre antes de varrer e avisar os pares: espera a pessoa parar de digitar (o salvamento
 * automático grava a cada pausa), mas não mais que `VAULT_MAX_WAIT` desde a primeira mudança (1.11, D2).
 */
const VAULT_DEBOUNCE = 3000
const VAULT_MAX_WAIT = 30_000
/** Sem mudanças por este tempo, o índice que mudou numa varredura é gravado (as rodadas gravam no fim). */
const SAVE_IDLE = 30_000
/** Juntar avisos e faróis antes de puxar. */
const PULL_DEBOUNCE = 300
/** Rodada de garantia com “Sincronizar sozinho”. */
const PERIODIC = 10 * 60_000
/** O farol se repete a cada 30 s: sem ouvir por 3 min, o par está fora. */
const ONLINE_FOR = 3 * 60_000
const DISCOVERED_FOR = 90_000
/** A tela é avisada no máximo 4 vezes por segundo (1.11, D3): a primeira mudança na hora, as outras juntas no fim. */
const EMIT_EVERY = 250

export interface PeerStatus extends PairedDevice {
  online: boolean
  /** Endereço em uso (farol ou o último que respondeu). */
  address: string | null
  syncing: boolean
  error: string | null
  /** Exclusão em massa vinda deste par, esperando a pessoa decidir (`allowDeletions` ou `keepFiles`). */
  paused: string[] | null
  /** `postponed`: o que ficou para depois na última rodada (mesa aberta neste aparelho). */
  last: { applied: number; deferred: number; failed: { path: string; error: string }[]; postponed: string[] } | null
}

/** Aparelho com “Adicionar aparelho” aberto na rede local (a lista do pareamento). */
export interface DiscoveredDevice extends SyncIdentity { address: string }

export type PairingRole = "host" | "guest"
export type PairingView =
  /** `addresses`: os deste aparelho, para digitar no outro (U130). */
  | { role: "host"; stage: "open"; link: string; expiresAt: number; addresses: string[] }
  | { role: PairingRole; stage: "connecting"; other: string | null }
  /** `mine`/`theirs`: quem já confirmou que o código bate. */
  | { role: PairingRole; stage: "comparing"; code: string; other: SyncIdentity; mine: boolean; theirs: boolean }
  | { role: PairingRole; stage: "paired"; other: SyncIdentity }
  | { role: PairingRole; stage: "failed"; error: string }

export interface SyncStatus {
  identity: SyncIdentity
  /** Pasta do cofre aberto; `null` até o primeiro pareamento. */
  folder: string | null
  auto: boolean
  listening: boolean
  peers: PeerStatus[]
  discovered: DiscoveredDevice[]
  pairing: PairingView | null
  problems: SyncProblem[]
}

interface PeerRuntime { syncing: boolean; error: string | null; paused: string[] | null; last: PeerStatus["last"] }
/** `first`: a primeira rodada com o par; o resto é a decisão da pessoa sobre a exclusão em massa (engine.ts). */
/** `manual`: a pessoa pediu (“Sincronizar agora”). Só então um par fora de alcance vira erro na tela. */
type RoundOptions = { first?: boolean; manual?: boolean } & PullOptions

/**
 * O par não foi achado ou não respondeu (21/12): quase sempre está desligado, com o app fechado ou em outra rede. Numa
 * rodada automática isso não é erro, só “fora da rede”; o aviso vermelho fica para o que a pessoa precisa resolver.
 */
export class SyncUnreachable extends Error {}

interface HostSession {
  guest: SyncIdentity
  address: string
  commitment: string
  guestFolder: string | null
  nonce: string
  guestNonce: string | null
  code: string | null
  mine: boolean
  theirs: boolean
  state: "connecting" | "comparing" | "paired" | "failed"
  error?: string
}
interface HostPairing { token: string; expiresAt: number; link: string; addresses: string[]; timer: unknown; session: HostSession | null }

interface GuestPairing {
  /** `null` enquanto a sonda ainda procura quem está no endereço digitado (U130). */
  target: SyncTarget | null
  /** O endereço digitado (U130): fica no par como digitado, para a próxima rodada tentar o nome de novo. */
  typed?: string
  token?: string
  name: string | null
  nonce: string
  folder: string | null
  host: PairStartReply | null
  code: string | null
  mine: boolean
  stage: "connecting" | "comparing" | "paired" | "failed"
  error?: string
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
/** Os IPs para tentar a partir de um endereço digitado ou guardado, ou por que nenhum vale agora (U130). */
type Reach = { ok: true; addresses: string[] } | { ok: false; problem: ConnectionProblem; message: string }
const identityOf = (item: SyncIdentity): SyncIdentity => ({ device: item.device, name: item.name, platform: item.platform })

/** O cofre da casca visto pelo motor: o download ganha o endereço e a requisição do arquivo. */
export function engineVault(vault: ShellVault, remote: (peer: DeviceId, source: WireRecord) => RemoteFile): SyncVault {
  return {
    list: () => vault.list(),
    ...(vault.listPaths ? { listPaths: (paths: string[]) => vault.listPaths!(paths) } : {}),
    hash: paths => vault.hash(paths),
    download: (peer, source, target, expected) => vault.download(remote(peer, source), target, expected),
    copy: (from, to, hash, expectedFrom, expected) => vault.copy(from, to, hash, expectedFrom, expected),
    trash: (path, expected) => vault.trash(path, expected),
    keep: (peer, source) => vault.keep(remote(peer, source)),
    ...(vault.readTexts ? { readTexts: (paths: string[]) => vault.readTexts!(paths) } : {}),
    ...(vault.writeText ? { writeText: (path: string, text: string, expected: FileStat) => vault.writeText!(path, text, expected) } : {}),
  }
}

export class SyncService {
  private port: number | null = null
  private listening: Promise<number> | null = null
  private readonly live = new Map<DeviceId, { address: string; seen: number }>()
  private readonly runtime = new Map<DeviceId, PeerRuntime>()
  private readonly discovered = new Map<DeviceId, DiscoveredDevice & { seen: number }>()
  private readonly running = new Map<DeviceId, Promise<void>>()
  private readonly again = new Map<DeviceId, RoundOptions>()
  /** Endereço em uso na rodada com cada par (o download vai para ele). */
  private readonly rounds = new Map<DeviceId, string>()
  /** Último `índice:seq` avisado a cada par. */
  private readonly notified = new Map<DeviceId, string>()
  private readonly pullTimers = new Map<DeviceId, unknown>()
  private readonly background = new Set<Promise<unknown>>()
  private readonly listeners = new Set<() => void>()
  /** Relógio da janela, não o da casca: é só para a tela, e o da casca no desktop passa pelo processo principal. */
  private emitTimer: ReturnType<typeof setTimeout> | null = null
  private emittedAt = -Infinity
  private vaultTimer: unknown = null
  /** Quando chegou a primeira mudança ainda não varrida (para não esperar mais que `VAULT_MAX_WAIT`). */
  private vaultSince: number | null = null
  private saveTimer: unknown = null
  private periodic: unknown = null
  private host: HostPairing | null = null
  private guest: GuestPairing | null = null
  private stopBeacon: (() => void) | null = null
  private closed = false
  private readonly timers: Timers
  private readonly random: RandomBytes

  private constructor(private readonly shell: SyncShell, readonly identity: SyncIdentity, private engine: SyncEngine, private devices: Map<DeviceId, PairedDevice>, private folder: string | null, private options: SyncServiceOptions) {
    this.timers = options.timers ?? shell.timers ?? systemTimers
    this.random = options.random ?? systemRandom
  }

  static async open(shell: SyncShell, options: SyncServiceOptions): Promise<SyncService> {
    // Desktop: tudo o que este serviço pedir fica preso ao cofre aberto agora (PR C).
    shell = (await shell.forVault?.()) ?? shell
    const identity = await shell.identity()
    const devices = parseDevices(await shell.loadState("device", "aparelhos"))
    const folder = parseFolder(await shell.loadState("vault", "pasta"))
    let service: SyncService | null = null
    const vault = engineVault(shell.vault, (peer, source) => {
      if (!service) throw new Error("A sincronização ainda não abriu.")
      return service.remoteFile(peer, source)
    })
    const store = { load: () => shell.loadState("vault", "indice"), save: (text: string) => shell.saveState("vault", "indice", text) }
    const engine = await SyncEngine.open(identity.device, vault, store, {
      includeWorlds: options.includeWorlds, busy: options.busy, now: options.now, onScan: recordSyncScan, onSave: recordSyncIndexSave,
      bases: stateBaseStore(name => shell.loadState("vault", name), (name, text) => shell.saveState("vault", name, text)),
    })
    service = new SyncService(shell, identity, engine, devices, folder, options)
    await service.start()
    return service
  }

  private get addressOptions(): AddressOptions { return { vpn: this.options.vpn } }
  private now(): number { return this.options.now?.() ?? Date.now() }

  private async start(): Promise<void> {
    this.stopBeacon = this.shell.onBeacon((text, host) => this.heard(text, host))
    this.armPeriodic()
    if (this.devices.size) {
      await this.ensureListening()
      await this.announce()
      if (this.options.auto) this.track(this.syncNow())
    }
  }

  /** Varreduras e gravações do índice desde que abriu (roteiros de desempenho). */
  metrics(): EngineMetrics { return this.engine.metrics() }

  /** Avisa a tela a cada mudança de estado. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private emit(): void {
    if (this.emitTimer !== null || this.closed) return
    const wait = this.emittedAt + EMIT_EVERY - Date.now()
    if (wait <= 0) { this.fire(); return }
    this.emitTimer = setTimeout(() => { this.emitTimer = null; this.fire() }, wait)
  }

  private fire(): void {
    this.emittedAt = Date.now()
    for (const listener of this.listeners) listener()
  }

  /**
   * Em quantos ms `status()` muda só com o passar do tempo (um par fica “fora da rede”, um aparelho sai da lista do
   * pareamento); `null` se nada vai mudar sozinho. A tela relê nessa hora, em vez de consultar de tempos em tempos.
   */
  statusChangesIn(): number | null {
    const now = this.now()
    let next = Infinity
    for (const [id, live] of this.live) if (this.devices.has(id) && live.seen + ONLINE_FOR > now) next = Math.min(next, live.seen + ONLINE_FOR)
    for (const item of this.discovered.values()) if (item.seen + DISCOVERED_FOR > now) next = Math.min(next, item.seen + DISCOVERED_FOR)
    return next === Infinity ? null : next - now
  }

  status(): SyncStatus {
    const now = this.now()
    const peers = [...this.devices.values()].map((device): PeerStatus => {
      const live = this.live.get(device.device), runtime = this.runtime.get(device.device)
      const online = !!live && now - live.seen < ONLINE_FOR
      return { ...device, online, address: (online ? live?.address : null) ?? device.addresses[0] ?? null, syncing: runtime?.syncing ?? false, error: runtime?.error ?? null, paused: runtime?.paused ?? null, last: runtime?.last ?? null }
    })
    const discovered = [...this.discovered.values()].filter(item => now - item.seen < DISCOVERED_FOR && !this.devices.has(item.device)).map(({ seen: _seen, ...item }) => { void _seen; return item })
    return { identity: this.identity, folder: this.folder, auto: this.options.auto, listening: this.port !== null, peers, discovered, pairing: this.pairingView(), problems: this.engine.problems() }
  }

  setOptions(options: Partial<Pick<SyncServiceOptions, "includeWorlds" | "auto" | "vpn" | "busy">>): void {
    const turnedOn = options.auto === true && !this.options.auto
    this.options = { ...this.options, ...options }
    if (options.includeWorlds !== undefined || options.busy !== undefined) this.engine.setOptions({ ...(options.includeWorlds !== undefined ? { includeWorlds: options.includeWorlds } : {}), ...(options.busy ? { busy: options.busy } : {}) })
    if (turnedOn) this.track(this.syncNow())
    this.emit()
  }

  // ── Servidor: o que os pares pedem ────────────────────────────────────────────────────────────────────────────────

  /** Atende uma requisição que a casca recebeu (o certificado já disse quem é o par). */
  async handle(request: IncomingRequest): Promise<SyncReply> {
    if (this.closed) return errorReply(503, "bad-request")
    const host = normalizeHost(request.address)
    // U130: da VPN pessoal com a opção desligada aqui, o outro lado fica sabendo por quê (“ligue a VPN”).
    if (!hostAllowed(host, this.addressOptions)) return errorReply(403, addressKind(host) === "vpn" ? "address" : "not-paired")
    const route = routeOf(request)
    if (!route) return errorReply(404, "not-found")
    switch (route.kind) {
      case "pair-start": return this.pairStart(request, host)
      case "pair-reveal": return this.pairReveal(request)
      case "pair-confirm": return this.pairConfirm(request)
      case "pair-status": return this.pairStatus(request)
    }
    const device = this.devices.get(request.peer)
    if (!device) return errorReply(403, "not-paired")
    switch (route.kind) {
      case "hello": {
        const hello = parseHello(request.body)
        if (!hello || hello.device !== request.peer) return errorReply(400, "bad-request")
        this.met(request.peer, syncAddress(formatAddress(host, hello.port), this.addressOptions), hello)
        const problem = protocolProblem(SYNC_PROTOCOL, hello.protocol, hello.name)
        if (problem) this.peerRuntime(request.peer).error = problem
        return { status: 200, body: this.hello(await this.ensureListening()) }
      }
      case "records": {
        if (!this.folder || route.folder !== this.folder) return errorReply(409, "folder")
        return { status: 200, body: await this.engine.records(route.since, route.index, route.limit) }
      }
      case "file": {
        if (!this.folder || route.folder !== this.folder) return errorReply(409, "folder")
        if (syncPathStatus(route.path, this.options.includeWorlds).kind !== "sync") return errorReply(404, "not-found")
        const record = this.engine.record(route.path)
        if (!record || record.hash === null || !record.stat) return errorReply(404, "not-found")
        if (record.hash !== route.hash) return errorReply(409, "changed")
        return { status: 200, file: { path: record.path, hash: record.hash, size: record.stat.size, mtime: record.stat.mtime } }
      }
      case "changed": {
        const changed = parseChanged(request.body)
        if (!changed) return errorReply(400, "bad-request")
        if (!this.folder || changed.folder !== this.folder) return errorReply(409, "folder")
        const known = this.engine.known(request.peer)
        if (this.options.auto && (!known || known.index !== changed.index || known.seq < changed.seq)) this.schedulePull(request.peer)
        return { status: 200, body: {} }
      }
    }
    return errorReply(404, "not-found")
  }

  private hello(port: number): Hello {
    return { ...this.identity, protocol: SYNC_PROTOCOL, app: this.options.app, port, folder: this.folder, index: this.engine.indexId }
  }

  /** Um par apareceu (pediu algo, respondeu ou mandou o farol): endereço e nome em dia. */
  private met(id: DeviceId, address: string | null, identity?: SyncIdentity): void {
    const device = this.devices.get(id)
    if (!device) return
    if (address) this.live.set(id, { address, seen: this.now() })
    if (identity && (identity.name !== device.name || identity.platform !== device.platform)) {
      this.devices.set(id, { ...device, name: identity.name, platform: identity.platform })
      this.track(this.saveDevices())
    }
    this.emit()
  }

  private peerRuntime(id: DeviceId): PeerRuntime {
    let runtime = this.runtime.get(id)
    if (!runtime) this.runtime.set(id, (runtime = { syncing: false, error: null, paused: null, last: null }))
    return runtime
  }

  // ── Rodadas ───────────────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Uma rodada com cada par que já fez a primeira. `manual` = o botão “Sincronizar agora”: aí um par fora de alcance
   * aparece como erro, porque a pessoa quer saber por que não foi. As rodadas automáticas passam sem `manual`.
   */
  async syncNow(options: { manual?: boolean } = {}): Promise<void> {
    await Promise.all([...this.devices.values()].filter(device => device.lastSync !== null).map(device => this.syncWith(device.device, options.manual ? { manual: true } : {})))
  }

  /** A primeira rodada com um par recém-pareado, depois da prévia e do backup (a tela do PR E manda). */
  firstSync(device: DeviceId): Promise<void> {
    return this.syncWith(device, { first: true })
  }

  /**
   * A prévia da primeira rodada com um par (U128): conecta, pede tudo o que ele tem e conta, sem gravar nada. Diz também
   * se este cofre já é cuidado por outro sincronizador (S5).
   */
  async preview(id: DeviceId): Promise<FirstSyncPreview> {
    const device = this.devices.get(id)
    if (!device) throw new Error("Este aparelho não está pareado.")
    const target = await this.connect(id)
    const [preview, files] = await Promise.all([this.engine.preview(this.remotePeer(target, device.name)), this.shell.vault.list()])
    return { ...preview, otherSync: otherSynchronizer(files.map(file => file.path)) }
  }

  /**
   * A pessoa conferiu a lista da exclusão em massa e mandou seguir (“Mandar para a lixeira”). Vale a lista que ela viu:
   * se o par apagou mais coisa nesse meio-tempo, a rodada pausa de novo com a lista nova.
   */
  allowDeletions(device: DeviceId): Promise<void> {
    return this.syncWith(device, { allowMassDeletion: this.runtime.get(device)?.paused ?? true })
  }

  /**
   * “Manter os arquivos” (U129): a exclusão em massa vinda do par não entra aqui. Os arquivos da lista ficam, o resto da
   * rodada segue, e na próxima rodada do par eles voltam para lá.
   */
  keepFiles(device: DeviceId): Promise<void> {
    const paused = this.runtime.get(device)?.paused
    if (!paused?.length) return Promise.resolve()
    return this.syncWith(device, { keep: paused })
  }

  private syncWith(id: DeviceId, options: RoundOptions = {}): Promise<void> {
    const running = this.running.get(id)
    if (running) {
      // Pediram de novo durante a rodada (o par avisou de outra mudança, ou a pessoa respondeu à pausa): mais uma depois
      // desta. Quem pediu espera a rodada que leva o pedido, não a que já estava andando (1.11.1: “Mandar para a
      // lixeira” durante uma rodada automática voltava com a pausa da rodada antiga).
      this.again.set(id, { ...this.again.get(id), ...options })
      return running.then(() => this.running.get(id))
    }
    const run = this.round(id, options).finally(() => {
      this.running.delete(id)
      const next = this.again.get(id)
      if (next && !this.closed) {
        this.again.delete(id)
        this.track(this.syncWith(id, next))
      }
    })
    this.running.set(id, run)
    return run
  }

  private async round(id: DeviceId, options: RoundOptions): Promise<void> {
    const device = this.devices.get(id)
    if (!device || this.closed) return
    // A primeira rodada com um par só roda quando a pessoa manda (prévia e backup antes).
    if (device.lastSync === null && !options.first) return
    const runtime = this.peerRuntime(id)
    runtime.syncing = true
    this.emit()
    try {
      const target = await this.connect(id)
      this.rounds.set(id, target.address)
      const result = await this.engine.pull(this.remotePeer(target, device.name), { allowMassDeletion: options.allowMassDeletion, keep: options.keep })
      runtime.error = null
      // 1.11.1: pausada, a rodada ainda trouxe tudo menos as exclusões da lista; elas esperam a pessoa.
      runtime.paused = result.status === "paused" ? result.deletions : null
      runtime.last = { applied: result.applied, deferred: result.deferred, failed: result.failed, postponed: result.postponed }
      const current = this.devices.get(id)
      if (current) {
        this.devices.set(id, { ...current, lastSync: this.now() })
        await this.saveDevices()
      }
      await this.notify(id, target)
    } catch (error) {
      // Fora de alcance numa rodada que ninguém pediu: o par fica “fora da rede” (o farol e o `live` dizem isso), sem
      // aviso. Um erro antigo sai junto, porque já não diz como o par está. Pedidos da pessoa mostram o motivo.
      const asked = options.manual || options.first || options.allowMassDeletion !== undefined || options.keep !== undefined
      runtime.error = error instanceof SyncUnreachable && !asked ? null : message(error)
    } finally {
      this.rounds.delete(id)
      runtime.syncing = false
      this.emit()
    }
  }

  /**
   * Tenta os endereços do par até um responder ao `hello`: o do farol, os que já responderam e, por fim, os digitados
   * (U130; um nome vira os IPs dele que valem agora).
   */
  private async connect(id: DeviceId): Promise<SyncTarget> {
    const device = this.devices.get(id)!
    const fresh = this.live.get(id)
    const listed = [...new Set([...(fresh ? [fresh.address] : []), ...device.addresses, ...(device.manual ?? [])])]
    const port = await this.ensureListening()
    const tried = new Set<string>()
    for (const item of listed) {
      const typed = parseTypedAddress(item, SYNC_PORT)
      const reach = typed ? await this.reach(typed) : null
      if (!reach?.ok) continue
      for (const address of reach.addresses) {
        if (tried.has(address)) continue
        tried.add(address)
        const target = { device: id, address }
        let response: SyncResponse
        try { response = await this.shell.request(target, syncRequests.hello(this.hello(port))) } catch { continue }
        if (response.status !== 200) throw syncErrorMessage(response, device.name)
        const hello = parseHello(response.body)
        if (!hello || hello.device !== id) throw new Error(`${device.name} respondeu fora do formato.`)
        const problem = protocolProblem(SYNC_PROTOCOL, hello.protocol, hello.name)
        if (problem) throw new SyncRemoteError("protocol", problem)
        await this.reached(id, address, hello)
        if (!this.folder || hello.folder !== this.folder) throw new SyncRemoteError("folder", `${hello.name} está com outro cofre aberto.`)
        return target
      }
    }
    if (!tried.size) throw new SyncUnreachable(`${device.name} não foi achado na rede.`)
    this.live.delete(id)
    throw new SyncUnreachable(`${device.name} não respondeu. Ele está com o app aberto e na mesma rede?`)
  }

  /** O par respondeu ao `hello` neste endereço: ele vai para a frente da lista e o par conta como na rede. */
  private async reached(id: DeviceId, address: string, hello: Hello): Promise<void> {
    const device = this.devices.get(id)
    if (!device) return
    const remembered = rememberAddress(device, address)
    if (remembered !== device) this.devices.set(id, remembered)
    this.met(id, address, hello)
    if (remembered !== device) await this.saveDevices()
  }

  // ── Endereços digitados e “Testar conexão” (U130) ─────────────────────────────────────────────────────────────────

  /** A casca sabe abrir uma conexão só para ver o certificado: dá para testar e parear digitando o endereço. */
  get canTypeAddress(): boolean {
    return typeof this.shell.probe === "function"
  }

  /**
   * Os IPs que valem agora para um endereço: o próprio IP, se a faixa vale (a VPN só com a opção), ou os IPs do nome.
   * Um nome que só aponta para fora da rede local e da VPN é recusado, como um IP público.
   */
  private async reach(typed: TypedAddress): Promise<Reach> {
    const shown = typedText(typed)
    const fail = (problem: ConnectionProblem, text: string): Reach => ({ ok: false, problem, message: text })
    const allowed = (host: string) => { const kind = addressKind(host); return kind === "loopback" || kind === "lan" || (kind === "vpn" && this.options.vpn) }
    if (!typed.name) {
      const kind = addressKind(typed.host)
      if (kind === null) return fail("public", `${shown} não é da rede local nem da VPN pessoal. A sincronização não sai da sua rede.`)
      if (!allowed(typed.host)) return fail("vpn", `${shown} é da VPN pessoal. Ligue “Aceitar a VPN pessoal” para usar esse endereço.`)
      return { ok: true, addresses: [shown] }
    }
    if (!this.shell.resolve) return fail("name", "Este aparelho não procura nomes na rede. Digite o IP do outro aparelho.")
    let hosts: string[]
    try { hosts = (await this.shell.resolve(typed.host)).map(normalizeHost) } catch { hosts = [] }
    if (!hosts.length) return fail("name", `Não achei “${typed.host}” nesta rede. Confira o nome ou digite o IP.`)
    const usable = [...new Set(hosts.filter(allowed).map(host => formatAddress(host, typed.port)))]
    if (usable.length) return { ok: true, addresses: usable }
    const vpn = hosts.find(host => addressKind(host) === "vpn")
    if (vpn) return fail("vpn", `“${typed.host}” é ${vpn}, da VPN pessoal. Ligue “Aceitar a VPN pessoal” para usar esse endereço.`)
    return fail("public", `“${typed.host}” aponta para ${hosts[0]}, fora da rede local e da VPN pessoal. A sincronização não sai da sua rede.`)
  }

  /**
   * Acrescenta um endereço digitado a um par (IP ou nome, porta 30210 se não disser outra). Só guarda o que vale agora:
   * rede local, VPN pessoal com a opção ligada e nome que aponta para um desses. Devolve o endereço como ficou guardado.
   */
  async addAddress(id: DeviceId, text: string): Promise<string> {
    if (!this.devices.has(id)) throw new Error("Este aparelho não está pareado.")
    const typed = parseTypedAddress(text, SYNC_PORT)
    if (!typed) throw new Error(TYPED_ADDRESS_HELP)
    const reach = await this.reach(typed)
    if (!reach.ok) throw new Error(reach.message)
    const device = this.devices.get(id)
    if (!device) throw new Error("Este aparelho não está pareado.")
    const address = typedText(typed)
    const next = addTypedAddress(device, address)
    if (!next) throw new Error(`Cada aparelho guarda até ${MAX_MANUAL_ADDRESSES} endereços digitados. Remova um antes de acrescentar outro.`)
    if (next !== device) {
      this.devices.set(id, next)
      await this.saveDevices()
      this.emit()
    }
    return address
  }

  /** Tira um endereço digitado da lista do par. */
  async removeAddress(id: DeviceId, address: string): Promise<void> {
    const device = this.devices.get(id)
    if (!device || !(device.manual ?? []).includes(address)) return
    this.devices.set(id, removeTypedAddress(device, address))
    await this.saveDevices()
    this.emit()
  }

  private async probe(address: string): Promise<ProbeResult> {
    if (!this.shell.probe) return { ok: false, failure: "network", detail: "sem sonda" }
    try { return await this.shell.probe(address) } catch (error) { return { ok: false, failure: "network", detail: message(error) } }
  }

  /**
   * “Testar conexão” com um par num endereço (U130): abre a conexão TLS, confere que o certificado é o do par e faz o
   * `hello`. Diz em português o que aconteceu: recusou, não respondeu, o certificado é de outro, o par não reconhece
   * este aparelho, outro cofre aberto, versão diferente. Um nome é testado em cada IP dele até um passar.
   */
  async testConnection(id: DeviceId, address: string): Promise<ConnectionTest> {
    const device = this.devices.get(id)
    if (!device) throw new Error("Este aparelho não está pareado.")
    const typed = parseTypedAddress(address, SYNC_PORT)
    if (!typed) return { address, ok: false, problem: "invalid", message: TYPED_ADDRESS_HELP }
    const reach = await this.reach(typed)
    if (!reach.ok) return { address, ok: false, problem: reach.problem, message: reach.message }
    let first: ConnectionTest | null = null
    for (const candidate of reach.addresses) {
      const test = await this.testAt(device, address, candidate, typed.name)
      if (test.ok) return test
      first ??= test
    }
    return first!
  }

  private async testAt(device: PairedDevice, address: string, candidate: string, named: boolean): Promise<ConnectionTest> {
    const via = named ? { via: candidate } : {}
    const fail = (problem: ConnectionProblem, text: string): ConnectionTest => ({ address, ok: false, problem, message: text, ...via })
    const name = device.name
    if (this.shell.probe) {
      const probe = await this.probe(candidate)
      if (!probe.ok) return fail(probe.failure, connectFailureMessage(probe.failure, candidate, name, probe.detail))
      if (probe.device === this.identity.device) return fail("self", `${candidate} é este próprio aparelho, não ${name}.`)
      if (probe.device !== device.device) return fail("certificate", certificateMessage(candidate, name))
    }
    const port = await this.ensureListening()
    let response: SyncResponse
    try { response = await this.shell.request({ device: device.device, address: candidate }, syncRequests.hello(this.hello(port))) } catch (error) { return fail("network", message(error)) }
    if (response.status !== 200) {
      const code = errorCode(response)
      const problem: ConnectionProblem = code === "not-paired" ? "not-paired" : code === "address" ? "their-address" : code === "protocol" ? "protocol" : code === "folder" ? "folder" : "answer"
      return fail(problem, syncErrorMessage(response, name).message)
    }
    const hello = parseHello(response.body)
    if (!hello || hello.device !== device.device) return fail("answer", `${name} respondeu fora do formato.`)
    const problem = protocolProblem(SYNC_PROTOCOL, hello.protocol, hello.name)
    if (problem) return fail("protocol", problem)
    await this.reached(device.device, candidate, hello)
    if (!this.folder || hello.folder !== this.folder) return fail("folder", `${hello.name} está com outro cofre aberto. Abra lá o cofre que vocês sincronizam.`)
    return { address, ok: true, problem: null, message: `Conectou com ${hello.name}: o certificado confere e o cofre é o mesmo.`, ...via }
  }

  private remotePeer(target: SyncTarget, name: string): SyncPeer {
    return {
      device: target.device,
      records: async (since, index) => {
        const response = await this.shell.request(target, syncRequests.records(this.folder!, since, index))
        if (response.status !== 200) throw syncErrorMessage(response, name)
        const batch = parseRecordBatch(response.body)
        if (!batch) throw new Error(`${name} mandou uma página fora do formato.`)
        return batch
      },
    }
  }

  private remoteFile(peer: DeviceId, source: WireRecord): RemoteFile {
    const address = this.rounds.get(peer)
    if (!address || !this.folder || source.hash === null) throw new Error("Sem conexão com o outro aparelho.")
    return { device: peer, address, request: syncRequests.file(this.folder, source.hash, source.path), path: source.path, hash: source.hash, size: source.size }
  }

  /** “Mudei”: o par puxa se ainda não viu este número. Fora da rede, ele põe em dia quando o farol voltar. */
  private async notify(id: DeviceId, target?: SyncTarget): Promise<void> {
    if (!this.folder || this.closed) return
    const mark = `${this.engine.indexId}:${this.engine.seq}`
    if (this.notified.get(id) === mark) return
    const address = target?.address ?? this.live.get(id)?.address ?? this.devices.get(id)?.addresses[0]
    if (!address) return
    try {
      const response = await this.shell.request({ device: id, address }, syncRequests.changed({ folder: this.folder, index: this.engine.indexId, seq: this.engine.seq }))
      if (response.status === 200) this.notified.set(id, mark)
    } catch {
      // Fora da rede agora.
    }
  }

  /**
   * O observador do cofre ou uma gravação do app avisa que algo mudou (1.11, D2): com `paths`, a próxima varredura
   * olha só esses caminhos (arquivos ou pastas); sem eles (ao voltar ao app, eventos perdidos), o cofre inteiro.
   */
  vaultChanged(paths?: readonly string[]): void {
    this.engine.markDirty(paths)
    if (!this.options.auto || !this.devices.size || !this.folder || this.closed) return
    if (this.vaultTimer !== null) this.timers.clear(this.vaultTimer)
    const now = Date.now()
    this.vaultSince ??= now
    this.vaultTimer = this.timers.set(() => {
      this.vaultTimer = null
      this.vaultSince = null
      this.track(this.afterVaultChange())
    }, Math.max(0, Math.min(VAULT_DEBOUNCE, this.vaultSince + VAULT_MAX_WAIT - now)))
  }

  private async afterVaultChange(): Promise<void> {
    try { await this.engine.scan() } catch { return }
    this.armSave()
    await Promise.all([...this.devices.values()].filter(device => device.lastSync !== null).map(device => this.notify(device.device)))
  }

  /** O índice mudou numa varredura: grava depois de um tempo sem mudanças (a rodada ou o par pedindo gravam antes). */
  private armSave(): void {
    if (this.saveTimer !== null) this.timers.clear(this.saveTimer)
    this.saveTimer = null
    if (!this.engine.unsavedChanges || this.closed) return
    this.saveTimer = this.timers.set(() => {
      this.saveTimer = null
      this.track(this.engine.flush())
    }, SAVE_IDLE)
  }

  private schedulePull(id: DeviceId): void {
    if (this.pullTimers.has(id) || this.closed) return
    this.pullTimers.set(id, this.timers.set(() => {
      this.pullTimers.delete(id)
      this.track(this.syncWith(id))
    }, PULL_DEBOUNCE))
  }

  private armPeriodic(): void {
    this.periodic = this.timers.set(() => {
      if (this.closed) return
      // De garantia, a lista inteira: pega o que nenhum aviso trouxe (mudanças nas mesas, eventos perdidos).
      this.engine.markDirty()
      if (this.options.auto) this.track(this.syncNow())
      this.armPeriodic()
    }, PERIODIC)
  }

  // ── Farol ─────────────────────────────────────────────────────────────────────────────────────────────────────────

  private heard(text: string, host: string): void {
    const beacon = parseBeacon(text, host, this.addressOptions)
    if (!beacon || beacon.device === this.identity.device || this.closed) return
    const now = this.now()
    // O farol se repete a cada 30 s: a tela só é avisada quando algo que ela mostra muda (D3).
    let shown = false
    if (this.devices.has(beacon.device)) {
      const before = this.live.get(beacon.device)
      this.live.set(beacon.device, { address: beacon.address, seen: now })
      // Voltou à rede ou mudou de endereço: uma rodada para pôr em dia.
      shown = !before || before.address !== beacon.address || now - before.seen >= ONLINE_FOR
      if (this.options.auto && shown) this.schedulePull(beacon.device)
    } else if (beacon.pairing && beacon.name && beacon.platform) {
      const before = this.discovered.get(beacon.device)
      shown = !before || before.name !== beacon.name || before.platform !== beacon.platform || before.address !== beacon.address || now - before.seen >= DISCOVERED_FOR
      this.discovered.set(beacon.device, { device: beacon.device, name: beacon.name, platform: beacon.platform, address: beacon.address, seen: now })
    } else {
      shown = this.discovered.delete(beacon.device)
    }
    if (shown) this.emit()
  }

  private async announce(): Promise<void> {
    if (this.port === null || this.closed) return
    const pairing = !!this.host && this.now() <= this.host.expiresAt && (!this.host.session || this.host.session.state === "failed")
    if (!this.devices.size && !pairing) return this.shell.announce(null)
    await this.shell.announce(beaconMessage({ device: this.identity.device, port: this.port, pairing, name: this.identity.name, platform: this.identity.platform }))
  }

  private ensureListening(): Promise<number> {
    if (this.port !== null) return Promise.resolve(this.port)
    this.listening ??= this.shell.listen(request => this.handle(request)).then(({ port }) => {
      this.port = port
      this.listening = null
      return port
    }, error => {
      this.listening = null
      throw error
    })
    return this.listening
  }

  /** Sem pares e sem pareamento, o app não escuta a rede (ADR 0040). */
  private async stopIfIdle(): Promise<void> {
    if (this.devices.size || this.host || this.guest || this.port === null) return
    this.port = null
    await this.shell.close()
  }

  // ── Pareamento ────────────────────────────────────────────────────────────────────────────────────────────────────

  /** Abre “Adicionar aparelho” (anfitrião): o QR, o farol com o nome e 10 minutos para alguém pedir. */
  async openPairing(): Promise<void> {
    if (this.guest && this.guest.stage !== "failed" && this.guest.stage !== "paired") throw new Error("Termine antes o pareamento em andamento.")
    this.guest = null
    const port = await this.ensureListening()
    const token = newToken(this.random)
    const addresses = (await this.shell.addresses()).map(host => syncAddress(formatAddress(normalizeHost(host), port), this.addressOptions)).filter((address): address is string => address !== null)
    if (this.host) this.timers.clear(this.host.timer)
    this.host = { token, expiresAt: this.now() + PAIRING_TTL, link: pairingLink({ device: this.identity.device, name: this.identity.name, token, addresses }), addresses, session: null, timer: this.timers.set(() => this.track(this.closePairing()), PAIRING_TTL) }
    await this.announce()
    this.emit()
  }

  /** Fecha o pareamento (nos dois papéis): a tela saiu, venceu ou a pessoa cancelou. */
  async closePairing(): Promise<void> {
    if (this.host) this.timers.clear(this.host.timer)
    this.host = null
    this.guest = null
    await this.announce()
    await this.stopIfIdle()
    this.emit()
  }

  private pairStart(request: IncomingRequest, host: string): SyncReply {
    const pairing = this.host
    if (!pairing || this.now() > pairing.expiresAt) return errorReply(403, "pairing-closed")
    const body = parsePairStart(request.body)
    if (!body || body.device !== request.peer || body.device === this.identity.device) return errorReply(400, "bad-request")
    if (body.protocol !== SYNC_PROTOCOL) return errorReply(426, "protocol")
    if (body.token !== undefined && body.token !== pairing.token) return errorReply(403, "pairing-token")
    const current = pairing.session
    if (current && current.state !== "failed" && (current.guest.device !== body.device || current.state === "paired")) return errorReply(409, current.state === "paired" ? "pairing-closed" : "pairing-busy")
    const address = syncAddress(formatAddress(host, body.port), this.addressOptions)
    if (!address) return errorReply(403, "not-paired")
    const nonce = newNonce(this.random)
    pairing.session = { guest: identityOf(body), address, commitment: body.commitment, guestFolder: body.folder, nonce, guestNonce: null, code: null, mine: false, theirs: false, state: "connecting" }
    this.track(this.announce())
    this.emit()
    return { status: 200, body: { ...this.identity, protocol: SYNC_PROTOCOL, app: this.options.app, folder: this.folder, nonce } }
  }

  private session(request: IncomingRequest): HostSession | null {
    const session = this.host?.session
    return session && session.guest.device === request.peer ? session : null
  }

  private pairReveal(request: IncomingRequest): SyncReply {
    const session = this.session(request)
    if (!session || session.state !== "connecting") return errorReply(409, "pairing-failed")
    const nonce = parseReveal(request.body)
    if (!nonce) return errorReply(400, "bad-request")
    if (commitmentOf(nonce) !== session.commitment) {
      session.state = "failed"
      session.error = `O número de ${session.guest.name} não conferiu com o que ele tinha prometido. Por segurança, comece de novo.`
      this.track(this.announce())
      this.emit()
      return errorReply(403, "pairing-failed")
    }
    session.guestNonce = nonce
    session.code = pairingCode(this.identity.device, session.guest.device, session.nonce, nonce)
    session.state = "comparing"
    this.emit()
    return { status: 200, body: {} }
  }

  private hostState(session: HostSession): PairState {
    return session.state === "paired" ? "paired" : session.state === "comparing" || session.state === "connecting" ? "waiting" : "rejected"
  }

  private async pairConfirm(request: IncomingRequest): Promise<SyncReply> {
    const session = this.session(request)
    if (!session) return errorReply(409, "pairing-failed")
    const accepted = parseConfirm(request.body)
    if (accepted === null) return errorReply(400, "bad-request")
    if (session.state === "comparing") {
      if (!accepted) {
        session.state = "failed"
        session.error = `${session.guest.name} recusou: o código não bateu lá.`
        this.track(this.announce())
        this.emit()
      } else {
        session.theirs = true
        await this.completeHost()
        this.emit()
      }
    }
    return { status: 200, body: { state: this.hostState(session) } }
  }

  private pairStatus(request: IncomingRequest): SyncReply {
    const session = this.session(request)
    return session ? { status: 200, body: { state: this.hostState(session) } } : errorReply(409, "pairing-failed")
  }

  private async completeHost(): Promise<void> {
    const session = this.host?.session
    if (!session || session.state !== "comparing" || !session.mine || !session.theirs || !session.guestNonce) return
    await this.setFolder(pairedFolder(this.folder, session.guestFolder, session.nonce, session.guestNonce))
    this.devices.set(session.guest.device, { ...session.guest, addresses: [session.address], pairedAt: this.now(), lastSync: null })
    await this.saveDevices()
    this.live.set(session.guest.device, { address: session.address, seen: this.now() })
    session.state = "paired"
    await this.announce()
  }

  /** Pede para entrar no cofre de outro aparelho (convidado), pelo QR (com `token`) ou pela lista da rede. */
  async pair(target: { device: DeviceId; address: string; token?: string; name?: string }): Promise<void> {
    if (target.device === this.identity.device) throw new Error("Este é o próprio aparelho.")
    this.assertNotPairing()
    const address = syncAddress(target.address, this.addressOptions)
    if (!address) throw new Error("Esse endereço não é da rede local nem da VPN pessoal.")
    const guest = await this.beginGuest(target.name ?? null, { device: target.device, address }, target.token)
    await this.startGuest(guest)
  }

  /**
   * Parear digitando o endereço do outro aparelho (U130), para a VPN pessoal ou redes que não deixam os aparelhos se
   * acharem. A conexão fixa o certificado, e aqui ainda não se sabe o id do outro: a casca abre uma conexão só para ler a
   * impressão digital de quem está no endereço (`probe`, sem mandar nada) e o pareamento segue como pela lista da rede,
   * fixado nessa impressão. Quem estiver no meio consegue se passar pelo outro aparelho nessa leitura, mas não acertar o
   * código: ele sai das duas impressões digitais e dos números sorteados (com o compromisso), então as duas telas
   * mostram códigos diferentes. Nada é guardado antes de as duas pessoas confirmarem.
   */
  async pairAddress(text: string): Promise<void> {
    const typed = parseTypedAddress(text, SYNC_PORT)
    if (!typed) throw new Error(TYPED_ADDRESS_HELP)
    if (!this.shell.probe) throw new Error("Este aparelho não consegue parear pelo endereço.")
    this.assertNotPairing()
    // Endereço que não vale (público, VPN com a opção desligada, nome que não existe): a pessoa corrige o que digitou.
    const reach = await this.reach(typed)
    if (!reach.ok) throw new Error(reach.message)
    const guest = await this.beginGuest(text.trim(), null)
    try {
      let failure: string | null = null
      for (const address of reach.addresses) {
        const probe = await this.probe(address)
        if (this.guest !== guest) return
        if (!probe.ok) { failure ??= connectFailureMessage(probe.failure, address, null, probe.detail); continue }
        if (probe.device === this.identity.device) throw new Error(`${address} é este próprio aparelho. Digite o endereço do outro.`)
        const paired = this.devices.get(probe.device)
        if (paired) throw new Error(`Esse endereço é de ${paired.name}, que já está pareado. Para usá-lo, acrescente-o nas opções de ${paired.name}.`)
        guest.target = { device: probe.device, address }
        guest.typed = typedText(typed)
        await this.startGuest(guest)
        return
      }
      throw new Error(failure ?? `Ninguém respondeu em ${typedText(typed)}.`)
    } catch (error) {
      this.failGuest(guest, error)
    }
  }

  private assertNotPairing(): void {
    if (this.host?.session && (this.host.session.state === "connecting" || this.host.session.state === "comparing")) throw new Error("Termine antes o pareamento em andamento.")
  }

  /** Este aparelho vira convidado: fecha o “Adicionar aparelho” daqui e mostra “Conectando…”. */
  private async beginGuest(name: string | null, target: SyncTarget | null, token?: string): Promise<GuestPairing> {
    if (this.host) this.timers.clear(this.host.timer)
    this.host = null
    await this.ensureListening()
    await this.announce()
    const guest: GuestPairing = { target, ...(token ? { token } : {}), name, nonce: newNonce(this.random), folder: this.folder, host: null, code: null, mine: false, stage: "connecting" }
    this.guest = guest
    this.emit()
    return guest
  }

  /** O pedido, o compromisso e a revelação do número; depois, as duas telas comparam o código. */
  private async startGuest(guest: GuestPairing): Promise<void> {
    const target = guest.target
    if (!target) return
    const other = guest.name ?? "O outro aparelho"
    try {
      const port = await this.ensureListening()
      const body = { ...this.identity, protocol: SYNC_PROTOCOL, app: this.options.app, port, folder: guest.folder, commitment: commitmentOf(guest.nonce), ...(guest.token ? { token: guest.token } : {}) }
      const response = await this.shell.request(target, syncRequests.pairStart(body))
      if (response.status !== 200) throw syncErrorMessage(response, other)
      const reply = parsePairStartReply(response.body)
      if (!reply || reply.device !== target.device) throw new Error(`${other} respondeu fora do formato.`)
      const problem = protocolProblem(SYNC_PROTOCOL, reply.protocol, reply.name)
      if (problem) throw new Error(problem)
      const revealed = await this.shell.request(target, syncRequests.pairReveal(guest.nonce))
      if (revealed.status !== 200) throw syncErrorMessage(revealed, reply.name)
      if (this.guest !== guest) return
      guest.host = reply
      guest.code = pairingCode(target.device, this.identity.device, reply.nonce, guest.nonce)
      guest.stage = "comparing"
      this.emit()
    } catch (error) {
      this.failGuest(guest, error)
    }
  }

  private failGuest(guest: GuestPairing, error: unknown): void {
    if (this.guest !== guest) return
    guest.stage = "failed"
    guest.error = message(error)
    this.emit()
  }

  /** A pessoa diz se o código bate (nos dois papéis). */
  async answerPairing(accept: boolean): Promise<void> {
    const session = this.host?.session
    if (session?.state === "comparing") {
      if (!accept) {
        session.state = "failed"
        session.error = "Você recusou: o código não bateu."
        await this.announce()
      } else {
        session.mine = true
        await this.completeHost()
      }
      this.emit()
      return
    }
    const guest = this.guest
    if (guest?.stage === "comparing" && guest.host && guest.target) await this.answerAsGuest(guest, guest.target, guest.host, accept)
  }

  private async answerAsGuest(guest: GuestPairing, target: SyncTarget, host: PairStartReply, accept: boolean): Promise<void> {
    if (!accept) {
      this.failGuest(guest, new Error("Você recusou: o código não bateu."))
      try { await this.shell.request(target, syncRequests.pairConfirm(false)) } catch { /* o outro lado vence sozinho */ }
      return
    }
    guest.mine = true
    this.emit()
    try {
      let response = await this.shell.request(target, syncRequests.pairConfirm(true))
      const deadline = this.now() + PAIRING_TTL
      for (;;) {
        if (response.status !== 200) throw syncErrorMessage(response, host.name)
        const state = parsePairState(response.body)
        if (state === "paired") break
        if (state !== "waiting") throw new Error(`${host.name} recusou: o código não bateu lá.`)
        if (this.now() > deadline) throw new Error(`${host.name} não confirmou a tempo.`)
        await new Promise<void>(resolve => this.timers.set(resolve, this.options.pollMs ?? 1000))
        if (this.guest !== guest || this.closed) return
        response = await this.shell.request(target, syncRequests.pairStatus())
      }
      if (this.guest !== guest) return
      await this.setFolder(pairedFolder(host.folder, guest.folder, host.nonce, guest.nonce))
      this.devices.set(host.device, { ...identityOf(host), addresses: [target.address], ...(guest.typed ? { manual: [guest.typed] } : {}), pairedAt: this.now(), lastSync: null })
      await this.saveDevices()
      this.live.set(host.device, { address: target.address, seen: this.now() })
      guest.stage = "paired"
      await this.announce()
      this.emit()
    } catch (error) {
      this.failGuest(guest, error)
    }
  }

  private pairingView(): PairingView | null {
    const guest = this.guest
    if (guest) {
      const role = "guest" as const
      if (guest.stage === "failed") return { role, stage: "failed", error: guest.error ?? "O pareamento não deu certo." }
      if (guest.stage === "connecting" || !guest.host || !guest.code) return { role, stage: "connecting", other: guest.name }
      if (guest.stage === "paired") return { role, stage: "paired", other: identityOf(guest.host) }
      return { role, stage: "comparing", code: guest.code, other: identityOf(guest.host), mine: guest.mine, theirs: false }
    }
    const host = this.host
    if (!host) return null
    const role = "host" as const, session = host.session
    if (!session) return { role, stage: "open", link: host.link, expiresAt: host.expiresAt, addresses: host.addresses }
    if (session.state === "failed") return { role, stage: "failed", error: session.error ?? "O pareamento não deu certo." }
    if (session.state === "paired") return { role, stage: "paired", other: session.guest }
    if (session.state === "connecting" || !session.code) return { role, stage: "connecting", other: session.guest.name }
    return { role, stage: "comparing", code: session.code, other: session.guest, mine: session.mine, theirs: session.theirs }
  }

  /** Esquece um par: ele deixa de ser atendido (e precisa parear de novo). */
  async forget(device: DeviceId): Promise<void> {
    if (!this.devices.delete(device)) return
    await this.saveDevices()
    this.live.delete(device)
    this.runtime.delete(device)
    this.notified.delete(device)
    await this.announce()
    await this.stopIfIdle()
    this.emit()
  }

  private async setFolder(folder: string): Promise<void> {
    if (folder === this.folder) return
    this.folder = folder
    this.notified.clear()
    await this.shell.saveState("vault", "pasta", serializeFolder(folder))
  }

  private saveDevices(): Promise<void> {
    return this.shell.saveState("device", "aparelhos", serializeDevices(this.devices.values()))
  }

  private track<T>(promise: Promise<T>): void {
    const tracked = promise.catch(() => undefined).finally(() => { this.background.delete(tracked) })
    this.background.add(tracked)
  }

  /** Espera as rodadas, os avisos e as esperas curtas terminarem (testes e a tela de “Sincronizar agora”). */
  async idle(): Promise<void> {
    for (let turn = 0; turn < 10_000; turn++) {
      if (!this.running.size && !this.background.size && !this.pullTimers.size && this.vaultTimer === null) return
      await Promise.race([...this.running.values(), ...this.background, new Promise<void>(resolve => setTimeout(resolve, 5))])
    }
  }

  /** O cofre fechou ou o app vai sair. */
  async close(): Promise<void> {
    this.closed = true
    for (const timer of [this.vaultTimer, this.saveTimer, this.periodic, this.host?.timer, ...this.pullTimers.values()]) if (timer !== null && timer !== undefined) this.timers.clear(timer)
    this.pullTimers.clear()
    this.vaultTimer = this.saveTimer = null
    if (this.emitTimer !== null) clearTimeout(this.emitTimer)
    this.emitTimer = null
    this.stopBeacon?.()
    this.listeners.clear()
    await Promise.allSettled([...this.running.values()])
    await this.engine.flush().catch(() => undefined)
    if (this.port !== null) await this.shell.close()
    this.port = null
  }
}
