import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { useVault } from "./VaultProvider"
import type { AutostartStatus, Platform } from "./platform"
import { reasonText, Switch, useToast } from "../components/ui"
import { useSync } from "../components/sync/SyncProvider"
import { trayOnPairing, trayStatus } from "../core/sync/background"
import { IS_NOTE_WINDOW } from "../lib/tabs"

/** “Continuar na bandeja ao fechar a janela”: uma chave só, mostrada em Agenda e em Sincronização. */
const KEY = "runas-codex:bandeja"
/** A bandeja já ligou sozinha ao parear (ou este aparelho já tinha par): não liga de novo. */
const PAIRING_KEY = "runas-codex:bandeja-ao-parear"

function read(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value) } catch { /* armazenamento bloqueado: vale só nesta sessão */ }
}

// As duas telas e o runtime leem o mesmo valor: mudar numa muda na outra, sem dois interruptores que se contradizem.
let trayOn = read(KEY) === "true"
const listeners = new Set<() => void>()
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function useTrayOn(): boolean {
  return useSyncExternalStore(subscribe, () => trayOn)
}
async function setTray(platform: Platform, next: boolean): Promise<boolean> {
  const value = await platform.setTrayEnabled!(next)
  trayOn = value
  write(KEY, String(value))
  for (const listener of [...listeners]) listener()
  return value
}

/** Só a janela principal cuida da bandeja: uma janela extra de nota não tem a sincronização. */
export function DesktopTrayRuntime() {
  return IS_NOTE_WINDOW ? null : <TrayRuntime />
}

/**
 * Liga a bandeja ao abrir, manda o estado da sincronização para o ícone dela (e o “há 5 min” a cada minuto), atende o
 * “Sincronizar agora” do menu e liga a bandeja uma vez ao parear o primeiro aparelho.
 */
function TrayRuntime() {
  const { platform, info } = useVault()
  const sync = useSync()
  const toast = useToast()
  const background = platform.desktopBackground
  const readOnly = Boolean(info?.readOnly)
  const { status, service, openWorld } = sync

  useEffect(() => { if (platform.setTrayEnabled) void platform.setTrayEnabled(trayOn).catch(() => undefined) }, [platform])

  const [minute, setMinute] = useState(0)
  useEffect(() => {
    if (!background) return
    const timer = window.setInterval(() => setMinute((value) => value + 1), 60_000)
    return () => window.clearInterval(timer)
  }, [background])
  useEffect(() => {
    if (background) void background.setTrayStatus(trayStatus(status, Date.now(), { readOnly, world: openWorld })).catch(() => undefined)
  }, [background, status, readOnly, openWorld, minute])

  // "Sincronizar agora" da bandeja é um pedido da pessoa, como o botão da tela: um par fora de alcance vira erro na linha
  // de estado (e no ícone). Por isso não há mais o que avisar aqui.
  useEffect(() => background?.onTraySyncNow(() => { void service?.syncNow({ manual: true }).catch(() => undefined) }), [background, service])

  const peers = status?.peers.length ?? null
  const before = useRef<number | null>(null)
  useEffect(() => {
    if (peers === null || !platform.setTrayEnabled) return
    const action = trayOnPairing(before.current, peers, { trayOn, done: read(PAIRING_KEY) === "true" })
    before.current = peers
    if (!action) return
    write(PAIRING_KEY, "true")
    if (action === "enable") {
      void setTray(platform, true)
        .then((on) => { if (on) toast("Ao fechar a janela, o app continua na bandeja, sincronizando. Dá para mudar em Configurações › Sincronização.") })
        .catch(() => undefined)
    }
  }, [peers, platform, toast])
  return null
}

const TRAY_HINT = "Os lembretes tocam e a sincronização continua com a janela fechada. Para encerrar, use “Sair do Runas-Codex” no menu do ícone da bandeja."

/** As linhas da bandeja e de abrir com o sistema (cartões Agenda e lembretes e Em segundo plano); só no desktop. */
export function DesktopTraySettings() {
  const { platform } = useVault()
  const background = platform.desktopBackground
  const on = useTrayOn()
  // A resposta aparece na linha que a pessoa mexeu.
  const [message, setMessage] = useState<{ row: "tray" | "autostart"; text: string } | null>(null)
  const [autostart, setAutostart] = useState<AutostartStatus | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!background) return
    let live = true
    background.autostart()
      .then((value) => { if (live) setAutostart(value) })
      .catch((reason: unknown) => { if (live) setAutostart({ supported: false, enabled: false, reason: reasonText(reason) }) })
    return () => { live = false }
  }, [background])

  if (!platform.setTrayEnabled) return null

  const run = (row: "tray" | "autostart", action: () => Promise<string>) => {
    setBusy(true)
    action().then((text) => setMessage({ row, text }), (reason: unknown) => setMessage({ row, text: reasonText(reason) })).finally(() => setBusy(false))
  }
  const toggleTray = (next: boolean) => run("tray", async () => {
    const value = await setTray(platform, next)
    if (value) return "Ao fechar a janela, o app continua na bandeja: lembretes e sincronização seguem."
    // Sem a bandeja, abrir escondido no login não faz sentido: desliga junto, e a tela diz.
    if (background && autostart?.enabled) {
      setAutostart(await background.setAutostart(false))
      return "Ao fechar a janela, o app será encerrado. “Abrir com o sistema” também foi desligado."
    }
    return "Ao fechar a janela, o app será encerrado."
  })
  const toggleAutostart = (next: boolean) => run("autostart", async () => {
    const value = await background!.setAutostart(next)
    setAutostart(value)
    return value.enabled ? "Ao entrar no computador, o app abre na bandeja, sem janela." : "O app não abre mais sozinho ao entrar no computador."
  })

  // Desligar sempre pode; ligar, só com a bandeja ligada e onde o sistema deixa.
  const canAutostart = Boolean(background && autostart?.supported && !busy && (autostart.enabled || on))
  const autostartHint = !autostart ? "Conferindo…"
    : !autostart.supported ? autostart.reason ?? "Indisponível neste sistema."
    : autostart.reason ?? (on || autostart.enabled ? "Ao entrar no computador, o app abre escondido na bandeja, sincronizando e com os lembretes ativos." : "Ligue “Continuar na bandeja” antes.")

  return (
    <>
      <div className="setting-row">
        <div>
          <span className="small" style={{ fontWeight: 650 }}>Continuar na bandeja ao fechar a janela</span>
          <span className="tiny faint" aria-live="polite">{message?.row === "tray" ? message.text : TRAY_HINT}</span>
        </div>
        <Switch label="Continuar na bandeja ao fechar a janela" on={on} onChange={busy ? undefined : toggleTray} />
      </div>
      {background && (
        <div className="setting-row">
          <div>
            <span className="small" style={{ fontWeight: 650 }}>Abrir com o sistema, já na bandeja</span>
            <span className="tiny faint" aria-live="polite">{message?.row === "autostart" ? message.text : autostartHint}</span>
          </div>
          <Switch label="Abrir com o sistema, já na bandeja" on={Boolean(autostart?.enabled)} onChange={canAutostart ? toggleAutostart : undefined} />
        </div>
      )}
    </>
  )
}
