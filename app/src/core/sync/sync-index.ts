import { foldName } from "../text"
import { syncPathStatus } from "./paths"
import { SYNC_MAX_FILE, TOMBSTONE_TTL, type DeviceId, type FileStat, type SyncFile, type SyncIndex, type SyncProblem, type SyncRecord, type VersionVector, type WireRecord } from "./types"
import { bumpVersion } from "./version"

const HEX64 = /^[0-9a-f]{64}$/
export const isDeviceId = (value: unknown): value is DeviceId => typeof value === "string" && HEX64.test(value)

export function createIndex(device: DeviceId, id: string = crypto.randomUUID()): SyncIndex {
  if (!isDeviceId(device)) throw new Error("Id de aparelho inválido.")
  return { id, device, seq: 0, records: new Map(), peers: new Map() }
}

const sameStat = (a: FileStat | null, b: FileStat): boolean => !!a && a.size === b.size && a.mtime === b.mtime

export interface ScanOptions {
  includeWorlds: boolean
  now: number
  maxFileSize?: number
  /**
   * Varredura parcial (1.11, D2): `files` traz só o que existe nestes caminhos (arquivos ou pastas inteiras). Um registro
   * fora deles fica como está; dentro deles, o que não veio na lista virou lápide.
   */
  scope?: readonly string[]
}

/** O caminho é um dos de `scope` ou está dentro de uma das pastas. */
export function inScope(scope: readonly string[]): (path: string) => boolean {
  const exact = new Set(scope), folders = scope.map(path => path + "/")
  return path => exact.has(path) || folders.some(folder => path.startsWith(folder))
}
export interface ScanResult {
  /** Caminhos que ganharam versão nova neste aparelho (editados, criados ou apagados). */
  changed: string[]
  problems: SyncProblem[]
}

/**
 * Compara o disco com o índice. Só calcula o SHA-256 do que mudou de tamanho ou data; conteúdo igual com data nova
 * (arquivo “tocado”) não vira versão. Arquivo que sumiu vira lápide. Arquivos que não viajam (pastas ocultas, mesas
 * desligadas neste aparelho, nomes inválidos, grandes demais) não mexem no índice.
 */
export async function scanIndex(index: SyncIndex, files: readonly SyncFile[], hash: (paths: string[]) => Promise<Record<string, string>>, options: ScanOptions): Promise<ScanResult> {
  const max = options.maxFileSize ?? SYNC_MAX_FILE
  const problems: SyncProblem[] = [], present = new Map<string, FileStat>(), seen = new Set<string>(), folded = new Map<string, string>()
  const within = options.scope ? inScope(options.scope) : () => true
  // Parcial com arquivo novo: os nomes que já viajam valem para a conferência de maiúsculas e acentos.
  if (options.scope && files.some(file => !index.records.has(file.path))) {
    for (const record of index.records.values()) if (record.hash !== null && !within(record.path)) folded.set(foldName(record.path), record.path)
  }
  for (const file of files) {
    if (!within(file.path)) continue
    const status = syncPathStatus(file.path, options.includeWorlds)
    if (status.kind === "skip") continue
    if (status.kind === "problem") { problems.push({ path: file.path, reason: status.reason }); continue }
    seen.add(file.path)
    const key = foldName(file.path), other = folded.get(key)
    if (other) { problems.push({ path: file.path, reason: `Só difere de “${other}” por maiúsculas ou acentos; o Windows e o Android veem os dois como um só.` }); continue }
    folded.set(key, file.path)
    if (file.size > max) { problems.push({ path: file.path, reason: `Passa de ${Math.round(max / 1048576)} MB.` }); continue }
    present.set(file.path, { size: file.size, mtime: file.mtime })
  }
  const toHash = [...present].filter(([path, stat]) => { const record = index.records.get(path); return !record || record.hash === null || !sameStat(record.stat, stat) }).map(([path]) => path)
  const hashes = toHash.length ? await hash(toHash) : {}
  const changed: string[] = []
  for (const path of toHash) {
    const stat = present.get(path)!, digest = hashes[path]
    if (!digest || !HEX64.test(digest)) continue // sumiu ou não deu para ler: fica para a próxima varredura
    const record = index.records.get(path)
    if (record && record.hash === digest) { record.stat = stat; continue }
    index.records.set(path, { path, hash: digest, size: stat.size, mtime: stat.mtime, version: bumpVersion(record?.version ?? {}, index.device), origin: index.device, seq: ++index.seq, stat })
    changed.push(path)
  }
  for (const record of index.records.values()) {
    if (record.hash === null || seen.has(record.path) || !within(record.path)) continue
    if (syncPathStatus(record.path, options.includeWorlds).kind !== "sync") continue // deixou de viajar: não é exclusão
    index.records.set(record.path, { path: record.path, hash: null, size: 0, mtime: options.now, version: bumpVersion(record.version, index.device), origin: index.device, deletedAt: options.now, seq: ++index.seq, stat: null })
    changed.push(record.path)
  }
  pruneTombstones(index, options.now)
  return { changed, problems }
}

/** Esquece as lápides vencidas (o arquivo pode voltar de um aparelho sumido há mais tempo, mas nunca some). */
export function pruneTombstones(index: SyncIndex, now: number): void {
  for (const [path, record] of index.records) if (record.hash === null && (record.deletedAt ?? 0) < now - TOMBSTONE_TTL) index.records.delete(path)
}

export function toWire(record: SyncRecord | WireRecord): WireRecord {
  const wire: WireRecord = { path: record.path, hash: record.hash, size: record.size, mtime: record.mtime, version: record.version, origin: record.origin, seq: record.seq }
  if (record.deletedAt !== undefined) wire.deletedAt = record.deletedAt
  return wire
}

/** O que mudou desde `since`, em ordem, só com o que viaja a partir deste aparelho. */
export function recordsSince(index: SyncIndex, since: number, includeWorlds: boolean, limit = Infinity): { records: WireRecord[]; seq: number; more: boolean } {
  const all = [...index.records.values()].filter(record => record.seq > since && syncPathStatus(record.path, includeWorlds).kind === "sync").sort((a, b) => a.seq - b.seq)
  if (all.length <= limit) return { records: all.map(toWire), seq: index.seq, more: false }
  const page = all.slice(0, Math.max(1, limit))
  return { records: page.map(toWire), seq: page[page.length - 1]!.seq, more: true }
}

const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0
const time = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0

function parseVersion(value: unknown): VersionVector | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const entries = Object.entries(value)
  if (entries.length > 64 || !entries.every(([device, n]) => isDeviceId(device) && count(n) && n > 0)) return null
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)))
}

/** Lê um registro que chegou de outro aparelho; qualquer campo fora do formato descarta o registro inteiro. */
export function parseWireRecord(value: unknown): WireRecord | null {
  if (!value || typeof value !== "object") return null
  const item = value as Record<string, unknown>
  const version = parseVersion(item.version)
  if (typeof item.path !== "string" || !item.path || item.path.length > 4096 || !version || !Object.keys(version).length) return null
  if (!(item.hash === null || (typeof item.hash === "string" && HEX64.test(item.hash)))) return null
  if (!count(item.size) || !time(item.mtime) || !isDeviceId(item.origin) || !count(item.seq) || item.seq < 1) return null
  if (item.deletedAt !== undefined && !time(item.deletedAt)) return null
  const record: WireRecord = { path: item.path, hash: item.hash, size: item.size, mtime: item.mtime, version, origin: item.origin, seq: item.seq }
  if (item.hash === null) record.deletedAt = time(item.deletedAt) ? item.deletedAt : item.mtime
  return record
}

/** Formato guardado fora do cofre (desktop: `userData`; Android: armazenamento privado do app). */
interface StoredIndex { format: 1; id: string; device: DeviceId; seq: number; records: SyncRecord[]; peers: [DeviceId, { index: string; seq: number }][] }

export function serializeIndex(index: SyncIndex): string {
  const stored: StoredIndex = { format: 1, id: index.id, device: index.device, seq: index.seq, records: [...index.records.values()], peers: [...index.peers] }
  return JSON.stringify(stored)
}

/** Índice corrompido ou de outro aparelho devolve `null`: o motor recria e os pares voltam a juntar, sem apagar nada. */
export function deserializeIndex(text: string, device: DeviceId): SyncIndex | null {
  let stored: Partial<StoredIndex>
  try { stored = JSON.parse(text) as Partial<StoredIndex> } catch { return null }
  if (!stored || stored.format !== 1 || stored.device !== device || typeof stored.id !== "string" || !count(stored.seq) || !Array.isArray(stored.records) || !Array.isArray(stored.peers)) return null
  const index = createIndex(device, stored.id)
  index.seq = stored.seq
  for (const item of stored.records) {
    const record = parseWireRecord(item)
    if (!record || record.seq > index.seq) return null
    const stat = (item as Partial<SyncRecord>).stat
    index.records.set(record.path, { ...record, stat: stat && count(stat.size) && time(stat.mtime) ? { size: stat.size, mtime: stat.mtime } : null })
  }
  for (const entry of stored.peers) {
    if (!Array.isArray(entry) || !isDeviceId(entry[0]) || !entry[1] || typeof entry[1].index !== "string" || !count(entry[1].seq)) return null
    index.peers.set(entry[0], { index: entry[1].index, seq: entry[1].seq })
  }
  return index
}
