import { formatAddress, normalizeHost, syncAddress, type AddressOptions } from "./addresses"
import type { RecordBatch } from "./engine"
import { isDeviceId } from "./sync-index"
import type { DeviceId } from "./types"

/**
 * O protocolo entre os aparelhos (U125, ADR 0040): mensagens JSON sobre HTTPS com TLS mútuo, mais o farol UDP na rede
 * local. A casca (Electron, Android) só transporta; quem monta, lê e confere cada mensagem é este arquivo. Tudo o que
 * chega de outro aparelho passa por um `parse…` que recusa qualquer campo fora do formato.
 */

/** Sobe quando uma mensagem muda de um jeito que a versão anterior não entende. */
export const SYNC_PROTOCOL = 1
/** Porta TCP que a casca tenta primeiro (a de verdade vai no farol e no QR). A sala do VTT usa a 30000. */
export const SYNC_PORT = 30210
/** Porta UDP do farol: fixa, para os aparelhos se acharem sem configurar nada. */
export const SYNC_BEACON_PORT = 30211
/** Registros por página. */
export const SYNC_PAGE = 2000
const BASE = "/sync/v1"

export type SyncPlatformKind = "linux" | "windows" | "mac" | "android" | "navegador"
const PLATFORMS: readonly SyncPlatformKind[] = ["linux", "windows", "mac", "android", "navegador"]

/** Este aparelho, como os outros o veem. */
export interface SyncIdentity { device: DeviceId; name: string; platform: SyncPlatformKind }

/** A apresentação de cada lado no começo de uma rodada. */
export interface Hello extends SyncIdentity {
  protocol: number
  /** Versão do app (só para mostrar “atualize o outro aparelho”). */
  app: string
  /** Porta em que este aparelho escuta (o par guarda para avisar de volta). */
  port: number
  /** Id da pasta sincronizada: só cofres com a mesma pasta trocam arquivos. */
  folder: string | null
  index: string
}

export interface SyncRequest { method: "GET" | "POST"; path: string; query?: Record<string, string>; body?: unknown }
/** Requisição que chegou de outro aparelho. A casca diz quem é (impressão digital do certificado TLS) e de onde veio. */
export interface IncomingRequest extends SyncRequest { peer: DeviceId; address: string }
export interface SyncResponse { status: number; body: unknown }
/** “Sirva este arquivo do disco”: a casca confere tamanho e data antes de mandar (e atende o `Range`). */
export interface ServeFile { path: string; hash: string; size: number; mtime: number }
export type SyncReply = SyncResponse | { status: 200; file: ServeFile }

export type SyncRoute =
  | { kind: "hello" }
  | { kind: "records"; folder: string; since: number; index: string | null; limit: number }
  | { kind: "file"; folder: string; hash: string; path: string }
  | { kind: "changed" }
  | { kind: "pair-start" }
  | { kind: "pair-reveal" }
  | { kind: "pair-confirm" }
  | { kind: "pair-status" }

const HEX64 = /^[0-9a-f]{64}$/
const FOLDER = /^[0-9a-f]{32}$/
const INDEX = /^[0-9A-Za-z-]{1,64}$/
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0
const record = (value: unknown): Record<string, unknown> | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null)
export const isFolder = (value: unknown): value is string => typeof value === "string" && FOLDER.test(value)
const isIndex = (value: unknown): value is string => typeof value === "string" && INDEX.test(value)
const isPort = (value: unknown): value is number => count(value) && value >= 1 && value <= 65535

/** Nome do aparelho como chega de fora: sem caracteres de controle, no máximo 64. */
export function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null
  const name = value.replace(/[\u0000-\u001f\u007f]/g, "").trim()
  return name && name.length <= 64 ? name : null
}

const cleanApp = (value: unknown): string | null => (typeof value === "string" && /^[0-9A-Za-z.+-]{1,32}$/.test(value) ? value : null)
const isPlatform = (value: unknown): value is SyncPlatformKind => typeof value === "string" && (PLATFORMS as readonly string[]).includes(value)

/** Nome, sistema e id de um aparelho dentro de uma mensagem. */
export function parseIdentity(value: unknown): SyncIdentity | null {
  const item = record(value)
  if (!item || !isDeviceId(item.device) || !isPlatform(item.platform)) return null
  const name = cleanName(item.name)
  return name ? { device: item.device, name, platform: item.platform } : null
}

export function parseHello(value: unknown): Hello | null {
  const item = record(value), identity = parseIdentity(value)
  if (!item || !identity || !count(item.protocol) || item.protocol < 1 || !isPort(item.port) || !isIndex(item.index)) return null
  if (!(item.folder === null || isFolder(item.folder))) return null
  const app = cleanApp(item.app)
  return app ? { ...identity, protocol: item.protocol, app, port: item.port, folder: item.folder, index: item.index } : null
}

/** Uma página de registros: os registros em si o motor lê um a um (`parseWireRecord`). */
export function parseRecordBatch(value: unknown): RecordBatch | null {
  const item = record(value)
  if (!item || !isIndex(item.index) || !count(item.seq) || typeof item.more !== "boolean" || !Array.isArray(item.records) || item.records.length > SYNC_PAGE) return null
  return { index: item.index, seq: item.seq, more: item.more, records: item.records }
}

/** Aviso “mudei”: o par puxa se ainda não viu esse número. */
export interface Changed { folder: string; index: string; seq: number }
export function parseChanged(value: unknown): Changed | null {
  const item = record(value)
  return item && isFolder(item.folder) && isIndex(item.index) && count(item.seq) ? { folder: item.folder, index: item.index, seq: item.seq } : null
}

/** As requisições, montadas sempre aqui para o caminho e os parâmetros saírem iguais nas três cascas. */
export const syncRequests = {
  hello: (hello: Hello): SyncRequest => ({ method: "POST", path: `${BASE}/hello`, body: hello }),
  records: (folder: string, since: number, index: string | null, limit = SYNC_PAGE): SyncRequest => ({ method: "GET", path: `${BASE}/records`, query: { folder, since: String(since), ...(index ? { index } : {}), limit: String(limit) } }),
  file: (folder: string, hash: string, path: string): SyncRequest => ({ method: "GET", path: `${BASE}/file/${hash}`, query: { folder, path } }),
  changed: (changed: Changed): SyncRequest => ({ method: "POST", path: `${BASE}/changed`, body: changed }),
  pairStart: (body: unknown): SyncRequest => ({ method: "POST", path: `${BASE}/pair/start`, body }),
  pairReveal: (nonce: string): SyncRequest => ({ method: "POST", path: `${BASE}/pair/reveal`, body: { nonce } }),
  pairConfirm: (accepted: boolean): SyncRequest => ({ method: "POST", path: `${BASE}/pair/confirm`, body: { accepted } }),
  pairStatus: (): SyncRequest => ({ method: "GET", path: `${BASE}/pair/status` }),
}

/** A rota de uma requisição recebida; `null` para qualquer coisa fora do protocolo. */
export function routeOf(request: SyncRequest): SyncRoute | null {
  const query = request.query ?? {}
  const { method, path } = request
  if (method === "POST") {
    if (path === `${BASE}/hello`) return { kind: "hello" }
    if (path === `${BASE}/changed`) return { kind: "changed" }
    if (path === `${BASE}/pair/start`) return { kind: "pair-start" }
    if (path === `${BASE}/pair/reveal`) return { kind: "pair-reveal" }
    if (path === `${BASE}/pair/confirm`) return { kind: "pair-confirm" }
    return null
  }
  if (path === `${BASE}/pair/status`) return { kind: "pair-status" }
  if (path === `${BASE}/records`) {
    const since = Number(query.since ?? "0"), limit = Number(query.limit ?? String(SYNC_PAGE))
    if (!isFolder(query.folder) || !/^\d{1,15}$/.test(query.since ?? "0") || !/^\d{1,5}$/.test(query.limit ?? "1") || limit < 1) return null
    if (query.index !== undefined && !isIndex(query.index)) return null
    return { kind: "records", folder: query.folder, since, index: query.index ?? null, limit: Math.min(limit, SYNC_PAGE) }
  }
  const file = /^\/sync\/v1\/file\/([0-9a-f]{64})$/.exec(path)
  if (file && isFolder(query.folder) && typeof query.path === "string" && query.path && query.path.length <= 4096) return { kind: "file", folder: query.folder, hash: file[1]!, path: query.path }
  return null
}

/** Motivos de recusa. A tela traduz com `syncErrorMessage`. */
/** `address` (U130): o outro lado não aceita o endereço deste aparelho (da VPN pessoal, com a opção desligada lá). */
export type SyncErrorCode = "bad-request" | "not-found" | "not-paired" | "folder" | "changed" | "protocol" | "pairing-closed" | "pairing-busy" | "pairing-token" | "pairing-failed" | "address"
const CODES: readonly SyncErrorCode[] = ["bad-request", "not-found", "not-paired", "folder", "changed", "protocol", "pairing-closed", "pairing-busy", "pairing-token", "pairing-failed", "address"]

export const errorReply = (status: number, error: SyncErrorCode): SyncResponse => ({ status, body: { error, protocol: SYNC_PROTOCOL } })

/** O motivo de uma resposta de erro, se veio no formato do protocolo. */
export function errorCode(response: SyncResponse): SyncErrorCode | null {
  const code = record(response.body)?.error
  return typeof code === "string" && (CODES as readonly string[]).includes(code) ? (code as SyncErrorCode) : null
}

/** Erro de uma resposta do outro aparelho, já em português. */
export class SyncRemoteError extends Error {
  constructor(readonly code: SyncErrorCode | null, message: string) {
    super(message)
  }
}

/** Mensagem para a pessoa, com o nome do outro aparelho. */
export function syncErrorMessage(response: SyncResponse, other: string): SyncRemoteError {
  const code = errorCode(response)
  const remote = record(response.body)?.protocol
  const messages: Record<SyncErrorCode, string> = {
    "bad-request": `${other} não entendeu o pedido.`,
    "not-found": `${other} não tem mais esse arquivo.`,
    "not-paired": `${other} não reconhece este aparelho. Pareie de novo.`,
    folder: `${other} está com outro cofre aberto.`,
    changed: `O arquivo mudou em ${other} durante a rodada.`,
    protocol: protocolProblem(SYNC_PROTOCOL, count(remote) ? remote : SYNC_PROTOCOL + 1, other) ?? `${other} usa outra versão da sincronização.`,
    "pairing-closed": `Abra “Adicionar aparelho” em ${other} e tente de novo.`,
    "pairing-busy": `${other} está pareando com outro aparelho agora.`,
    "pairing-token": "Este QR já foi usado ou venceu. Mostre o QR de novo no outro aparelho.",
    "pairing-failed": "O pareamento não conferiu. Comece de novo.",
    address: `${other} não aceita o endereço deste aparelho. Se for pela VPN pessoal, ligue “Aceitar a VPN pessoal” em ${other}.`,
  }
  return new SyncRemoteError(code, code ? messages[code] : `${other} respondeu com erro (${response.status}).`)
}

/** Aviso quando os dois lados falam versões diferentes do protocolo; `null` se combinam. */
export function protocolProblem(local: number, remote: number, other: string): string | null {
  if (local === remote) return null
  return remote > local ? `${other} tem uma versão mais nova do Runas-Codex. Atualize este aparelho para sincronizar.` : `${other} tem uma versão mais antiga do Runas-Codex. Atualize ${other} para sincronizar.`
}

/** O que o farol anuncia. O nome e o sistema só vão no ar com “Adicionar aparelho” aberto. */
export interface Beacon { device: DeviceId; port: number; pairing: boolean; name?: string; platform?: SyncPlatformKind }
/** Farol recebido, com o endereço de quem mandou (a casca diz o IP; a porta vem na mensagem). */
export interface HeardBeacon extends Beacon { address: string }

export function beaconMessage(beacon: Beacon): string {
  const { device, port, pairing } = beacon
  return JSON.stringify({ runas: "sync", protocol: SYNC_PROTOCOL, device, port, pairing, ...(pairing && beacon.name ? { name: beacon.name, platform: beacon.platform } : {}) })
}

export function parseBeacon(text: string, host: string, options: AddressOptions): HeardBeacon | null {
  if (text.length > 1024) return null
  let item: Record<string, unknown> | null
  try { item = record(JSON.parse(text)) } catch { return null }
  if (!item || item.runas !== "sync" || !count(item.protocol) || !isDeviceId(item.device) || !isPort(item.port) || typeof item.pairing !== "boolean") return null
  const address = syncAddress(formatAddress(normalizeHost(host), item.port), options)
  if (!address) return null
  const heard: HeardBeacon = { device: item.device, port: item.port, pairing: item.pairing, address }
  const name = cleanName(item.name)
  if (item.pairing && name && isPlatform(item.platform)) { heard.name = name; heard.platform = item.platform }
  return heard
}

/**
 * O `Range` de um pedido de arquivo (retomar um download parado no meio): só `bytes=N-` e `bytes=N-M`. `null` = sem
 * `Range` (o arquivo inteiro); `"invalid"` = 416.
 */
export function parseByteRange(header: string | undefined, size: number): { start: number; end: number } | null | "invalid" {
  if (header === undefined || header === "") return null
  const match = /^bytes=(\d{1,15})-(\d{0,15})$/.exec(header.trim())
  if (!match) return "invalid"
  const start = Number(match[1]), end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start < size && start <= end ? { start, end } : "invalid"
}

export const isHex64 = (value: unknown): value is string => typeof value === "string" && HEX64.test(value)
