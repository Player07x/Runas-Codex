import { AlertCircle, CheckCircle2, PauseCircle, RefreshCw, WifiOff } from "lucide-react"
import { syncSummary, type SyncTone } from "../../core/sync/summary"
import { href } from "../../lib/router"
import { useSync } from "./SyncProvider"
import "./sync.css"

const ICONS: Record<SyncTone, typeof CheckCircle2> = { ok: CheckCircle2, run: RefreshCw, off: WifiOff, warn: PauseCircle, err: AlertCircle }

/**
 * U128: a linha de estado no fim da barra lateral (computador) e no topo do “Mais” (celular). Sem aparelho pareado não
 * aparece nada. Leva a Configurações › Sincronização.
 */
export function SyncStatusLine({ onNavigate }: { onNavigate?: () => void }) {
  const { status } = useSync()
  const summary = syncSummary(status, Date.now())
  if (!summary) return null
  const Icon = ICONS[summary.tone]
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
  const { status } = useSync()
  const summary = syncSummary(status, Date.now())
  if (!summary?.attention) return null
  return (
    <>
      <i className="sync-dot" aria-hidden="true" />
      <span className="sr-only">, a sincronização precisa de você</span>
    </>
  )
}
