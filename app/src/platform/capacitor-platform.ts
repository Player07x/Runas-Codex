import { createAndroidBinary, type AndroidBinaryPlugin } from "./android-binary"
import { toBase64 } from "../core/binary-chunks"
export { toBase64, fromBase64 } from "../core/binary-chunks"
import { createAndroidVttApi } from "./android-room"
import { createAndroidUpdates } from "./android-updates"
import { createAndroidSyncShell } from "./android-sync"
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core"
import type { BackupInfo, Platform, RoomHostInfo, VaultEntry, VaultInfo, WriteCheck } from "./platform"
import { onAndroidReminderOpen, scheduleOnAndroid } from "./reminders"
import { CAPACITOR_READ_BATCH } from "./read-batch"

/**
 * Plataforma do Android (Capacitor): o cofre real, direto na pasta do disco, pelo plugin nativo `RunasVault`
 * (mobile/android/app/src/main/java/dev/runas/codex/vault/). As regras de gravação são as do desktop e ficam no lado
 * nativo: versão esperada, nada oculto, nada fora do cofre, temporário + troca, lixeira `.trash`, backup diário.
 */

type Expected = { mtime: number; size: number } | null | undefined
type NativeEntry = VaultEntry & { uri?: string }
type NativeInfo = VaultInfo & { mode?: "direct" | "saf" }
type NativeChange = { type: "changed"; entry: NativeEntry } | { type: "deleted"; path: string }

export interface SharedItem {
  text?: string
  subject?: string
  files: { name: string; mime?: string; base64: string }[]
}

interface RunasVaultPlugin extends AndroidBinaryPlugin {
  current(): Promise<{ vault: NativeInfo | null }>
  choose(options?: { allFiles?: boolean }): Promise<{ vault: NativeInfo | null }>
  create(): Promise<{ vault: NativeInfo | null }>
  access(): Promise<{ granted: boolean }>
  setWritable(options: { writable: boolean }): Promise<{ vault: NativeInfo | null }>
  list(options: { prefix?: string }): Promise<{ entries: NativeEntry[] }>
  read(options: { paths: string[] }): Promise<{ texts: Record<string, string> }>
  write(options: { path: string; content: string; expected?: { mtime: number; size: number } | null }): Promise<NativeEntry>
  readBinary(options: { path: string }): Promise<{ base64: string }>
  writeBinary(options: { path: string; base64: string; expected?: { mtime: number; size: number } | null }): Promise<NativeEntry>
  createFolder(options: { path: string }): Promise<void>
  rename(options: { from: string; to: string }): Promise<void>
  trash(options: { path: string }): Promise<void>
  listTrash(): Promise<{ entries: VaultEntry[] }>
  restoreTrash(options: { path: string; target: string }): Promise<NativeEntry>
  listTransferFiles(options: { includeWorlds: boolean }): Promise<{ entries: NativeEntry[] }>
  writeManagedTransfer(options: { path: string; base64: string; expected: { size: number; mtime: number } | null }): Promise<NativeEntry>
  readTomeAux(options: { path: string }): Promise<{ text: string | null; entry?: NativeEntry }>
  writeTomeAux(options: { path: string; content: string; expected: { size: number; mtime: number } | null }): Promise<NativeEntry>
  installSnippet(options: { css: string }): Promise<{ path: string }>
  backup(): Promise<BackupInfo>
  listBackups(): Promise<{ backups: BackupInfo[] }>
  backupsPath(): Promise<{ path: string }>
  backupAttachments(): Promise<{ on: boolean }>
  setBackupAttachments(options: { on: boolean }): Promise<{ on: boolean }>
  openFile(options: { path: string }): Promise<void>
  saveAs(options: { name: string; mime: string; base64: string }): Promise<{ name: string | null }>
  saveStreamStart(options: { name: string; mime: string }): Promise<{ id: number | null; name?: string }>
  saveStreamWrite(options: { id: number; base64: string }): Promise<void>
  saveStreamFinish(options: { id: number }): Promise<{ name: string }>
  saveStreamAbort(options: { id: number }): Promise<void>
  appVersion(): Promise<{ version: string }>
  printDocument(options: { name: string }): Promise<void>
  setAgendaWidget(options: { items: { when: string; title: string }[] }): Promise<void>
  addListener(event: "change", listener: (data: { changes: NativeChange[] }) => void): Promise<PluginListenerHandle>
  addListener(event: "share", listener: (data: SharedItem) => void): Promise<PluginListenerHandle>
  addListener(event: "open", listener: (data: { route: string }) => void): Promise<PluginListenerHandle>
  regrant(): Promise<{ vault: NativeInfo | null }>
  checkWrite(): Promise<WriteCheck>
}

export const RunasVault = registerPlugin<RunasVaultPlugin>("RunasVault")
/** Tamanho de cada pedaço da exportação em pedaços pela ponte do Capacitor (vira ~2,7 MB de base64). */
const SAVE_CHUNK = 2 * 1024 * 1024

/** Só passa `expected` quando foi dado (ausente = grava por cima; `null` = só cria), como no desktop. */
function withExpected<T extends object>(options: T, expected: Expected): T & { expected?: { mtime: number; size: number } | null } {
  return expected === undefined ? options : { ...options, expected: expected && { mtime: expected.mtime, size: expected.size } }
}

export function createCapacitorPlatform(): Platform {
  const binary = createAndroidBinary(RunasVault)
  let root: string | null = null
  let saf = false
  const sources = new Map<string, string>()
  const remember = (info: NativeInfo | null) => {
    if (root !== (info?.path ?? null)) sources.clear()
    root = info?.path ?? null
    saf = info?.mode === "saf"
    return info
  }
  const rememberEntry = (entry: NativeEntry) => {
    if (entry.uri) sources.set(entry.path, entry.uri)
    return entry
  }
  const forget = (path: string) => {
    for (const key of sources.keys()) if (key === path || key.startsWith(path + "/")) sources.delete(key)
  }
  const result: Platform = {
    kind: "capacitor",
    ...createAndroidUpdates(),
    vault: async () => remember((await RunasVault.current()).vault),
    chooseVault: async () => { await result.vtt?.closeWorld(); return remember((await RunasVault.choose()).vault) },
    createVault: async () => { await result.vtt?.closeWorld(); return remember((await RunasVault.create()).vault) },
    setWritable: async (writable) => { if(!writable)await result.vtt?.closeWorld(); return remember((await RunasVault.setWritable({ writable })).vault) },
    async listVault(prefix) {
      const { entries } = await RunasVault.list({ prefix: prefix ?? "" })
      for (const path of sources.keys()) if (!prefix || path.startsWith(prefix)) sources.delete(path)
      return entries.map(rememberEntry)
    },
    async readTexts(paths) {
      const out: Record<string, string> = {}
      for (let i = 0; i < paths.length; i += CAPACITOR_READ_BATCH) Object.assign(out, (await RunasVault.read({ paths: paths.slice(i, i + CAPACITOR_READ_BATCH) })).texts)
      return out
    },
    writeText: async (path, content, expected) => rememberEntry(await RunasVault.write(withExpected({ path, content }, expected))),
    createFolder: (path) => RunasVault.createFolder({ path }),
    rename: async (from, to) => { await RunasVault.rename({ from, to }); forget(from) },
    trash: async (path) => { await RunasVault.trash({ path }); forget(path) },
    watch(listener) {
      const handle = RunasVault.addListener("change", (data) => {
        for (const change of data.changes) {
          if (change.type === "changed") rememberEntry(change.entry)
          else forget(change.path)
        }
        listener(data.changes)
      })
      return () => void handle.then((h) => h.remove())
    },
    backup: () => RunasVault.backup(),
    listBackups: async () => (await RunasVault.listBackups()).backups,
    backupAttachments: async () => (await RunasVault.backupAttachments()).on,
    setBackupAttachments: async (on) => (await RunasVault.setBackupAttachments({ on })).on,
    async revealBackups() {
      // O Android não abre a pasta do app num gerenciador de arquivos: o caminho vai para o aviso na tela.
      const { path } = await RunasVault.backupsPath()
      window.dispatchEvent(new CustomEvent("runas-codex:aviso", { detail: { title: "Backups", body: `Ficam em ${path} (zip com as notas e, se ligado, os anexos).` } }))
    },
    fileUrl: (path) => {
      const source = saf ? sources.get(path) : root ? `${root}/${path}` : null
      return source ? Capacitor.convertFileSrc(source) : null
    },
    openFile: (path) => RunasVault.openFile({ path }),
    installSnippet: async (css) => (await RunasVault.installSnippet({ css })).path,
    async notify(title, body) {
      window.dispatchEvent(new CustomEvent("runas-codex:aviso", { detail: { title, body } }))
    },
    scheduleReminders: (reminders) => scheduleOnAndroid(reminders),
    onReminderOpen: onAndroidReminderOpen,
    saveFile: async (name, content, mime) => (await RunasVault.saveAs({ name, mime, base64: toBase64(new TextEncoder().encode(content)) })).name,
    async hostRoom(id): Promise<RoomHostInfo> {
      await result.vtt!.openWorld(id)
      const state=await result.vtt!.player.start()
      return {lanUrl:state.localUrl!,code:state.key!}
    },
    async stopRoom() { await result.vtt!.player.stop() },
    readBinary: binary.read,
    writeBinary: async (path, bytes, expected) => rememberEntry(await binary.write(path, bytes, expected)),
    saveBytes: async (name, bytes, mime) => (await RunasVault.saveAs({ name, mime, base64: toBase64(bytes) })).name,
    appVersion: async () => (await RunasVault.appVersion()).version,
    listTrash: async () => (await RunasVault.listTrash()).entries,
    restoreTrash: async (path, target) => rememberEntry(await RunasVault.restoreTrash({ path, target })),
    listTransferFiles: async (includeWorlds = true) => (await RunasVault.listTransferFiles({ includeWorlds })).entries.map(rememberEntry),
    writeManagedTransfer: async (path, bytes, expected) => rememberEntry(await binary.write(path, bytes, expected, true)),
    printDocument: (name = "Runas-Codex") => RunasVault.printDocument({ name }),
    async openSave(name, mime) {
      // U50 (ADR 0037): o pacote vai em pedaços de 2 MB; um base64 do tamanho do pacote não cabe na ponte.
      const { id } = await RunasVault.saveStreamStart({ name, mime })
      if (id == null) return null
      return {
        async write(bytes) {
          for (let at = 0; at < bytes.length; at += SAVE_CHUNK) await RunasVault.saveStreamWrite({ id, base64: toBase64(bytes.subarray(at, at + SAVE_CHUNK)) })
        },
        close: async () => (await RunasVault.saveStreamFinish({ id })).name,
        abort: () => RunasVault.saveStreamAbort({ id }),
      }
    },
    // U91 (item 5): devolver a permissão da pasta e a opção avançada do acesso a todos os arquivos.
    regrantVault: async () => { await result.vtt?.closeWorld(); return remember((await RunasVault.regrant()).vault) },
    chooseVaultAllFiles: async () => { await result.vtt?.closeWorld(); return remember((await RunasVault.choose({ allFiles: true })).vault) },
    // U110: cria, troca e apaga um arquivo de teste pelo caminho de cada gravação; nada fica no cofre.
    checkWrite: () => RunasVault.checkWrite(),
    writeBinaryStream: async (path, size, expected, produce, managed) => rememberEntry(await binary.writeStream(path, size, expected, produce, managed)),
    readBinaryStream: binary.readStream,
    // 1.10 (U127, ADR 0040): a casca da sincronização com os aparelhos pareados (plugin `RunasSync`).
    syncShell: async () => createAndroidSyncShell(),
    // Runas-Tome (ADR 0041): o auxiliar de um capítulo, pela área confinada `.runas/tome` (como as mesas).
    async readTomeAux(path) {
      const { text, entry } = await RunasVault.readTomeAux({ path })
      return text == null || !entry ? null : { text, entry: { path, size: entry.size, mtime: entry.mtime } }
    },
    writeTomeAux: async (path, content, expected) => {
      const entry = await RunasVault.writeTomeAux({ path, content, expected: expected && { size: expected.size, mtime: expected.mtime } })
      return { path, size: entry.size, mtime: entry.mtime }
    },
  }
  result.vtt = createAndroidVttApi(result)
  return result
}
