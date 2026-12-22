import type { PeerStatus, SyncStatus } from "./service"

/**
 * A linha de estado da sincronização (U128): fim da barra lateral no computador, topo do “Mais” no celular. Sem
 * aparelho pareado não há linha. Sempre texto além da cor; a ordem é a de quem mais precisa da pessoa.
 */
export type SyncTone = "ok" | "run" | "off" | "warn" | "err"
/** `icon: "mesa"`: a linha mostra o dado da mesa em vez do ícone do tom (maquete, “Mesa aberta”). */
export interface SyncSummary { tone: SyncTone; title: string; detail: string; attention: boolean; icon?: "mesa"; dismissKey?: string }

/** Mesa do VTT aberta neste aparelho, ou com a sala ligada (U129): `folder` é `.runas/mesas/<pasta>/`. */
export interface OpenWorld { title: string; folder: string }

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

/** Mudanças que chegaram para a mesa aberta e esperam ela fechar (o motor as deixou para depois). */
export function worldWaiting(status: SyncStatus | null, world: OpenWorld | null): boolean {
  return !!status && !!world && status.peers.some(peer => peer.last?.postponed.some(path => path.startsWith(world.folder)))
}

/** A chave de um erro dispensado: o par e a mensagem. Outro erro, ou o mesmo par voltando a errar depois de dar certo, avisa de novo. */
export const syncErrorKey = (peer: Pick<PeerStatus, "device" | "error">): string => `${peer.device}|${peer.error ?? ""}`

/**
 * `dismissed`: chaves de erros que a pessoa dispensou na barra lateral (21/12). O par com erro dispensado conta como
 * fora da rede, e a linha diz o estado calmo de verdade (“Nenhum aparelho por perto”, “Sincronizado”…). A pausa por
 * exclusão em massa não se dispensa: ela espera uma decisão.
 */
export function syncSummary(status: SyncStatus | null, now: number, world: OpenWorld | null = null, dismissed: ReadonlySet<string> = new Set()): SyncSummary | null {
  if (!status || !status.peers.length) return null
  const peers = status.peers.map(peer => peer.error && !peer.syncing && dismissed.has(syncErrorKey(peer)) ? { ...peer, error: null, online: false } : peer)
  const paused = peers.find(peer => peer.paused)
  if (paused) return { tone: "warn", title: "Pausado", detail: `${paused.name} mandaria ${paused.paused!.length === 1 ? "1 arquivo" : `${paused.paused!.length} arquivos`} para a lixeira`, attention: true }
  const failing = peers.find(peer => peer.error && !peer.syncing)
  if (failing) return { tone: "err", title: `Não sincronizou com ${failing.name}`, detail: failing.error!, attention: true, dismissKey: syncErrorKey(failing) }
  const syncing = peers.filter(peer => peer.syncing)
  if (syncing.length) return { tone: "run", title: "Sincronizando", detail: `com ${names(syncing)}`, attention: false }
  const waiting = peers.find(peer => peer.lastSync === null)
  if (waiting) return { tone: "warn", title: "Falta a primeira rodada", detail: `com ${waiting.name}: veja a prévia`, attention: true }
  if (world && worldWaiting(status, world)) return { tone: "run", title: "Mesa aberta", detail: `“${world.title}” recebe ao fechar`, attention: false, icon: "mesa" }
  const last = Math.max(...peers.map(peer => peer.lastSync ?? 0))
  const away = peers.filter(peer => !peer.online)
  if (away.length === peers.length) return { tone: "off", title: "Nenhum aparelho por perto", detail: `Em dia até ${syncAt(last, now)}`, attention: false }
  return { tone: "ok", title: "Sincronizado", detail: away.length ? `${syncWhen(last, now)} · ${names(away)} fora da rede` : `${syncWhen(last, now)} · ${peers.length === 1 ? peers[0]!.name : `${peers.length} aparelhos`}`, attention: false }
}

/**
 * A pasta onde está quase tudo o que iria para a lixeira (“quase todos de Wikis/Reinos”), se 80 % ou mais estão nela.
 * Ajuda a ver se foi uma pasta apagada de uma vez no outro aparelho.
 */
export function deletionFolder(paths: readonly string[]): { folder: string; all: boolean } | null {
  const counts = new Map<string, number>()
  for (const path of paths) {
    const parts = path.split("/").slice(0, -1)
    for (let depth = 1; depth <= parts.length; depth++) {
      const folder = parts.slice(0, depth).join("/")
      counts.set(folder, (counts.get(folder) ?? 0) + 1)
    }
  }
  // Duas pastas com 80 % cada só existem se uma está dentro da outra: a mais funda diz mais.
  let best: string | null = null
  for (const [folder, count] of counts) if (count >= paths.length * 0.8 && (!best || folder.length > best.length)) best = folder
  return best === null ? null : { folder: best, all: counts.get(best) === paths.length }
}

/** “Ela mandaria 63 arquivos para a lixeira, quase todos de Wikis/Reinos.” (aviso da pausa, maquete “Estado”). */
export function pauseText(paths: readonly string[]): string {
  const count = paths.length === 1 ? "1 arquivo" : `${paths.length} arquivos`
  const where = deletionFolder(paths)
  const folder = where && paths.length > 1 ? `, ${where.all ? "todos" : "quase todos"} de ${where.folder}` : ""
  return `A sincronização mandaria ${count} para a lixeira${folder}. Pode ter sido de propósito, ou uma pasta apagada por engano no outro aparelho. O resto continua sincronizando; só essas exclusões esperam você.`
}

/**
 * Depois de “Mandar para a lixeira” ou “Manter os arquivos” (1.11.1): o que dizer. O erro da rodada vem antes da pausa
 * — uma rodada que falhou no meio deixa a lista antiga guardada, e antes a tela dizia “apagou mais coisa” no lugar do
 * erro. `more` só quando a lista nova tem caminho que a pessoa não viu.
 */
export type PauseOutcome = { kind: "done" } | { kind: "error"; message: string } | { kind: "more"; added: number } | { kind: "still" }
export function pauseOutcome(seen: readonly string[], now: Pick<PeerStatus, "paused" | "error"> | null): PauseOutcome {
  if (now?.error) return { kind: "error", message: now.error }
  if (!now?.paused?.length) return { kind: "done" }
  const before = new Set(seen), added = now.paused.filter(path => !before.has(path)).length
  return added ? { kind: "more", added } : { kind: "still" }
}
