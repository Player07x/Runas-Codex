import { Sha256 } from "../transfer/sha256"
import type { SyncStore, SyncVault } from "./engine"
import type { DeviceId, FileStat, SyncFile, WireRecord } from "./types"

export const sha256Hex = (bytes: Uint8Array): string => new Sha256().update(bytes).hex()

interface MemoryFile { bytes: Uint8Array; mtime: number }

/**
 * Cofre em memória com as mesmas regras que a casca cumpre (versão esperada, conteúdo conferido pelo SHA-256, lixeira).
 * Serve aos testes (e, no PR B, ao transporte em memória do app no navegador). `network` liga os cofres pelo id do aparelho,
 * no papel da conexão com o par.
 */
export class MemorySyncVault implements SyncVault {
  readonly files = new Map<string, MemoryFile>()
  readonly trashed: { path: string; bytes: Uint8Array }[] = []
  /** Chamado a cada mudança, como o observador do cofre. */
  onChange: () => void = () => undefined

  constructor(readonly device: DeviceId, private readonly network: Map<DeviceId, MemorySyncVault>, private readonly clock: () => number) {
    network.set(device, this)
  }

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

  /** Caminho → SHA-256 de tudo o que está no cofre (para comparar aparelhos nos testes). */
  snapshot(): Record<string, string> {
    return Object.fromEntries([...this.files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, file]) => [path, sha256Hex(file.bytes)]))
  }

  async list(): Promise<SyncFile[]> {
    return [...this.files].map(([path, file]) => ({ path, size: file.bytes.length, mtime: file.mtime }))
  }

  async hash(paths: string[]): Promise<Record<string, string>> {
    const result: Record<string, string> = {}
    for (const path of paths) { const file = this.files.get(path); if (file) result[path] = sha256Hex(file.bytes) }
    return result
  }

  async download(peer: DeviceId, source: WireRecord, target: string, expected: FileStat | null): Promise<FileStat> {
    const file = this.network.get(peer)?.files.get(source.path)
    if (!file) throw new Error(`${source.path} não está mais no outro aparelho.`)
    if (sha256Hex(file.bytes) !== source.hash) throw new Error(`${source.path} mudou no outro aparelho durante a rodada.`)
    this.check(target, expected)
    return this.put(target, file.bytes)
  }

  async copy(from: string, to: string, hash: string, expectedFrom: FileStat, expected: FileStat | null): Promise<FileStat> {
    this.check(from, expectedFrom)
    const file = this.files.get(from)!
    if (sha256Hex(file.bytes) !== hash) throw new Error(`${from} mudou neste aparelho.`)
    this.check(to, expected)
    return this.put(to, file.bytes)
  }

  async keep(peer: DeviceId, source: WireRecord): Promise<void> {
    const file = this.network.get(peer)?.files.get(source.path)
    if (!file || sha256Hex(file.bytes) !== source.hash) throw new Error(`${source.path} mudou no outro aparelho durante a rodada.`)
    this.trashed.push({ path: source.path, bytes: file.bytes.slice() })
  }

  async trash(path: string, expected: FileStat): Promise<void> {
    this.check(path, expected)
    this.trashed.push({ path, bytes: this.files.get(path)!.bytes })
    this.files.delete(path)
    this.onChange()
  }
}

export class MemorySyncStore implements SyncStore {
  text: string | null = null
  async load() { return this.text }
  async save(text: string) { this.text = text }
}
