import { AlertCircle, CheckCircle2, Dices, PauseCircle, RefreshCw, WifiOff, X } from "lucide-react"
import { useEffect, useMemo, useSyncExternalStore } from "react"
import { syncErrorKey, syncSummary, type SyncTone } from "../../core/sync/summary"
import { href, useRoute } from "../../lib/router"
import { SyncPauseNotice } from "./SyncPause"
import { useSync } from "./SyncProvider"
import "./sync.css"

const ICONS: Record<SyncTone, typeof CheckCircle2> = { ok: CheckCircle2, run: RefreshCw, off: WifiOff, warn: PauseCircle, err: AlertCircle }

/**
 * Erros de sincronização dispensados (21/12): ficam neste aparelho e valem para a barra lateral, o “Mais” e o ponto do
 * botão. Uma chave some quando o erro dela some, então o mesmo erro volta a avisar depois de uma rodada que deu certo.
 */
const DISMISSED_KEY = "runas-codex:sync-dispensados"
const listeners = new Set<() => void>()
let dismissedCache: { raw: string | null; set: ReadonlySet<string> } = { raw: null, set: new Set() }
function readDismissed(): ReadonlySet<string> {
  let raw: string | null = null
  try { raw = localStorage.getItem(DISMISSED_KEY) } catch { /* sem armazenamento: nada dispensado */ }
  if (raw !== dismissedCache.raw) {
    let list: unknown = []
    try { list = JSON.parse(raw ?? "[]") } catch { /* valor estragado: começa vazio */ }
    dismissedCache = { raw, set: new Set(Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : []) }
  }
  return dismissedCache.set
}
function writeDismissed(keys: Iterable<string>) {
  try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...keys])) } catch { /* fica só até recarregar */ }
  listeners.forEach(listener => listener())
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

function useSyncSummary() {
  const { status, openWorld } = useSync()
  const dismissed = useSyncExternalStore(subscribe, readDismissed, readDismissed)
  // Esquece o que não é mais erro: sem isso, um par que volta a falhar do mesmo jeito semanas depois ficaria calado.
  const current = useMemo(() => new Set(status?.peers.filter(peer => peer.error).map(syncErrorKey) ?? []), [status])
  useEffect(() => {
    if (!status) return
    const kept = [...dismissed].filter(key => current.has(key))
    if (kept.length !== dismissed.size) writeDismissed(kept)
  }, [status, current, dismissed])
  return syncSummary(status, Date.now(), openWorld, dismissed)
}

/**
 * U128: a linha de estado no fim da barra lateral (computador) e no topo do “Mais” (celular). Sem aparelho pareado não
 * aparece nada. Leva a Configurações › Sincronização.
 */
export function SyncStatusLine({ onNavigate }: { onNavigate?: () => void }) {
  const summary = useSyncSummary()
  if (!summary) return null
  const Icon = summary.icon === "mesa" ? Dices : ICONS[summary.tone]
  const dismissKey = summary.dismissKey
  return (
    <div className={`sync-line-wrap ${dismissKey ? "can-dismiss" : ""}`}>
      <a className={`sync-line ${summary.tone}`} href={href("/config/sincronizacao")} onClick={onNavigate} title={`${summary.title}: ${summary.detail}`} aria-label={`Sincronização: ${summary.title}. ${summary.detail}`}>
        <Icon size={18} aria-hidden="true" />
        <span className="sync-line-title">{summary.title}</span>
        <span className="sync-line-detail">{summary.detail}</span>
      </a>
      {dismissKey && (
        <button type="button" className="sync-line-dismiss" aria-label="Dispensar o aviso de sincronização" title="Dispensar o aviso. Ele volta se o erro mudar ou acontecer de novo depois de dar certo." onClick={() => writeDismissed([...readDismissed(), dismissKey])}>
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

/** Ponto no botão “Mais” quando a sincronização precisa da pessoa (pausa, erro, primeira rodada). */
export function SyncBadge() {
  const summary = useSyncSummary()
  if (!summary?.attention) return null
  return (
    <>
      <i className="sync-dot" aria-hidden="true" />
      <span className="sr-only">, a sincronização precisa de você</span>
    </>
  )
}

/**
 * U129: exclusão em massa vinda de um par, no topo do app (maquete “Estado”), com a lista e as duas saídas. Em
 * Configurações › Sincronização o mesmo aviso aparece lá dentro, com a lista aberta.
 */
export function SyncPauseBanner() {
  const { status } = useSync()
  const route = useRoute()
  const paused = status?.peers.filter((peer) => peer.paused?.length) ?? []
  if (!paused.length || (route[0] === "config" && route[1] === "sincronizacao")) return null
  return (
    <div className="sync-pause-banner">
      {paused.map((peer) => <SyncPauseNotice key={peer.device} peer={peer} />)}
    </div>
  )
}
