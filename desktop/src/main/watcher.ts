import { watch, type FSWatcher } from "node:fs"
import { realpath, stat } from "node:fs/promises"
import { join } from "node:path"
import type { VaultChange, VaultEntry } from "../shared/ipc"
import { listVault, sameVersion } from "./vault"
import { detectSyncConflict } from "../../../app/src/core/sync-conflicts"

/**
 * Observa o cofre e junta as mudanças feitas fora do app (Obsidian, Syncthing…) em lotes. Pastas e arquivos com
 * ponto ficam de fora (inclusive os temporários do próprio app). O que o app acabou de gravar não volta como mudança.
 */
export class VaultWatcher {
  private watcher: FSWatcher | null = null
  private pending = new Set<string>()
  private timer: NodeJS.Timeout | null = null
  private readonly ownWrites = new Map<string, { mtime: number; size: number; at: number }>()
  /** O sistema avisou sem dizer o quê (fila cheia) ou o observador caiu: a sincronização lista o cofre inteiro (D2). */
  private lost = false

  constructor(
    private readonly root: string,
    private readonly onChanges: (changes: VaultChange[]) => void,
    private readonly delay = 250,
  ) {}

  async start(): Promise<void> {
    const realRoot = await realpath(this.root)
    const later = () => {
      if (this.timer) clearTimeout(this.timer)
      this.timer = setTimeout(() => void this.flush(realRoot), this.delay)
    }
    this.watcher = watch(realRoot, { recursive: true }, (_event, filename) => {
      if (!filename) { this.lost = true; later(); return }
      const path = filename.toString().split(/[\\/]/).join("/")
      if (path.split("/").some((part) => part.startsWith("."))) return
      this.pending.add(path)
      later()
    })
    this.watcher.on("error", () => {
      this.stop()
      this.onChanges([{ type: "rescan" }])
    })
  }

  /** Registra uma gravação do próprio app, para não avisá-la como mudança externa. */
  remember(entry: VaultEntry): void {
    this.ownWrites.set(entry.path, { mtime: entry.mtime, size: entry.size, at: Date.now() })
  }

  /** Esquece um caminho que o app removeu ou moveu (para não avisar a remoção). */
  forget(path: string): void {
    this.ownWrites.set(path, { mtime: -1, size: -1, at: Date.now() })
  }

  private async flush(realRoot: string): Promise<void> {
    const paths = [...this.pending]
    this.pending.clear()
    const changes: VaultChange[] = this.lost ? [{ type: "rescan" }] : []
    this.lost = false
    const now = Date.now()
    for (const [path, own] of this.ownWrites) if (now - own.at > 5000) this.ownWrites.delete(path)
    for (const path of paths) {
      // A cópia de conflito é avisada e também segue como mudança comum: o índice precisa mostrá-la e esquecê-la.
      const conflict = detectSyncConflict(path)
      if (conflict) changes.push({ type: "conflict", conflict })
      const own = this.ownWrites.get(path)
      try {
        const info = await stat(join(realRoot, ...path.split("/")))
        if (info.isDirectory()) {
          // Pasta nova (ou movida para dentro): avisa cada arquivo dela.
          for (const entry of await listVault(realRoot, path + "/")) changes.push({ type: "changed", entry })
          continue
        }
        const entry = { path, size: info.size, mtime: info.mtimeMs }
        if (own && sameVersion(entry, own)) continue
        changes.push({ type: "changed", entry })
      } catch {
        if (own && own.mtime === -1) continue
        changes.push({ type: "deleted", path })
      }
    }
    if (changes.length) this.onChanges(changes)
  }

  stop(): void {
    this.watcher?.close()
    this.watcher = null
    if (this.timer) clearTimeout(this.timer)
  }
}
