import { normalizeCameraRules } from "../../../../app/src/vtt/shared/player-camera"
import { join } from "node:path"
import { app, BrowserWindow, Notification, protocol, screen, type IpcMainInvokeEvent } from "electron"
import { ASSET_SCHEME, IPC, type DocumentChange, type DocumentInput, type LinkTestResult, type PlayerBarVisibility, type PlayerState, type PublicAction, type PublicExit, type TableReport } from "../../../../app/src/vtt/shared/ipc"
import { dropNotice, retryAfter } from "../../../../app/src/vtt/shared/room-drop"
import { HOST_CHANNELS, HOST_RELAY, NO_HOST, hostArgs } from "../../../../app/src/vtt/shared/host-services"
import { MASTER_CHANNELS, MASTER_IPC } from "../../../../app/src/vtt/shared/master"
import { ASSET_KINDS, type AssetKind, type DocumentType, type NewWorldInput } from "../../../../app/src/vtt/shared/world"
import { AudioService } from "./audio-service"
import { ensureCloudflared, publicPlayerUrl, startCloudflared } from "./cloudflared"
import { openVerifiedFunnel, openVerifiedQuickTunnel, testPublicLink, type StartedTunnel } from "./public-tunnel"
import { FUNNEL_MISSING_MESSAGE, findFunnel, funnelBinaryPath, startFunnel } from "./tailscale"
import { PlayerTransmission } from "./player-transmission"
import { RegionService } from "./region-service"
import { VisionService } from "./vision-service"
import { MasterRemote } from "./master-remote"
import { assetResponse, importAsset } from "./world-assets"
import { clearLog, deleteDocument, listDocuments, putDocument } from "./world-documents"
import { WorldStore } from "./world-store"

/** Registrado antes de `app.ready`: o esquema dos assets se comporta como https (o PixiJS exige para texturas). */
export function assetSchemePrivilege() {
  return { scheme: ASSET_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
}

type Listener = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
type Handle = (channel: string, listener: Listener) => void

const audioId = (value: unknown) => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_:.-]{1,80}$/.test(value)) throw new Error("Identificador de áudio inválido.")
  return value
}

/**
 * A mesa (VTT) no processo principal: mesas do cofre, documentos, assets e os serviços de visão, áudio e regiões
 * (código do RunasVTT). Mesas só abrem num cofre com a gravação liberada: elas vivem em `<cofre>/.runas/mesas/`.
 */
export class VttHost {
  readonly store: WorldStore
  private readonly vision: VisionService
  private readonly audio: AudioService
  private readonly regions: RegionService
  private readonly transmission: PlayerTransmission
  private readonly listeners: ((change: DocumentChange) => void)[] = []
  private tunnel: StartedTunnel | null = null
  /** Por onde sai o link público desta sala; a reconexão usa a mesma saída. */
  private exit: PublicExit = "cloudflare"
  private playerWindow: BrowserWindow | null = null
  /** U89: confere o endereço da rede enquanto a sala está aberta. */
  private addressTimer: ReturnType<typeof setInterval> | null = null
  /** A queda já avisada pela notificação do sistema (uma por mudança). */
  private notifiedDrop = 0
  /** U47: janelas do app que atendem os pedidos do cofre do mestre remoto, e os pedidos esperando resposta. */
  private readonly hostWindows = new Set<number>()
  private readonly hostPending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>()
  private hostSeq = 0
  /** Os mesmos tratadores do IPC, para o mestre remoto chamar (só os canais de `MASTER_CHANNELS`). */
  private readonly handlers = new Map<string, Listener>()
  readonly master: MasterRemote

  constructor(
    vaultRoot: () => string | null,
    private readonly vaultWritable: () => boolean,
  ) {
    this.store = new WorldStore(vaultRoot)
    const database = () => this.store.openWorld?.database ?? null
    this.vision = new VisionService(database)
    // A página dos jogadores é o `player.html` do mesmo build da interface.
    this.transmission = new PlayerTransmission(this.store, join(__dirname, "../renderer"), (state) => { this.send(IPC.playerStateChanged, state); this.notifyDrop(state) }, this.vision)
    // Movimentos dos jogadores passam pelo mesmo caminho das mudanças da mesa (visão, regiões, áudio).
    this.transmission.setCommit((change) => this.broadcast(change))
    this.audio = new AudioService(database, () => this.transmission.audibleSceneId, (state) => {
      this.send(IPC.audioStateChanged, state)
      this.transmission.setAudio(state)
    })
    this.regions = new RegionService(database, (changes) => {
      for (const change of changes) this.broadcast(change)
    })
    // A visão (e a névoa explorada) é atualizada antes de a projeção ser reenviada; regiões por último, porque
    // teleporte e texto geram mudanças novas.
    this.listeners.push((change) => this.vision.onDocumentChange(change))
    this.listeners.push((change) => this.audio.onDocumentChange(change))
    this.listeners.push((change) => this.regions.onDocumentChange(change))
    this.listeners.push((change) => this.transmission.onDocumentChange(change))
    // Mestre remoto (ADR 0016): a mesa do mestre servida pela sala, para o celular.
    this.master = new MasterRemote({
      staticRoot: join(__dirname, "../renderer"),
      world: () => this.store.openWorld,
      invoke: async (channel, args) => {
        const listener = this.handlers.get(channel)
        if (!listener || !MASTER_CHANNELS.includes(channel)) throw new Error("Isto só pelo computador da sala.")
        return listener({} as IpcMainInvokeEvent, ...args)
      },
      onState: (state) => this.send(MASTER_IPC.stateChanged, state),
    })
    this.transmission.setRoute((request, response, url) => this.master.handle(request, response, url))
  }

  private send(channel: string, payload: unknown): void {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload)
    this.master?.emit(channel, payload)
  }

  private broadcast(change: DocumentChange): void {
    this.send(IPC.documentsChanged, change)
    for (const listener of this.listeners) listener(change)
  }

  private openWorld() {
    const world = this.store.openWorld
    if (!world) throw new Error("Nenhuma mesa aberta.")
    return world
  }

  private requireWritable(): void {
    if (!this.vaultWritable()) throw new Error("A mesa grava dentro do cofre (.runas/mesas): libere a gravação em Configurações › Cofre.")
  }

  /** U89: notificação do sistema a cada queda nova (a faixa da mesa diz o mesmo e oferece o que fazer). */
  private notifyDrop(state: PlayerState): void {
    const notice = dropNotice(state)
    if (!notice || !state.drop || state.drop.at === this.notifiedDrop) return
    this.notifiedDrop = state.drop.at
    if (Notification.isSupported()) new Notification({ title: "Sala da mesa", body: notice.message }).show()
  }

  /** U47: repassa à interface do app o pedido do cofre (biblioteca, salvar sessão) e espera a resposta. */
  private hostRequest(channel: string, args: unknown[]): Promise<unknown> {
    const target = BrowserWindow.getAllWindows().find((window) => !window.isDestroyed() && this.hostWindows.has(window.webContents.id))
    if (!target) return Promise.reject(new Error(NO_HOST))
    const id = ++this.hostSeq
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.hostPending.delete(id); reject(new Error(NO_HOST)) }, 30_000)
      this.hostPending.set(id, { resolve, reject, timer })
      target.webContents.send(HOST_RELAY.request, { id, channel, args })
    })
  }

  private watchAddress(on: boolean): void {
    if (this.addressTimer) clearInterval(this.addressTimer)
    this.addressTimer = on ? setInterval(() => this.transmission.checkAddress(), 10_000) : null
  }

  /**
   * Abre o link público da sala pela saída escolhida e só o mostra depois de conferir que ele abre (15/12/2026). Se o
   * túnel cair sozinho depois, abre outro pela mesma saída (decisão 6 do U89).
   */
  private async openTunnel(exit: PublicExit = this.exit): Promise<string> {
    const t = this.transmission
    if (!t.isEnabled) throw new Error("Abra a sala primeiro.")
    this.exit = exit
    this.stopTunnel()
    const key = t.currentKey
    if (!key) throw new Error("A sala foi fechada.")
    const port = t.currentPort
    const onExit = (tunnel: () => StartedTunnel) => () => {
      if (this.tunnel !== tunnel()) return
      this.tunnel = null
      t.markTunnelLost(true)
      void retryAfter(() => this.openTunnel(), () => t.isEnabled && this.tunnel === null).then((url) => { if (!url) t.markTunnelFailed() })
    }
    const deps = {
      adopt: (tunnel: StartedTunnel | null) => { this.tunnel = tunnel },
      current: (tunnel: StartedTunnel) => this.tunnel === tunnel && t.isEnabled && t.currentKey === key,
      onPending: (host: string | null) => { if (t.currentKey === key) t.setPublicPending(host ? { host, since: Date.now() } : null) },
    }
    let opened: Awaited<ReturnType<typeof openVerifiedQuickTunnel>>
    if (exit === "tailscale") {
      const binary = await findFunnel(this.funnelPath())
      if (!binary) throw new Error(FUNNEL_MISSING_MESSAGE)
      const stateDir = join(app.getPath("userData"), "tailscale")
      const onAction = (action: PublicAction | null) => { if (t.currentKey === key) t.setPublicAction(action) }
      opened = await openVerifiedFunnel({ ...deps, start: () => {
        let self: StartedTunnel | null = null
        const funnel = startFunnel(binary, port, { stateDir, onAction, onExit: onExit(() => self!) })
        self = { url: funnel.url, stop: funnel.stop, details: funnel.details }
        return self
      } })
    } else {
      const binary = await ensureCloudflared(app.getPath("userData"))
      opened = await openVerifiedQuickTunnel({ ...deps, start: () => {
        let self: StartedTunnel | null = null
        const tunnel = startCloudflared(binary, port, { onExit: onExit(() => self!) })
        self = { url: tunnel.url, stop: () => tunnel.process.kill(), details: () => { const details = tunnel.details(); return details ? { ...details, provider: "cloudflare" } : null } }
        return self
      } })
    }
    const url = publicPlayerUrl(opened.url, key)
    t.setPublicUrl(url, opened.details)
    return url
  }

  /** O `runas-funnel` que vem com o app (Tailscale embutido, 16/12/2026). */
  private funnelPath(): string {
    return funnelBinaryPath(app.isPackaged, process.resourcesPath, app.getAppPath())
  }

  private stopTunnel(): void {
    this.tunnel?.stop()
    this.tunnel = null
    this.transmission.setPublicAction(null)
    this.transmission.setPublicUrl(null)
  }

  private closePlayerWindow(): void {
    if (this.playerWindow && !this.playerWindow.isDestroyed()) this.playerWindow.close()
    this.playerWindow = null
  }

  private async closeServices(): Promise<void> {
    this.watchAddress(false)
    this.master?.stop()
    this.stopTunnel()
    this.closePlayerWindow()
    this.vision.clear()
    this.audio.closeWorld()
    this.regions.clear()
    await this.transmission.closeWorld()
  }

  /** O cofre mudou (ou o app vai fechar): fecha a sala e a mesa aberta, gravando o que falta. */
  closeWorld(): void {
    void this.closeServices()
    this.store.close()
  }
  /** Exportar o cofre inclui as alterações da mesa sem encerrar a sala em andamento. */
  flushWorld(): void { this.store.openWorld?.database.flush() }

  /**
   * Janela de jogador: a sala desta máquina (tela para a TV) ou a de outra pessoa (Entrar Sala). Sem preload e sem
   * a ponte do app — é a mesma página que o navegador dos jogadores abre.
   */
  private openPlayerWindow(url: string, title: string): void {
    const target = new URL(url)
    if (target.protocol !== "http:" && target.protocol !== "https:") throw new Error("Use um link http:// ou https://.")
    if (this.playerWindow && !this.playerWindow.isDestroyed()) {
      this.playerWindow.setTitle(title)
      this.playerWindow.show()
      this.playerWindow.focus()
      void this.playerWindow.loadURL(target.href)
      return
    }
    const window = new BrowserWindow({
      width: 1280,
      height: 760,
      minWidth: 360,
      minHeight: 360,
      title,
      show: false,
      autoHideMenuBar: true,
      backgroundColor: "#0c0f15",
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    })
    window.once("ready-to-show", () => window.show())
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
    window.webContents.on("will-navigate", (event, destination) => {
      if (new URL(destination).origin !== target.origin) event.preventDefault()
    })
    window.on("closed", () => {
      if (this.playerWindow === window) this.playerWindow = null
    })
    this.playerWindow = window
    void window.loadURL(target.href)
  }

  /** Serve `vtt-asset://world/<tipo>/<arquivo>` a partir da mesa aberta; nada fora de `assets/` é acessível. */
  registerProtocol(): void {
    protocol.handle(ASSET_SCHEME, (request) => {
      const url = new URL(request.url)
      const world = this.store.openWorld
      if (!world || url.hostname !== "world") return new Response(null, { status: 404 })
      return assetResponse(world.summary.path, decodeURIComponent(url.pathname.slice(1)), request.headers.get("range"))
    })
  }

  register(handle: Handle): void {
    // Guarda cada tratador também para o mestre remoto.
    const ipc = handle
    handle = (channel, listener) => {
      this.handlers.set(channel, listener)
      ipc(channel, listener)
    }
    handle(IPC.listWorlds, () => this.store.list())
    handle(IPC.createWorld, (_event, input) => {
      this.requireWritable()
      return this.store.create(input as NewWorldInput)
    })
    handle(IPC.openWorld, async (_event, id) => {
      this.requireWritable()
      if(this.store.openWorld?.summary.id===String(id))return this.store.openWorld.summary
      await this.closeServices()
      return (await this.store.open(String(id))).summary
    })
    handle(IPC.closeWorld, () => this.closeWorld())
    handle(IPC.renameWorld, (_event, id, title) => {
      this.requireWritable()
      return this.store.rename(String(id), String(title))
    })
    handle(IPC.deleteWorld, async (_event, id) => {
      this.requireWritable()
      if (this.store.openWorld?.summary.id === String(id)) {
        if (this.transmission.state().enabled) throw new Error("Desligue a sala desta mesa antes de excluí-la.")
        await this.closeServices()
      }
      await this.store.remove(String(id))
    })
    handle(IPC.worldsCover, (_event, id, cover) => {
      this.requireWritable()
      if (typeof id !== "string" || (cover !== undefined && typeof cover !== "string")) throw new Error("Capa inválida.")
      return this.store.setWorldCover(id, cover)
    })

    handle(IPC.documentsList, (_event, type, parentId) => listDocuments(this.openWorld().database, type as DocumentType, parentId as string | null | undefined))
    handle(IPC.documentsPut, (_event, input) => {
      const { document, change } = putDocument(this.openWorld().database, input as DocumentInput)
      this.broadcast(change)
      return document
    })
    handle(IPC.documentsDelete, (_event, id) => {
      const change = deleteDocument(this.openWorld().database, String(id))
      if (change) this.broadcast(change)
    })
    handle(IPC.documentsClearLog, () => {
      const change = clearLog(this.openWorld().database)
      if (change) this.broadcast(change)
      return change ? change.ids.length : 0
    })
    handle(IPC.assetsImport, (_event, kind, fileName, bytes) => {
      if (!(ASSET_KINDS as readonly string[]).includes(kind as string)) throw new Error("Tipo de asset inválido.")
      if (!(bytes instanceof Uint8Array)) throw new Error("Arquivo inválido.")
      return importAsset(this.openWorld().summary.path, kind as AssetKind, String(fileName), bytes)
    })
    handle(IPC.tableReport, (_event, report) => {
      this.transmission.setMasterView(report as TableReport)
      this.audio.sceneChanged()
    })

    handle(IPC.audioState, () => this.audio.get())
    handle(IPC.audioPlayPlaylist, (_event, value) => this.audio.playPlaylist(audioId(value)))
    handle(IPC.audioStopPlaylist, (_event, value) => this.audio.stopPlaylist(audioId(value)))
    handle(IPC.audioPlayTrack, (_event, value) => this.audio.playTrack(audioId(value)))
    handle(IPC.audioStopTrack, (_event, value) => this.audio.stopTrack(audioId(value)))
    handle(IPC.audioStopAll, () => this.audio.stopAll())
    handle(IPC.audioEnded, (_event, value) => this.audio.ended(audioId(value)))
    handle(IPC.visionResetExploration, (_event, sceneId) => {
      if (typeof sceneId !== "string") throw new Error("Cena inválida.")
      this.vision.resetExploration(sceneId)
      this.transmission.refresh()
    })

    // Sala dos jogadores (código do RunasVTT, sem fichas nem sites da suíte).
    const t = this.transmission
    handle(IPC.collaborationState,()=>t.collaboration.snapshot())
    handle(IPC.collaborationCommand,(_event,value)=>{this.requireWritable();return t.collaborationCommand(value)})
    const slot = (value: unknown) => {
      if (typeof value !== "string") throw new Error("Assento inválido.")
      return value
    }
    handle(IPC.playerState, () => t.state())
    handle(IPC.playerDisplays, () => screen.getAllDisplays().map((display) => ({ id: String(display.id), label: `Tela ${display.id}`, bounds: display.bounds, workArea: display.workArea })))
    handle(IPC.playerStart, async (_event, port, seatCount) => {
      const state = await t.start(port === undefined ? 30000 : Number(port), seatCount === undefined ? 1 : Number(seatCount))
      this.master.start()
      this.watchAddress(true)
      return state
    })
    handle(IPC.playerStop, async () => {
      this.watchAddress(false)
      this.master.stop()
      this.stopTunnel()
      await t.stop()
      this.closePlayerWindow()
    })
    handle(IPC.playerRotateSeatCode, (_event, slotId) => t.rotateSeatCode(slot(slotId)))
    handle(IPC.playerClearSeat, (_event, slotId) => t.clearSeat(slot(slotId)))
    // U47: serviços do cofre para o mestre remoto, atendidos pela interface do app.
    handle(HOST_RELAY.ready, (event, on) => { if (on) this.hostWindows.add(event.sender.id); else this.hostWindows.delete(event.sender.id) })
    handle(HOST_RELAY.reply, (_event, message) => {
      const reply = message as { id?: unknown; result?: unknown; error?: unknown } | null
      const pending = typeof reply?.id === "number" ? this.hostPending.get(reply.id) : undefined
      if (!pending || !reply) return
      this.hostPending.delete(reply.id as number)
      clearTimeout(pending.timer)
      if (typeof reply.error === "string") pending.reject(new Error(reply.error))
      else pending.resolve(reply.result)
    })
    for (const channel of HOST_CHANNELS) handle(channel, (_event, ...args) => this.hostRequest(channel, hostArgs(channel, args)))
    handle(IPC.playerAddSeat, () => t.addSeat())
    handle(IPC.playerRemoveSeat, () => t.removeSeat())
    // U89: a mesma porta, chave e assentos; o túnel só é reaberto se tinha caído (o que estava no ar continua valendo).
    handle(IPC.playerReconnect, async () => {
      const tunnelDown = t.state().drop?.kind === "tunnel"
      const state = await t.reconnect()
      if (tunnelDown && !t.currentPublicUrl) { await this.openTunnel(); return t.state() }
      return state
    })
    handle(IPC.playerOpenWindow, () => {
      const url = t.isEnabled ? t.localWindowUrl() : null
      if (!url) throw new Error("Abra a sala primeiro.")
      this.openPlayerWindow(url, "Runas-Codex — Sala (tela dos jogadores)")
    })
    handle(IPC.playerJoin, (_event, url) => {
      if (typeof url !== "string" || !url.trim()) throw new Error("Cole o link da sala.")
      this.openPlayerWindow(url.trim(), "Runas-Codex — Sala")
    })
    handle(IPC.playerSetScene, (_event, sceneId) => {
      t.setScene(typeof sceneId === "string" ? sceneId : null)
      this.audio.sceneChanged()
    })
    handle(IPC.playerSetAudio, (_event, enabled) => t.setAudioEnabled(Boolean(enabled)))
    handle(IPC.playerSetMoves, (_event, enabled) => t.setMovesEnabled(Boolean(enabled)))
    handle(IPC.playerRuler, (_event, ruler) => t.setRuler(ruler))
    handle(IPC.playerPullCamera, () => t.pullCamera())
    handle(IPC.playerSetBars, (_event, bars) => {
      if (bars !== "friendly" && bars !== "all" && bars !== "none") throw new Error("Opção de barras inválida.")
      t.setBars(bars as PlayerBarVisibility)
    })
    handle(IPC.playerSetCamera, (_event, rules) => t.setCameraRules(normalizeCameraRules(rules)))
    handle(IPC.playerSetShareRuler, (_event, enabled) => t.setShareRuler(Boolean(enabled)))
    // Link público (túnel rápido da Cloudflare), só quando o mestre pede: é a única ida à internet do app.
    handle(IPC.playerPublicLink, (_event, exit) => this.openTunnel(exit === "tailscale" ? "tailscale" : "cloudflare"))
    handle(IPC.playerPublicExits, async (): Promise<PublicExit[]> => ((await findFunnel(this.funnelPath())) ? ["cloudflare", "tailscale"] : ["cloudflare"]))
    // Do computador do mestre até o servidor, passando pelo túnel: confirma DNS, borda e túnel; se falhar, diz por quê.
    handle(IPC.playerTestPublicLink, async (): Promise<LinkTestResult> => {
      const publicUrl = t.currentPublicUrl
      if (!publicUrl) throw new Error("Gere o link público primeiro.")
      return testPublicLink(publicUrl)
    })
    handle(IPC.playerDownloadCloudflared, async () => {
      await ensureCloudflared(app.getPath("userData"))
    })
    handle(MASTER_IPC.state, () => this.master.state())
    handle(MASTER_IPC.rotate, () => this.master.rotate())
    handle(MASTER_IPC.disconnect, () => this.master.disconnect())
  }
}
