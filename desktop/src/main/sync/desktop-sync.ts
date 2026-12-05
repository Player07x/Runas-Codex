import { join } from "node:path"
import { app, ipcMain, type BrowserWindow, type WebContents } from "electron"
import { isHostName, parseAddress } from "../../../../app/src/core/sync/addresses"
import { parsePairingLink } from "../../../../app/src/core/sync/pairing"
import { errorReply, isHex64, routeOf, type SyncReply, type SyncRequest } from "../../../../app/src/core/sync/protocol"
import { SYNC_MAX_FILE, type FileStat } from "../../../../app/src/core/sync/types"
import { IPC } from "../../shared/ipc"
import type { VaultService } from "../vault-service"
import { MAX_NOTE_TEXT } from "./files"
import { SyncHost, type HostRemoteFile } from "./host"
import type { StateScope } from "./state"
import type { IncomingSyncRequest, SyncTarget } from "./transport"

/**
 * A casca da sincronização no desktop ligada à janela (U126, ADR 0040). Só a janela principal fala com ela, e só a
 * janela principal roda o motor (`SyncService`); a rede, o farol e o disco ficam no `SyncHost`, aqui no processo
 * principal. O relógio das rodadas também: com a janela escondida na bandeja, o Chromium desacelera os timers dela, e
 * quem dispara a rodada (e o aviso aos pares) passa a ser o processo principal. Tudo o que vem da janela é conferido
 * antes de chegar ao disco ou à rede.
 */

export interface DesktopSyncOptions {
  window(): BrowserWindow | null
  vault: VaultService
  /** No `--smoke`, o servidor e o farol ficam no loopback e a janela continua escondida. */
  smoke?: boolean
}

/** Tempo para a janela responder a um pedido de um par (a primeira varredura de um cofre grande pode demorar). */
const REPLY_TIMEOUT = 5 * 60_000
const MAX_TIMER = 2_147_000_000

class InvalidArgument extends Error {
  constructor(name: string) { super(`Parâmetro inválido: ${name}.`) }
}

const record = (value: unknown): Record<string, unknown> | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null)
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0

function textOf(value: unknown, name: string, max = 4096): string {
  if (typeof value !== "string" || !value || value.length > max) throw new InvalidArgument(name)
  return value
}

function sessionOf(value: unknown): number {
  if (!count(value)) throw new InvalidArgument("sessão")
  return value
}

function scopeOf(value: unknown): StateScope {
  if (value !== "vault" && value !== "device") throw new InvalidArgument("escopo")
  return value
}

function statOf(value: unknown, name: string): FileStat {
  const item = record(value)
  if (!item || !count(item.size) || typeof item.mtime !== "number" || !Number.isFinite(item.mtime)) throw new InvalidArgument(name)
  return { size: item.size, mtime: item.mtime }
}

const expectedOf = (value: unknown): FileStat | null => (value === null ? null : statOf(value, "versão esperada"))

function targetOf(value: unknown): SyncTarget {
  const item = record(value)
  if (!item || !isHex64(item.device) || typeof item.address !== "string" || item.address.length > 64) throw new InvalidArgument("aparelho")
  return { device: item.device, address: item.address }
}

/** Só pedidos do protocolo saem daqui (o núcleo monta todos com `syncRequests`). */
function requestOf(value: unknown): SyncRequest {
  const item = record(value), query = record(item?.query)
  if (!item || (item.method !== "GET" && item.method !== "POST") || typeof item.path !== "string") throw new InvalidArgument("pedido")
  if (item.query !== undefined && (!query || Object.values(query).some(part => typeof part !== "string"))) throw new InvalidArgument("pedido")
  const request: SyncRequest = { method: item.method, path: item.path, ...(query ? { query: query as Record<string, string> } : {}), ...(item.body !== undefined ? { body: item.body } : {}) }
  if (!routeOf(request)) throw new InvalidArgument("pedido")
  return request
}

function remoteOf(value: unknown): HostRemoteFile {
  const item = record(value)
  if (!item || !isHex64(item.hash) || !count(item.size) || item.size > SYNC_MAX_FILE) throw new InvalidArgument("arquivo")
  const target = targetOf(value), request = requestOf(item.request), route = routeOf(request)
  if (route?.kind !== "file" || route.hash !== item.hash) throw new InvalidArgument("arquivo")
  return { ...target, request, path: textOf(item.path, "caminho"), hash: item.hash, size: item.size }
}

/** A resposta da janela a um pedido de um par; fora do formato vira erro do servidor. */
export function replyOf(value: unknown): SyncReply {
  const item = record(value), file = record(item?.file)
  if (item && file && item.status === 200) {
    if (typeof file.path === "string" && isHex64(file.hash) && count(file.size) && typeof file.mtime === "number") return { status: 200, file: { path: file.path, hash: file.hash, size: file.size, mtime: file.mtime } }
  } else if (item && !file && count(item.status) && item.status >= 100 && item.status <= 599) {
    return { status: item.status, body: item.body }
  }
  return errorReply(500, "bad-request")
}

export class DesktopSync {
  private readonly timers = new Map<number, NodeJS.Timeout>()
  private readonly replies = new Map<number, (reply: SyncReply) => void>()
  private nextReply = 1
  private readonly attached = new WeakSet<WebContents>()
  private host: SyncHost | null = null

  constructor(private readonly options: DesktopSyncOptions) {}

  /** Criado na primeira chamada: a pasta do perfil (`userData`) já está certa a essa altura, inclusive no smoke. */
  private get sync(): SyncHost {
    const vault = this.options.vault
    return (this.host ??= new SyncHost({
      folder: join(app.getPath("userData"), "sincronizacao"),
      root: () => vault.rootPath,
      write: (root, path, task) => vault.syncWrite(root, path, task),
      // No `--smoke` nada sai da máquina: o servidor escuta só no loopback, e o farol vai só para lá também. Mandado para
      // a rede, o par ouvia o IP da rede local, passava a usá-lo e o aviso de mudança caía numa porta fechada.
      ...(this.options.smoke ? { host: "127.0.0.1", beacon: { targets: () => ["127.0.0.1"] } } : {}),
      onBeacon: (text, host) => this.send(IPC.syncBeacon, text, host),
    }))
  }

  private send(channel: string, ...args: unknown[]): void {
    const window = this.options.window()
    if (window && !window.isDestroyed()) window.webContents.send(channel, ...args)
  }

  /** A página recarregou ou caiu: nada do que ela pediu continua (servidor, farol, relógios, respostas). */
  private attach(contents: WebContents): void {
    if (this.attached.has(contents)) return
    this.attached.add(contents)
    contents.on("did-start-navigation", details => { if (details.isMainFrame && !details.isSameDocument) void this.reset() })
    contents.on("render-process-gone", () => void this.reset())
    contents.once("destroyed", () => void this.reset())
  }

  register(): void {
    const handle = (channel: string, listener: (...args: unknown[]) => unknown) => {
      ipcMain.handle(channel, (event, ...args) => {
        const window = this.options.window()
        // Janela já destruída (o app fechando com um pedido da tela no meio): recusa sem tocar no `webContents` dela.
        if (!window || window.isDestroyed() || event.sender !== window.webContents) throw new Error("Origem não autorizada.")
        this.attach(event.sender)
        return listener(...args)
      })
    }
    handle(IPC.syncIdentity, () => this.sync.identity())
    handle(IPC.syncForVault, () => this.sync.forVault())
    handle(IPC.syncLoadState, (session, scope, name) => this.sync.loadState(sessionOf(session), scopeOf(scope), textOf(name, "nome", 32)))
    handle(IPC.syncSaveState, (session, scope, name, text) => {
      if (typeof text !== "string") throw new InvalidArgument("estado")
      return this.sync.saveState(sessionOf(session), scopeOf(scope), textOf(name, "nome", 32), text)
    })
    handle(IPC.syncList, session => this.sync.list(sessionOf(session)))
    handle(IPC.syncHash, (session, paths) => {
      if (!Array.isArray(paths) || paths.length > 500_000 || !paths.every(path => typeof path === "string")) throw new InvalidArgument("caminhos")
      return this.sync.hash(sessionOf(session), paths as string[])
    })
    handle(IPC.syncDownload, (session, file, target, expected) => this.sync.download(sessionOf(session), remoteOf(file), textOf(target, "destino"), expectedOf(expected)))
    handle(IPC.syncCopy, (session, from, to, hash, expectedFrom, expected) => {
      if (!isHex64(hash)) throw new InvalidArgument("hash")
      return this.sync.copy(sessionOf(session), textOf(from, "origem"), textOf(to, "destino"), hash, statOf(expectedFrom, "versão da origem"), expectedOf(expected))
    })
    handle(IPC.syncTrash, (session, path, expected) => this.sync.trash(sessionOf(session), textOf(path, "caminho"), statOf(expected, "versão esperada")))
    handle(IPC.syncKeep, (session, file) => this.sync.keep(sessionOf(session), remoteOf(file)))
    handle(IPC.syncListen, session => {
      const id = sessionOf(session)
      return this.sync.listen(id, request => this.incoming(id, request))
    })
    handle(IPC.syncClose, session => this.sync.close(sessionOf(session)))
    handle(IPC.syncAnnounce, message => {
      if (message !== null && typeof message !== "string") throw new InvalidArgument("farol")
      return this.sync.announce(message)
    })
    handle(IPC.syncHear, on => this.sync.hear(on === true))
    handle(IPC.syncReply, (id, reply) => { if (count(id)) this.replies.get(id)?.(replyOf(reply)) })
    handle(IPC.syncRequest, (target, request) => this.sync.request(targetOf(target), requestOf(request)))
    handle(IPC.syncAddresses, () => this.sync.addresses())
    handle(IPC.syncProbe, address => {
      if (typeof address !== "string" || address.length > 64 || !parseAddress(address)) throw new InvalidArgument("endereço")
      return this.sync.probe(address)
    })
    handle(IPC.syncResolve, name => {
      if (typeof name !== "string" || !isHostName(name)) throw new InvalidArgument("nome")
      return this.sync.resolve(name)
    })
    handle(IPC.syncListPaths, (session, paths) => {
      if (!Array.isArray(paths) || paths.length > 10_000 || !paths.every(path => typeof path === "string" && path.length > 0 && path.length <= 4096)) throw new InvalidArgument("caminhos")
      return this.sync.listPaths(sessionOf(session), paths as string[])
    })
    handle(IPC.syncReadTexts, (session, paths) => {
      if (!Array.isArray(paths) || paths.length > 1_000 || !paths.every(path => typeof path === "string" && path.length > 0 && path.length <= 4096)) throw new InvalidArgument("caminhos")
      return this.sync.readTexts(sessionOf(session), paths as string[])
    })
    handle(IPC.syncWriteText, (session, path, text, expected) => {
      if (typeof text !== "string" || text.length > MAX_NOTE_TEXT) throw new InvalidArgument("texto")
      return this.sync.writeText(sessionOf(session), textOf(path, "caminho"), text, statOf(expected, "versão esperada"))
    })
    handle(IPC.syncTimerSet, (id, ms) => {
      if (!count(id) || typeof ms !== "number" || !Number.isFinite(ms)) throw new InvalidArgument("relógio")
      this.clearTimer(id)
      this.timers.set(id, setTimeout(() => { this.timers.delete(id); this.send(IPC.syncTimer, id) }, Math.min(Math.max(0, ms), MAX_TIMER)))
    })
    handle(IPC.syncTimerClear, id => { if (count(id)) this.clearTimer(id) })
  }

  private clearTimer(id: number): void {
    const timer = this.timers.get(id)
    if (timer) clearTimeout(timer)
    this.timers.delete(id)
  }

  /** Um par pediu algo: a janela (o núcleo da sessão que ligou o servidor) responde. */
  private incoming(session: number, request: IncomingSyncRequest): Promise<SyncReply> {
    const window = this.options.window()
    if (!window || window.isDestroyed()) return Promise.resolve(errorReply(503, "bad-request"))
    const id = this.nextReply++
    return new Promise<SyncReply>(resolve => {
      const timer = setTimeout(() => { this.replies.delete(id); resolve(errorReply(503, "bad-request")) }, REPLY_TIMEOUT)
      this.replies.set(id, reply => { clearTimeout(timer); this.replies.delete(id); resolve(reply) })
      window.webContents.send(IPC.syncIncoming, { id, session, request })
    })
  }

  /**
   * `runas://parear?…` (o QR lido pela câmera, ou um link clicado): traz a janela para a frente e entrega o link à tela
   * de sincronização, que pareia como convidado depois de conferir os endereços com as opções deste aparelho.
   */
  deliverLink(link: string): void {
    const window = this.options.window()
    if (!window || window.isDestroyed() || link.length > 4096 || !parsePairingLink(link, { vpn: true })) return
    if (!this.options.smoke) {
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    }
    void window.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent("runas-codex:parear", { detail: ${JSON.stringify(link)} }))`).catch(() => undefined)
  }

  private async reset(): Promise<void> {
    for (const id of [...this.timers.keys()]) this.clearTimer(id)
    for (const reply of [...this.replies.values()]) reply(errorReply(503, "bad-request"))
    await this.host?.reset()
  }

  /** O app vai sair. */
  async stop(): Promise<void> {
    await this.reset()
    await this.host?.stop()
  }
}
