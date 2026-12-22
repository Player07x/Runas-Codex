import type { BackupInfo, Platform, RoomHostInfo, VaultChange, VaultEntry, VaultInfo } from "./platform"
import { ALL_NOTES } from "../lib/links"
import { DEMO_ASSETS, DEMO_TEXT_FILES } from "../data/demo-vault"
import { generateLargeVault } from "../core/large-vault"
import { isAndroidApp, onAndroidReminderOpen, scheduleInBrowser, scheduleOnAndroid } from "./reminders"
import { DEFAULT_BACKUP_SCHEDULE, normalizeBackupSchedule, type BackupSchedule } from "../core/backup-schedule"
import { demoUpdates } from "./demo-updates"
import { isTomeAuxPath } from "../core/sync/paths"

/**
 * Plataforma em memória: o cofre de exemplo do navegador (e dos testes). Aceita gravar, mas nada vai para o disco —
 * recarregar a página volta ao exemplo. Segue as mesmas regras da plataforma real (versão esperada, lixeira…).
 */
export function createMemoryPlatform(onNotify?: (title: string, body: string) => void): Platform {
  const files = new Map<string, { content: string; mtime: number; bytes?: Uint8Array; assetUrl?: string }>([
    ...ALL_NOTES.map((n) => [n.path, { content: n.markdown, mtime: Date.parse(n.updated) }] as const),
    ...Object.entries(DEMO_TEXT_FILES).map(([path, content]) => [path, { content, mtime: Date.parse("2026-10-14T09:00:00") }] as const),
    // Anexos: só o nome entra no cofre; a imagem vem empacotada com o app (`fileUrl`).
    ...Object.keys(DEMO_ASSETS).map((path) => [path, { content: "", mtime: Date.parse("2026-10-14T09:00:00"), assetUrl: DEMO_ASSETS[path] }] as const),
    // `?cofre-grande=10000` no navegador acrescenta notas geradas, para medir lista, árvore, busca e gráfico (T6).
    ...largeVaultFiles(),
  ])
  const listeners = new Set<(changes: VaultChange[]) => void>()
  // Endereços `blob:` dos anexos gravados nesta aba (a imagem colada aparece na nota sem ir para o disco).
  const blobUrls = new Map<Uint8Array, string>()
  const backups: BackupInfo[] = []
  let vault: VaultInfo = { name: "Mesa do João (exemplo)", path: "Exemplo em memória — nada é salvo", readOnly: false }
  let clock = Date.now()
  const entry = (path: string): VaultEntry => {
    const file = files.get(path)!
    return { path, size: file.bytes ? file.bytes.byteLength : new TextEncoder().encode(file.content).length, mtime: file.mtime }
  }
  const hidden = (path: string) => path.split("/").some((part) => part.startsWith("."))
  const ensureWritable = (path: string) => {
    if (vault.readOnly) throw new Error("Cofre em somente leitura. Libere a gravação em Configurações › Cofre.")
    // U91: ?gravacao-bloqueada simula a pasta barrada pela segurança do sistema (para conferir o aviso e o rascunho).
    if (writeBlocked()) throw new Error("EPERM: operation not permitted, rename (simulado por ?gravacao-bloqueada)")
    if (hidden(path) || path.split("/").includes("..")) throw new Error(`O app não grava em pastas ou arquivos ocultos: ${path}`)
  }
  return {
    kind: "memory",
    async vault() {
      return vault
    },
    async chooseVault() {
      return vault
    },
    async createVault() {
      return vault
    },
    async setWritable(writable) {
      vault = { ...vault, readOnly: !writable }
      return vault
    },
    async listVault(prefix = "") {
      return [...files.keys()].filter((p) => p.startsWith(prefix) && !hidden(p)).sort().map(entry)
    },
    // O pacote `.runas` leva os auxiliares do Tome junto com as notas (ADR 0041).
    async listTransferFiles() {
      return [...files.keys()].filter((p) => !hidden(p) || isTomeAuxPath(p)).sort().map(entry)
    },
    async readTexts(paths) {
      return Object.fromEntries(paths.filter((p) => files.has(p)).map((p) => [p, files.get(p)!.content]))
    },
    async writeText(path, content, expected) {
      ensureWritable(path)
      const current = files.has(path) ? entry(path) : null
      if (expected === null && current) throw new Error(`Já existe “${path}”.`)
      if (expected && (!current || current.mtime !== expected.mtime || current.size !== expected.size)) {
        throw new Error(`“${path}” mudou fora do app (por exemplo, no Obsidian). Recarregue antes de gravar.`)
      }
      if (current && files.get(path)!.content === content) return current
      files.set(path, { content, mtime: (clock = Math.max(clock + 1, Date.now())) })
      return entry(path)
    },
    async createFolder(path) {
      ensureWritable(path)
    },
    async rename(from, to) {
      ensureWritable(to)
      const moved = [...files.keys()].filter((p) => p === from || p.startsWith(from + "/"))
      if (!moved.length) throw new Error(`Arquivo não encontrado no cofre: ${from}`)
      const caseOnly = from.toLowerCase() === to.toLowerCase()
      if (!caseOnly && [...files.keys()].some((p) => p === to || p.startsWith(to + "/"))) throw new Error(`Já existe “${to}”.`)
      for (const path of moved) {
        const file = files.get(path)!
        files.delete(path)
        files.set(to + path.slice(from.length), file)
      }
    },
    async trash(path) {
      ensureWritable(path)
      for (const p of [...files.keys()]) if (p === path || p.startsWith(path + "/")) {
        const name = p.slice(p.lastIndexOf("/") + 1); let destination = `.trash/${name}`, n = 1
        while (files.has(destination)) destination = `.trash/${n++}-${name}`
        files.set(destination, files.get(p)!)
      }
      for (const p of [...files.keys()]) if (p === path || p.startsWith(path + "/")) files.delete(p)
    },
    async listTrash() { return [...files.keys()].filter(p => p.startsWith(".trash/")).map(entry) },
    async restoreTrash(path, target) {
      ensureWritable(target)
      if (!path.startsWith(".trash/") || !files.has(path)) throw new Error("Arquivo não encontrado na lixeira.")
      if (files.has(target)) throw new Error(`Já existe “${target}”.`)
      files.set(target, { ...files.get(path)!, mtime: ++clock }); files.delete(path)
      return entry(target)
    },
    watch(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async backup() {
      const info = { id: new Date().toISOString(), createdAt: Date.now(), files: files.size, size: [...files.values()].reduce((n, f) => n + f.content.length, 0) }
      backups.unshift(info)
      return info
    },
    async listBackups() {
      return backups
    },
    async revealBackups() {
      onNotify?.("Backups", "No exemplo em memória os backups não vão para o disco.")
    },
    fileUrl(path) {
      const bytes = files.get(path)?.bytes
      if (!bytes) return files.get(path)?.assetUrl ?? DEMO_ASSETS[path] ?? null
      let url = blobUrls.get(bytes)
      if (!url) blobUrls.set(bytes, (url = URL.createObjectURL(new Blob([bytes as BlobPart]))))
      return url
    },
    async openFile(path) {
      onNotify?.("Anexos", `No exemplo do navegador, “${path}” não abre fora do app.`)
    },
    async installSnippet() {
      return ".obsidian/snippets/runas-codex.css"
    },
    async notify(title, body) {
      onNotify?.(title, body)
    },
    async scheduleReminders(reminders) {
      if (isAndroidApp()) await scheduleOnAndroid(reminders)
      else scheduleInBrowser(reminders, (title, body) => onNotify?.(title, body))
    },
    onReminderOpen: onAndroidReminderOpen,
    async saveFile(name, content, mime) {
      // Navegador (e Android, por enquanto): baixa o arquivo.
      const url = URL.createObjectURL(new Blob([content], { type: mime }))
      const link = document.createElement("a")
      link.href = url
      link.download = name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      return name
    },
    async hostRoom(): Promise<RoomHostInfo> {
      return { lanUrl: "http://192.168.0.12:30000/?k=8f2c9a71", code: "K7QM-2XPA" }
    },
    async stopRoom() {},
    printDocument: () => window.print(),
    async readBinary(path) {
      const file = files.get(path)
      if (!file) throw new Error(`Arquivo não encontrado no cofre: ${path}`)
      if (file.bytes) return file.bytes.slice()
      const asset = file.assetUrl ?? DEMO_ASSETS[path]
      if (asset) return new Uint8Array(await (await fetch(asset)).arrayBuffer())
      return new TextEncoder().encode(file.content)
    },
    async writeBinary(path, bytes, expected) {
      ensureWritable(path)
      const current = files.has(path) ? entry(path) : null
      if (expected === null && current) throw new Error(`Já existe “${path}”.`)
      if (expected && (!current || current.mtime !== expected.mtime || current.size !== expected.size)) {
        throw new Error(`“${path}” mudou fora do app (por exemplo, no Obsidian). Recarregue antes de gravar.`)
      }
      const old = files.get(path)?.bytes
      if (current && old && old.byteLength === bytes.byteLength && old.every((byte, i) => byte === bytes[i])) return current
      if (old && blobUrls.has(old)) {
        URL.revokeObjectURL(blobUrls.get(old)!)
        blobUrls.delete(old)
      }
      files.set(path, { content: "", bytes: bytes.slice(), mtime: (clock = Math.max(clock + 1, Date.now())) })
      return entry(path)
    },
    async saveBytes(name, bytes, mime) {
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
      const link = document.createElement("a")
      link.href = url
      link.download = name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      return name
    },
    // Agenda de backups (T1): no exemplo em memória ela vale até recarregar a página.
    async backupSchedule() {
      return memoryBackupSchedule
    },
    async setBackupSchedule(schedule) {
      memoryBackupSchedule = normalizeBackupSchedule({ ...memoryBackupSchedule, ...schedule })
      return memoryBackupSchedule
    },
    // U50: no navegador o arquivo só existe no fim (download); os pedaços ficam na memória até lá.
    async openSave(name, mime) {
      let parts: Uint8Array[] | null = []
      return {
        write: async (bytes) => { if (!parts) throw new Error("A exportação foi encerrada."); parts.push(bytes.slice()) },
        close: async () => {
          if (!parts) throw new Error("A exportação foi encerrada.")
          const url = URL.createObjectURL(new Blob(parts as BlobPart[], { type: mime }))
          parts = null
          const link = document.createElement("a")
          link.href = url
          link.download = name
          link.click()
          setTimeout(() => URL.revokeObjectURL(url), 1000)
          return name
        },
        abort: async () => { parts = null },
      }
    },
    async checkWrite() {
      return writeBlocked() ? { ok: false, step: "trocar", message: "EPERM: operation not permitted, rename (simulado por ?gravacao-bloqueada)" } : { ok: true }
    },
    // Aviso de atualização só com `?atualizacao-exemplo` (U90), para conferir a tela sem rede.
    ...demoUpdates(),
    // 1.10 (U125): sincronização em memória, com um “Desktop de exemplo” na mesma aba (carregada só quando usada).
    async syncShell() {
      const { createBrowserSyncShell } = await import("./demo-sync")
      const changed = (change: VaultChange) => { for (const listener of listeners) listener([change]) }
      const stamp = () => (clock = Math.max(clock + 1, Date.now()))
      const trashName = (name: string) => {
        let destination = `.trash/${name}`, n = 1
        while (files.has(destination)) destination = `.trash/${n++}-${name}`
        return destination
      }
      return createBrowserSyncShell({
        // Os anexos que vêm empacotados com o exemplo (só o endereço, sem bytes) não viajam.
        list: () => [...files.keys()].filter(path => !files.get(path)!.assetUrl || files.get(path)!.bytes).map(entry),
        read: async path => {
          const file = files.get(path)
          return !file || (file.assetUrl && !file.bytes) ? null : file.bytes ? file.bytes.slice() : new TextEncoder().encode(file.content)
        },
        stat: path => (files.has(path) ? { size: entry(path).size, mtime: entry(path).mtime } : null),
        put: (path, bytes) => {
          const text = new TextDecoder().decode(bytes), asText = /\.(md|canvas|json|css|txt|base)$/i.test(path) && new TextEncoder().encode(text).length === bytes.length
          files.set(path, asText ? { content: text, mtime: stamp() } : { content: "", bytes: bytes.slice(), mtime: stamp() })
          const result = entry(path)
          if (!hidden(path)) changed({ type: "changed", entry: result })
          return { size: result.size, mtime: result.mtime }
        },
        toTrash: path => {
          files.set(trashName(path.slice(path.lastIndexOf("/") + 1)), files.get(path)!)
          files.delete(path)
          if (!hidden(path)) changed({ type: "deleted", path })
        },
        keepInTrash: (name, bytes) => { files.set(trashName(name), { content: "", bytes: bytes.slice(), mtime: stamp() }) },
        readOnly: () => vault.readOnly,
      })
    },
    // Runas-Tome (ADR 0041): o auxiliar fica no mesmo mapa, como a sincronização do exemplo o grava.
    async readTomeAux(path) {
      if (!isTomeAuxPath(path)) throw new Error(`Caminho inválido para o auxiliar do Tome: ${path}`)
      const file = files.get(path)
      return file ? { text: file.content, entry: entry(path) } : null
    },
    async writeTomeAux(path, content, expected) {
      if (vault.readOnly) throw new Error("Cofre em somente leitura. Libere a gravação em Configurações › Cofre.")
      if (writeBlocked()) throw new Error("EPERM: operation not permitted, rename (simulado por ?gravacao-bloqueada)")
      if (!isTomeAuxPath(path)) throw new Error(`Caminho inválido para o auxiliar do Tome: ${path}`)
      const current = files.has(path) ? entry(path) : null
      if (expected === null && current) throw new Error(`Já existe “${path}”.`)
      if (expected && (!current || current.mtime !== expected.mtime || current.size !== expected.size)) {
        throw new Error(`“${path}” mudou fora do app. Abra o capítulo de novo antes de gravar.`)
      }
      if (current && files.get(path)!.content === content) return current
      files.set(path, { content, mtime: (clock = Math.max(clock + 1, Date.now())) })
      return entry(path)
    },
  }
}

function writeBlocked(): boolean {
  return typeof location !== "undefined" && new URLSearchParams(location.search).has("gravacao-bloqueada")
}

function largeVaultFiles(): [string, { content: string; mtime: number }][] {
  const count = typeof location === "undefined" ? 0 : Number(new URLSearchParams(location.search).get("cofre-grande") ?? 0)
  if (!Number.isSafeInteger(count) || count <= 0) return []
  const generated = generateLargeVault(Math.min(count, 50_000))
  return generated.entries.map((entry) => [entry.path, { content: generated.texts[entry.path]!, mtime: entry.mtime }])
}

let memoryBackupSchedule: BackupSchedule = DEFAULT_BACKUP_SCHEDULE
