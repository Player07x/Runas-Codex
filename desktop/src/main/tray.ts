import { app, Menu, nativeImage, Tray, type BrowserWindow } from "electron"
// A bandeja usa a versão pequena da logo (sem a rachadura), feita para 24 px.
import icon from "../../build/tray.png?asset"
import { bringToFront } from "./deep-links"
import { trayMenu, trayTooltip, type TrayStatus } from "./tray-menu"

/**
 * “Continuar na bandeja ao fechar a janela”: fechar só esconde a janela, e o app segue com os lembretes e a
 * sincronização. Com `--bandeja` (abrir com o sistema) a janela nem aparece; se a bandeja estiver desligada nesta
 * máquina, ela aparece assim que a tela disser, para o app nunca ficar aberto sem nada à vista.
 */
export class DesktopTray {
  private tray: Tray | null = null
  private window: BrowserWindow | null = null
  private quitting = false
  private status: TrayStatus | null = null
  private holdTimer: NodeJS.Timeout | null = null

  constructor(private readonly onSyncNow: () => void) {
    app.on("before-quit", () => { this.quitting = true })
  }

  attach(window: BrowserWindow): void {
    this.window = window
    window.on("close", (event) => {
      if (this.tray && !this.quitting) {
        event.preventDefault()
        window.hide()
      }
    })
    window.on("show", () => this.release())
  }

  /**
   * Abriu com o sistema (`--bandeja`): a janela fica escondida até a tela ligar a bandeja. Se ela não ligar em `ms` (a
   * pessoa desligou a bandeja, ou a tela não carregou), a janela aparece.
   */
  startHidden(ms = 30_000): void {
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null
      if (!this.tray) this.show()
    }, ms)
  }

  set(enabled: boolean): boolean {
    if (!enabled) {
      this.tray?.destroy()
      this.tray = null
      if (this.holdTimer) this.show()
      return false
    }
    if (!this.window || this.window.isDestroyed()) throw new Error("Janela principal indisponível.")
    if (!this.tray) {
      this.tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 24, height: 24 }))
      this.tray.on("click", () => this.show())
      this.refresh()
    }
    return true
  }

  /** O estado da sincronização mudou (ou o “há 5 min” andou). */
  setStatus(status: TrayStatus | null): void {
    if (JSON.stringify(status) === JSON.stringify(this.status)) return
    this.status = status
    this.refresh()
  }

  show(): void {
    const window = this.window
    if (window && !window.isDestroyed()) bringToFront(window)
  }

  private release(): void {
    if (this.holdTimer) clearTimeout(this.holdTimer)
    this.holdTimer = null
  }

  private refresh(): void {
    if (!this.tray) return
    this.tray.setToolTip(trayTooltip(this.status))
    // No Linux o menu precisa ser entregue de novo a cada mudança.
    this.tray.setContextMenu(Menu.buildFromTemplate(trayMenu(this.status, { open: () => this.show(), syncNow: this.onSyncNow, quit: () => app.quit() })))
  }
}
