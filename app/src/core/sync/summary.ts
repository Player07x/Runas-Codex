import type { SyncStatus } from "./service"

/**
 * A linha de estado da sincronização (U128): fim da barra lateral no computador, topo do “Mais” no celular. Sem
 * aparelho pareado não há linha. Sempre texto além da cor; a ordem é a de quem mais precisa da pessoa.
 */
export type SyncTone = "ok" | "run" | "off" | "warn" | "err"
export interface SyncSummary { tone: SyncTone; title: string; detail: string; attention: boolean }

const MINUTE = 60_000

/** “hoje às 14:32”, “ontem às 22:10”, “03/12 às 09:00”. */
export function syncAt(at: number, now: number): string {
  const date = new Date(at), today = new Date(now)
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((day(today) - day(date)) / 86_400_000)
  if (days === 0) return `hoje às ${time}`
  if (days === 1) return `ontem às ${time}`
  return `${date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${time}`
}

/** “agora”, “há 5 min” e, depois de uma hora, como `syncAt`. */
export function syncWhen(at: number, now: number): string {
  const ago = now - at
  if (ago < MINUTE) return "agora"
  if (ago < 60 * MINUTE) return `há ${Math.floor(ago / MINUTE)} min`
  return syncAt(at, now)
}

const names = (items: { name: string }[]) => {
  const list = items.map(item => item.name)
  return list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} e ${list[list.length - 1]}`
}

export function syncSummary(status: SyncStatus | null, now: number): SyncSummary | null {
  if (!status || !status.peers.length) return null
  const peers = status.peers
  const paused = peers.find(peer => peer.paused)
  if (paused) return { tone: "warn", title: "Pausado", detail: `${paused.name} mandaria ${paused.paused!.length === 1 ? "1 arquivo" : `${paused.paused!.length} arquivos`} para a lixeira`, attention: true }
  const failing = peers.find(peer => peer.error && !peer.syncing)
  if (failing) return { tone: "err", title: `Não sincronizou com ${failing.name}`, detail: failing.error!, attention: true }
  const syncing = peers.filter(peer => peer.syncing)
  if (syncing.length) return { tone: "run", title: "Sincronizando", detail: `com ${names(syncing)}`, attention: false }
  const waiting = peers.find(peer => peer.lastSync === null)
  if (waiting) return { tone: "warn", title: "Falta a primeira rodada", detail: `com ${waiting.name}: veja a prévia`, attention: true }
  const last = Math.max(...peers.map(peer => peer.lastSync ?? 0))
  const away = peers.filter(peer => !peer.online)
  if (away.length === peers.length) return { tone: "off", title: "Nenhum aparelho por perto", detail: `Em dia até ${syncAt(last, now)}`, attention: false }
  return { tone: "ok", title: "Sincronizado", detail: away.length ? `${syncWhen(last, now)} · ${names(away)} fora da rede` : `${syncWhen(last, now)} · ${peers.length === 1 ? peers[0]!.name : `${peers.length} aparelhos`}`, attention: false }
}
