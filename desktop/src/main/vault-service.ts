import { cp, mkdir, mkdtemp, readFile, readdir, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { app, BrowserWindow, dialog, shell, type OpenDialogOptions } from "electron"
import { IPC, type BackupInfo, type VaultChange, type VaultEntry, type VaultInfo } from "../shared/ipc"
import { backupFolder, backupVault, checkWritable, createFolder, createVault, listBackups, listVault, readBinary, readTexts, renamePath, trashPath, writeBinarySafe, writeTextSafe, type WriteCheck } from "./vault"
import { createWritePace } from "./write-pace"
import { installSnippet, mediaFile } from "./vault-files"
import { VaultWatcher } from "./watcher"
import { listTrash, restoreTrash } from "./trash"
import { WriteQueue } from "./write-queue"
import { listTransferFiles, readTomeAux, writeManagedTransfer, writeTomeAux } from "./vault-transfer"
import { DEFAULT_BACKUP_SCHEDULE, nextBackupAt, normalizeBackupSchedule, type BackupSchedule } from "../../../app/src/core/backup-schedule"
import { detectSyncConflict, findSyncConflicts, type SyncConflict } from "../../../app/src/core/sync-conflicts"

interface Config {
  vaultPath?: string
  /** Cofres em que o usuário liberou a gravação (ou que o app criou). */
  writable?: string[]
  backupSchedule?: BackupSchedule
}

const DAY = 24 * 60 * 60 * 1000

async function isFolder(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

/**
 * O cofre aberto no desktop: escolher/criar, ler e gravar com as regras de segurança, observar mudanças externas e
 * fazer backups. A configuração fica em `userData/config.json`, fora do cofre.
 */
export class VaultService {
  private config: Config = {}
  private path: string | null = null
  private watcher: VaultWatcher | null = null
  /** No teste, o cofre vem da linha de comando e nada é lembrado. */
  private ephemeral = false
  private ephemeralWritable = false
  private scheduleTimer: NodeJS.Timeout | null = null
  private readonly writes = new WriteQueue()
  /** Gravações em lote num ritmo menor, para não parecer ransomware ao antivírus (U91). */
  private readonly pace = createWritePace()

  constructor(
    private readonly window: () => BrowserWindow | null,
    /** Avisa que o cofre vai mudar (a mesa aberta, que mora dentro dele, precisa fechar). */
    private readonly beforeSwitch: () => void | Promise<void> = () => undefined,
  ) {}

  private get configFile(): string {
    return join(app.getPath("userData"), "config.json")
  }

  private get backupsDir(): string {
    return backupFolder(join(app.getPath("userData"), "backups"), this.path ?? "")
  }

  async load(): Promise<void> {
    try {
      this.config = JSON.parse(await readFile(this.configFile, "utf8")) as Config
    } catch {
      this.config = {}
    }
    this.config.backupSchedule = normalizeBackupSchedule(this.config.backupSchedule)
    if (this.config.vaultPath && (await isFolder(this.config.vaultPath))) await this.open(this.config.vaultPath)
  }

  /** Teste (`--smoke`): abre `path` sem lembrar; com `writable`, trabalha numa cópia temporária gravável. */
  async openForSmoke(path: string | undefined, writable: boolean): Promise<void> {
    this.ephemeral = true
    if (!path || !(await isFolder(path))) return
    if (writable) {
      const copy = join(await mkdtemp(join(tmpdir(), "runas-codex-smoke-")), basename(path))
      await cp(path, copy, { recursive: true })
      this.ephemeralWritable = true
      path = copy
    }
    await this.open(path)
  }

  private async save(): Promise<void> {
    if (this.ephemeral) return
    await mkdir(app.getPath("userData"), { recursive: true })
    await writeFile(this.configFile, JSON.stringify(this.config, null, 2) + "\n")
  }

  private async open(path: string): Promise<void> {
    await this.beforeSwitch()
    this.watcher?.stop()
    this.clearScheduledBackup()
    this.path = path
    // Todas as janelas do app (a principal e as de nota) ficam sabendo do que mudou fora do app.
    this.watcher = new VaultWatcher(path, (changes: VaultChange[]) => this.send(changes))
    await this.watcher.start().catch(() => {
      this.watcher = null
    })
    this.armScheduledBackup()
  }

  private clearScheduledBackup(): void {
    if (this.scheduleTimer) clearTimeout(this.scheduleTimer)
    this.scheduleTimer = null
  }

  private armScheduledBackup(): void {
    this.clearScheduledBackup()
    const schedule = normalizeBackupSchedule(this.config.backupSchedule)
    this.config.backupSchedule = schedule
    const at = nextBackupAt(new Date(), schedule)
    if (!at || !this.path || this.ephemeral) return
    // setTimeout accepts a signed 32-bit delay; re-arm in chunks for a distant occurrence.
    const delay = Math.max(1, Math.min(at.getTime() - Date.now(), 2_147_000_000))
    this.scheduleTimer = setTimeout(() => {
      this.scheduleTimer = null
      void this.backup().catch(() => undefined).finally(() => this.armScheduledBackup())
    }, delay)
  }

  private send(changes: VaultChange[]): void {
    for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send(IPC.vaultChanged, changes)
  }

  /**
   * Com uma janela extra de nota aberta, o que o app grava também é avisado às janelas (o observador não avisa as
   * gravações do próprio app). A janela que gravou já tem aquela versão e ignora o aviso.
   */
  private notify(changes: VaultChange[]): void {
    if (BrowserWindow.getAllWindows().length > 1) this.send(changes)
  }

  info(): VaultInfo | null {
    if (!this.path) return null
    const writable = this.ephemeral ? this.ephemeralWritable : (this.config.writable ?? []).includes(this.path)
    return { name: basename(this.path), path: this.path, readOnly: !writable }
  }

  get rootPath(): string | null {
    return this.path
  }

  private root(): string {
    if (!this.path) throw new Error("Nenhum cofre aberto. Escolha a pasta em Configurações.")
    return this.path
  }

  private writableRoot(): string {
    const root = this.root()
    if (this.info()!.readOnly) throw new Error("Cofre em somente leitura. Libere a gravação em Configurações › Cofre.")
    return root
  }

  private async pickFolder(options: OpenDialogOptions): Promise<string | null> {
    const window = this.window()
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  }

  async choose(): Promise<VaultInfo | null> {
    const chosen = await this.pickFolder({ title: "Abrir pasta do cofre", properties: ["openDirectory"], defaultPath: this.path ?? app.getPath("documents") })
    if (!chosen) return this.info()
    await this.open(chosen)
    this.config.vaultPath = chosen
    await this.save()
    return this.info()
  }

  async create(): Promise<VaultInfo | null> {
    const chosen = await this.pickFolder({
      title: "Criar cofre: escolha ou crie uma pasta vazia",
      buttonLabel: "Criar cofre aqui",
      properties: ["openDirectory", "createDirectory"],
      defaultPath: app.getPath("documents"),
    })
    if (!chosen) return this.info()
    const existing = (await readdir(chosen)).filter((name) => !name.startsWith("."))
    if (existing.length) throw new Error("Escolha uma pasta vazia para o cofre novo (para abrir um cofre que já existe, use “Abrir pasta”).")
    await createVault(chosen)
    await this.open(chosen)
    this.config.vaultPath = chosen
    this.config.writable = [...new Set([...(this.config.writable ?? []), chosen])]
    await this.save()
    return this.info()
  }

  /** Liberar a gravação faz um backup antes, para poder voltar atrás. */
  async setWritable(writable: boolean): Promise<VaultInfo | null> {
    const root = this.root()
    if (this.ephemeral) {
      this.ephemeralWritable = writable
      return this.info()
    }
    if (writable) await this.backup()
    const list = new Set(this.config.writable ?? [])
    if (writable) list.add(root)
    else list.delete(root)
    this.config.writable = [...list]
    await this.save()
    return this.info()
  }

  list(prefix: string): Promise<VaultEntry[]> {
    return listVault(this.root(), prefix)
  }

  read(paths: string[]): Promise<Record<string, string>> {
    return readTexts(this.root(), paths)
  }

  /** Backup automático antes da primeira gravação de cada dia. */
  private async dailyBackup(): Promise<void> {
    if (this.ephemeral) return
    const last = (await listBackups(this.backupsDir))[0]
    if (!last || Date.now() - last.createdAt > DAY) await this.backup()
  }

  backupSchedule(): BackupSchedule {
    return normalizeBackupSchedule(this.config.backupSchedule ?? DEFAULT_BACKUP_SCHEDULE)
  }

  async setBackupSchedule(schedule: Partial<BackupSchedule>): Promise<BackupSchedule> {
    this.config.backupSchedule = normalizeBackupSchedule({ ...this.backupSchedule(), ...schedule })
    await this.save()
    this.armScheduledBackup()
    return this.config.backupSchedule
  }

  async write(path: string, content: string, expected: { mtime: number; size: number } | null | undefined): Promise<VaultEntry> {
    const root = this.writableRoot()
    return this.writes.run(root + "\0" + path, async () => {
      await this.dailyBackup()
      await this.pace()
      const entry = await writeTextSafe(root, path, content, expected)
      this.watcher?.remember(entry)
      this.notify([{ type: "changed", entry }])
      return entry
    })
  }

  readBinary(path: string): Promise<Uint8Array> {
    return readBinary(this.root(), path)
  }

  async writeBinary(path: string, bytes: Uint8Array, expected: { mtime: number; size: number } | null | undefined): Promise<VaultEntry> {
    const root = this.writableRoot()
    return this.writes.run(root + "\0" + path, async () => {
      await this.dailyBackup()
      await this.pace()
      const entry = await writeBinarySafe(root, path, bytes, expected)
      this.watcher?.remember(entry)
      this.notify([{ type: "changed", entry }])
      return entry
    })
  }

  async createFolder(path: string): Promise<void> {
    await createFolder(this.writableRoot(), path)
  }

  async rename(from: string, to: string): Promise<void> {
    const root = this.writableRoot()
    await this.dailyBackup()
    this.watcher?.forget(from)
    await this.pace()
    await renamePath(root, from, to)
    try {
      const info = await stat(join(root, ...to.split("/")))
      if (info.isFile()) {
        const entry = { path: to, size: info.size, mtime: info.mtimeMs }
        this.watcher?.remember(entry)
        this.notify([{ type: "deleted", path: from }, { type: "changed", entry }])
      }
    } catch {
      /* o observador avisa */
    }
  }

  async trash(path: string): Promise<void> {
    const root = this.writableRoot()
    this.watcher?.forget(path)
    await this.pace()
    await trashPath(root, path)
    this.notify([{ type: "deleted", path }])
  }

  /** “Testar gravação” (U91): o mesmo caminho de uma gravação, num arquivo de teste que não fica no cofre. */
  checkWrite(): Promise<WriteCheck> {
    return checkWritable(this.writableRoot())
  }

  backup(): Promise<BackupInfo> {
    const schedule = this.backupSchedule()
    return backupVault(this.root(), this.backupsDir, schedule.keep, schedule.attachments)
  }

  listBackups(): Promise<BackupInfo[]> {
    return this.path ? listBackups(this.backupsDir) : Promise.resolve([])
  }

  /** Abre um anexo de mídia ou PDF no programa padrão (nunca executáveis: só os tipos de `VAULT_FILE_TYPES`). */
  async openFile(path: string): Promise<void> {
    const file = await mediaFile(this.root(), path)
    if (!file) throw new Error(`“${path}” não é um anexo que o app abre.`)
    const error = await shell.openPath(file)
    if (error) throw new Error(error)
  }

  installSnippet(css: string): Promise<string> {
    return installSnippet(this.writableRoot(), css)
  }

  async revealBackups(): Promise<void> {
    await mkdir(this.backupsDir, { recursive: true })
    await shell.openPath(this.backupsDir)
  }

  async listSyncConflicts(): Promise<SyncConflict[]> {
    return findSyncConflicts((await this.list("")).map((entry) => entry.path))
  }

  async archiveSyncConflict(path: string): Promise<string> {
    const conflict = detectSyncConflict(path)
    if (!conflict) throw new Error("O arquivo não é uma cópia de conflito reconhecida.")
    const root = this.writableRoot()
    await this.dailyBackup()
    this.watcher?.forget(path)
    const archived = await trashPath(root, path)
    this.notify([{ type: "deleted", path }])
    return archived
  }

  stop(): void {
    this.watcher?.stop()
    this.clearScheduledBackup()
  }

  listTrash(): Promise<VaultEntry[]> { return listTrash(this.root()) }
  async restoreTrash(path: string, target: string): Promise<VaultEntry> {
    const root = this.writableRoot()
    await this.dailyBackup()
    const entry = await restoreTrash(root, path, target)
    this.watcher?.remember(entry); this.send([{ type: "changed", entry }])
    return entry
  }
  listTransferFiles(includeWorlds = true): Promise<VaultEntry[]> { return listTransferFiles(this.root(), includeWorlds) }
  async writeManagedTransfer(path: string, bytes: Uint8Array, expected: { size: number; mtime: number } | null): Promise<VaultEntry> {
    const root = this.writableRoot()
    return this.writes.run(root + "\0" + path, async () => {
      await this.dailyBackup()
      return writeManagedTransfer(root, path, bytes, expected)
    })
  }
  /** Runas-Tome (ADR 0041): o auxiliar de um capítulo, na área `.runas/tome`, como as mesas. */
  readTomeAux(path: string): Promise<{ text: string; entry: VaultEntry } | null> { return readTomeAux(this.root(), path) }
  async writeTomeAux(path: string, content: string, expected: { size: number; mtime: number } | null): Promise<VaultEntry> {
    const root = this.writableRoot()
    return this.writes.run(root + "\0" + path, async () => {
      await this.dailyBackup()
      await this.pace()
      return writeTomeAux(root, path, content, expected)
    })
  }

  /**
   * 1.10 (U126): gravação da sincronização no cofre `root`, que precisa ainda ser o aberto e estar liberado para
   * gravar. Entra na mesma fila por caminho das gravações do app e no mesmo ritmo (U91). Não registra a gravação no
   * observador: ele a avisa à interface como mudança de fora, que é o que ela é (ADR 0040).
   */
  async syncWrite<T>(root: string, path: string, write: () => Promise<T>): Promise<T> {
    if (this.path !== root) throw new Error("O cofre mudou durante a sincronização.")
    const writable = this.writableRoot()
    return this.writes.run(writable + "\0" + path, async () => {
      await this.pace()
      return write()
    })
  }
}
