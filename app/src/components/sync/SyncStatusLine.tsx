import { AlertCircle, CheckCircle2, Dices, PauseCircle, RefreshCw, WifiOff } from "lucide-react"
import { syncSummary, type SyncTone } from "../../core/sync/summary"
import { href, useRoute } from "../../lib/router"
import { SyncPauseNotice } from "./SyncPause"
import { useSync } from "./SyncProvider"
import "./sync.css"

const ICONS: Record<SyncTone, typeof CheckCircle2> = { ok: CheckCircle2, run: RefreshCw, off: WifiOff, warn: PauseCircle, err: AlertCircle }

/**
 * U128: a linha de estado no fim da barra lateral (computador) e no topo do “Mais” (celular). Sem aparelho pareado não
 * aparece nada. Leva a Configurações › Sincronização.
 */
export function SyncStatusLine({ onNavigate }: { onNavigate?: () => void }) {
  const { status, openWorld } = useSync()
  const summary = syncSummary(status, Date.now(), openWorld)
  if (!summary) return null
  const Icon = summary.icon === "mesa" ? Dices : ICONS[summary.tone]
  return (
    <a className={`sync-line ${summary.tone}`} href={href("/config/sincronizacao")} onClick={onNavigate} title={`${summary.title}: ${summary.detail}`} aria-label={`Sincronização: ${summary.title}. ${summary.detail}`}>
      <Icon size={18} aria-hidden="true" />
      <span className="sync-line-title">{summary.title}</span>
      <span className="sync-line-detail">{summary.detail}</span>
    </a>
  )
}

/** Ponto no botão “Mais” quando a sincronização precisa da pessoa (pausa, erro, primeira rodada). */
export function SyncBadge() {
  const { status, openWorld } = useSync()
  const summary = syncSummary(status, Date.now(), openWorld)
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
