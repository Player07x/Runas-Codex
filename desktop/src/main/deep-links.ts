import { app, type BrowserWindow } from "electron"
import { DEEP_LINK_SCHEME, notePathFromArgv, notePathFromUrl } from "../../../app/src/core/deep-link"

export function quickCaptureRequested(argv: readonly string[]): boolean { return argv.some((arg) => arg === "--captura") }

/** `--bandeja` (abrir com o sistema): o app abre sem mostrar a janela, só no ícone da bandeja. */
export function trayStartRequested(argv: readonly string[]): boolean { return argv.some((arg) => arg === "--bandeja") }

/** Traz a janela para a frente, inclusive escondida na bandeja (`hide`), onde `focus` sozinho não a mostra. */
export function bringToFront(window: Pick<BrowserWindow, "isMinimized" | "restore" | "show" | "focus">): void {
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

/** 1.10 (U126): o primeiro `runas://parear?…` (o QR da sincronização) numa linha de comando ou numa lista de endereços. */
export function pairingLinkFrom(values: readonly string[]): string | null {
  for (const value of values) {
    if (!value.startsWith(`${DEEP_LINK_SCHEME}:`) || value.length > 4096) continue
    try {
      const url = new URL(value)
      // `runas://parear?…`: conforme o sistema, "parear" chega como host ou como caminho.
      if ((url.host || url.pathname.replace(/^\/+|\/+$/g, "")) === "parear") return value
    } catch {
      // não é um endereço
    }
  }
  return null
}

/**
 * `runas://abrir?nota=…`: o sistema abre o app com o endereço (Windows e Linux, na linha de comando; macOS, no evento
 * `open-url`). Com o app já aberto, a segunda cópia passa o endereço para a primeira e fecha — o que também evita duas
 * janelas gravando no mesmo cofre.
 */
export class DeepLinks {
  private pending: string | null = notePathFromArgv(process.argv)
  private pendingCapture = quickCaptureRequested(process.argv)
  private pendingPair: string | null = pairingLinkFrom(process.argv)
  private pair: ((link: string) => void) | null = null

  constructor(
    private readonly window: () => BrowserWindow | null,
    private readonly open: (path: string) => void,
    private readonly capture: () => void,
  ) {}

  /** Antes do "ready". `false`: já há um app aberto com este perfil, e esta cópia deve sair. */
  claim(): boolean {
    if (!app.requestSingleInstanceLock()) return false
    app.on("second-instance", (_event, argv) => {
      // Abrir o app de novo (menu de aplicativos, atalho) traz a janela de volta, mesmo escondida na bandeja: no GNOME sem a
      // extensão AppIndicator o ícone nem aparece, e esse é o caminho de volta. Outro `--bandeja` (login) não mostra nada.
      const window = this.window()
      if (window && !window.isDestroyed() && !trayStartRequested(argv)) bringToFront(window)
      const path = notePathFromArgv(argv)
      if (path) this.deliver(path)
      if (quickCaptureRequested(argv)) this.deliverCapture()
      const link = pairingLinkFrom(argv)
      if (link) this.deliverPair(link)
    })
    app.on("open-url", (event, url) => {
      event.preventDefault()
      const path = notePathFromUrl(url)
      if (path) this.deliver(path)
      const link = pairingLinkFrom([url])
      if (link) this.deliverPair(link)
    })
    return true
  }

  /** Só no app instalado: em desenvolvimento, o registro apontaria para o Electron de `node_modules`. */
  register(): void {
    if (app.isPackaged) app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME)
  }

  /** A janela carregou: entrega o endereço com que o app foi aberto (depois de a tela montar). */
  windowReady(): void {
    const path = this.pending
    this.pending = null
    if (path) setTimeout(() => this.deliver(path), 1500)
    if (this.pendingCapture) {
      this.pendingCapture = false
      setTimeout(() => this.deliverCapture(), path ? 1600 : 1500)
    }
    const link = this.pendingPair
    this.pendingPair = null
    if (link) setTimeout(() => this.deliverPair(link), 1500)
  }

  /** 1.10 (U126): quem recebe o link de pareamento (a casca da sincronização, que o entrega à tela). */
  onPair(listener: (link: string) => void): void {
    this.pair = listener
  }

  private deliverPair(link: string): void {
    if (!this.window() || !this.pair) {
      this.pendingPair = link
      return
    }
    this.pair(link)
  }

  private deliver(path: string): void {
    if (!this.window()) {
      this.pending = path
      return
    }
    this.open(path)
  }

  private deliverCapture(): void {
    const window = this.window()
    if (!window) {
      this.pendingCapture = true
      return
    }
    bringToFront(window)
    this.capture()
  }
}
