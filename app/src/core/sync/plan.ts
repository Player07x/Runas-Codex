import { foldName } from "../text"
import { conflictCopyAllowed, conflictPath, syncPathStatus } from "./paths"
import { toWire } from "./sync-index"
import { SYNC_MAX_FILE, type FileStat, type SyncIndex, type SyncProblem, type SyncRecord, type WireRecord } from "./types"
import { bumpVersion, compareVersions, mergeVersions } from "./version"

/** O registro que o índice local passa a ter depois da ação (o número de sequência é dado na hora de aplicar). */
export type NextRecord = Omit<WireRecord, "seq">

/**
 * Uma ação neste aparelho. Cada aparelho só grava no próprio disco: baixa do par, copia um arquivo que já tem, manda
 * para a lixeira ou só atualiza o índice. `expected` é a versão do disco que o plano viu; se o arquivo mudou desde
 * então (a pessoa está editando), a casca recusa e o caminho fica para a próxima rodada.
 */
export type SyncAction =
  | { kind: "download"; target: string; source: WireRecord; expected: FileStat | null; next: NextRecord }
  /** `source`: o registro do par, quando a cópia só evita baixar de novo (se a origem mudar, baixa do par). */
  | { kind: "copy"; from: string; target: string; hash: string; expectedFrom: FileStat; expected: FileStat | null; next: NextRecord; source?: WireRecord }
  | { kind: "trash"; path: string; expected: FileStat; next: NextRecord | null }
  | { kind: "adopt"; next: NextRecord }
  /** Guarda na lixeira deste cofre a versão do par que perdeu um conflito nos dados das mesas. */
  | { kind: "keep"; source: WireRecord }

/** As ações de um registro recebido, em ordem; se uma falha, as seguintes não rodam. */
export interface SyncStep {
  path: string
  seq: number
  actions: SyncAction[]
  /** Exclusão vinda do par: o conteúdo que sai daqui (conta na proteção contra exclusão em massa). */
  removed?: string
}

export interface PullPlan {
  steps: SyncStep[]
  /** Registros que ficaram para depois (mesa aberta, nome que colide aqui); o par os manda de novo na próxima rodada. */
  deferred: { path: string; seq: number; reason: string }[]
  problems: SyncProblem[]
}

export interface PlanOptions {
  includeWorlds: boolean
  maxFileSize?: number
  /** Caminhos que não podem mudar agora (mesa aberta, sala ligada). */
  busy?: (path: string) => boolean
  /** O motor funde os auxiliares do Tome em conflito (o cofre lê e grava texto); sem isso, quem perde vai para a lixeira. */
  mergeTome?: boolean
}

const next = (record: WireRecord | SyncRecord, changes: Partial<NextRecord> = {}): NextRecord => {
  const { seq: _seq, ...rest } = toWire(record)
  void _seq
  return { ...rest, ...changes }
}

/**
 * Qual versão fica no lugar num conflito. A data mais nova; no empate, o aparelho de origem; depois o hash. Os dois
 * lados fazem a mesma conta com os mesmos dados, então chegam ao mesmo resultado sem combinar nada.
 */
export function conflictWinner<T extends Pick<WireRecord, "mtime" | "origin" | "hash">>(a: T, b: T): T {
  if (a.mtime !== b.mtime) return a.mtime > b.mtime ? a : b
  if (a.origin !== b.origin) return a.origin > b.origin ? a : b
  return (a.hash ?? "") >= (b.hash ?? "") ? a : b
}

/** Planeja o que fazer com os registros recebidos de um par. Não mexe no índice; o motor aplica e atualiza. */
export function planPull(index: SyncIndex, incoming: readonly WireRecord[], options: PlanOptions): PullPlan {
  const max = options.maxFileSize ?? SYNC_MAX_FILE
  const plan: PullPlan = { steps: [], deferred: [], problems: [] }
  const liveByFold = new Map<string, string>(), liveByHash = new Map<string, SyncRecord>()
  for (const record of index.records.values()) {
    if (record.hash === null) continue
    liveByFold.set(foldName(record.path), record.path)
    if (record.stat && !liveByHash.has(record.hash)) liveByHash.set(record.hash, record)
  }
  const step = (record: WireRecord, actions: SyncAction[], removed?: string) => plan.steps.push({ path: record.path, seq: record.seq, actions, ...(removed ? { removed } : {}) })
  const defer = (record: WireRecord, reason: string) => plan.deferred.push({ path: record.path, seq: record.seq, reason })
  /** Baixar, ou copiar de um arquivo local com o mesmo conteúdo (renomeação, anexo repetido). */
  const fetch = (target: string, source: WireRecord, expected: FileStat | null, result: NextRecord): SyncAction => {
    const local = source.hash ? liveByHash.get(source.hash) : undefined
    if (local?.stat && local.path !== target) return { kind: "copy", from: local.path, target, hash: source.hash!, expectedFrom: local.stat, expected, next: result, source }
    return { kind: "download", target, source, expected, next: result }
  }
  /**
   * A cópia de conflito já está aqui (rodada anterior interrompida, ou outro aparelho já a mandou e a pessoa até editou)
   * ou foi apagada aqui depois de vista: não grava de novo. O caminho da cópia sincroniza como qualquer outro.
   */
  const arriving = new Set(incoming.map(record => record.path))
  const copyExists = (path: string, loser: WireRecord | SyncRecord) => {
    if (arriving.has(path)) return true // a cópia já vem do par nesta mesma rodada
    const record = index.records.get(path)
    return !!record && (record.hash !== null || compareVersions(record.version, loser.version) !== "older")
  }

  for (const remote of incoming) {
    const status = syncPathStatus(remote.path, options.includeWorlds)
    if (status.kind === "skip") continue
    if (status.kind === "problem") { plan.problems.push({ path: remote.path, reason: status.reason }); continue }
    if (remote.hash !== null && remote.size > max) { plan.problems.push({ path: remote.path, reason: `Passa de ${Math.round(max / 1048576)} MB.` }); continue }
    if (options.busy?.(remote.path)) { defer(remote, "aberto neste aparelho"); continue }
    const local = index.records.get(remote.path)

    if (remote.hash !== null && (!local || local.hash === null)) {
      const other = liveByFold.get(foldName(remote.path))
      if (other && other !== remote.path) { defer(remote, `colide com “${other}” (maiúsculas ou acentos)`); plan.problems.push({ path: remote.path, reason: `Só difere de “${other}” por maiúsculas ou acentos.` }); continue }
    }

    if (!local) {
      if (remote.hash === null) step(remote, [{ kind: "adopt", next: next(remote) }])
      else step(remote, [fetch(remote.path, remote, null, next(remote))])
      continue
    }

    const order = compareVersions(remote.version, local.version)
    if (order === "equal" || order === "older") continue

    if (order === "newer") {
      if (remote.hash === null) {
        if (local.hash !== null && local.stat) step(remote, [{ kind: "trash", path: local.path, expected: local.stat, next: next(remote) }], local.hash)
        else step(remote, [{ kind: "adopt", next: next(remote) }])
      } else if (local.hash === remote.hash && local.stat) step(remote, [{ kind: "adopt", next: next(remote) }])
      else step(remote, [fetch(remote.path, remote, local.hash !== null ? local.stat : null, next(remote))])
      continue
    }

    // Conflito: os dois mudaram sem ver a mudança do outro. Estados iguais só juntam os vetores. Escolher entre estados
    // diferentes é uma decisão deste aparelho e soma 1 no contador dele (como no Syncthing): assim, vetores iguais
    // sempre querem dizer o mesmo conteúdo, mesmo quando outro aparelho resolveu o mesmo conflito de outro jeito.
    const merged = mergeVersions(local.version, remote.version), version = bumpVersion(merged, index.device)
    if (remote.hash === null && local.hash === null) { step(remote, [{ kind: "adopt", next: next(conflictWinner(local, remote), { version: merged }) }]); continue }
    if (local.hash === remote.hash && local.stat) { step(remote, [{ kind: "adopt", next: next(conflictWinner(local, remote), { hash: local.hash, version: merged }) }]); continue }
    if (remote.hash === null) { step(remote, [{ kind: "adopt", next: next(local, { version }) }]); continue } // editado ganha de apagado
    if (local.hash === null || !local.stat) { step(remote, [fetch(remote.path, remote, null, next(remote, { version }))]); continue }

    const keepCopy = conflictCopyAllowed(remote.path, options.mergeTome)
    if (conflictWinner(local, remote) === remote) {
      const actions: SyncAction[] = []
      if (keepCopy) {
        const target = conflictPath(local.path, local.mtime, local.origin)
        if (!copyExists(target, local)) actions.push({ kind: "copy", from: local.path, target, hash: local.hash, expectedFrom: local.stat, expected: null, next: next(local, { path: target }) })
        actions.push({ kind: "download", target: remote.path, source: remote, expected: local.stat, next: next(remote, { version }) })
      } else {
        actions.push({ kind: "trash", path: local.path, expected: local.stat, next: null })
        actions.push({ kind: "download", target: remote.path, source: remote, expected: null, next: next(remote, { version }) })
      }
      step(remote, actions)
    } else {
      const actions: SyncAction[] = []
      if (keepCopy) {
        const target = conflictPath(remote.path, remote.mtime, remote.origin)
        if (!copyExists(target, remote)) actions.push({ kind: "download", target, source: remote, expected: null, next: next(remote, { path: target }) })
      } else {
        // A versão juntada passa a conter a do par, que vai só baixar por cima: quem ganha guarda a que perdeu.
        actions.push({ kind: "keep", source: remote })
      }
      actions.push({ kind: "adopt", next: next(local, { version }) })
      step(remote, actions)
    }
  }
  return plan
}

/**
 * Proteção contra exclusão em massa: mais de 50 arquivos, ou pelo menos 10 que sejam mais de 10 % dos arquivos do
 * cofre, numa rodada só. A rodada para e pergunta.
 */
export function massDeletion(plan: PullPlan, liveFiles: number): string[] | null {
  // Renomear uma pasta chega como “apagar” e “criar” com o mesmo conteúdo: isso não é exclusão.
  const arriving = new Set(plan.steps.flatMap(step => step.actions.flatMap(action => (action.kind === "download" || action.kind === "copy") && action.next.hash ? [action.next.hash] : [])))
  const paths = plan.steps.filter(step => step.removed && !arriving.has(step.removed)).map(step => step.path)
  return paths.length > 50 || (paths.length >= 10 && paths.length > liveFiles * 0.1) ? paths : null
}

/**
 * “Manter os arquivos” (U129): a exclusão vinda do par não entra para estes caminhos. Cada arquivo fica e ganha uma
 * versão nova deste aparelho, que contém a lápide do par: na rodada seguinte dele, o par vê a versão mais nova e baixa
 * o arquivo de volta. Renomeações (o conteúdo chega em outro caminho) não estão na lista e seguem normalmente.
 */
export function keepDeletions(plan: PullPlan, index: SyncIndex, paths: ReadonlySet<string>): PullPlan {
  const steps = plan.steps.map((step): SyncStep => {
    const local = index.records.get(step.path), trash = step.actions[0]
    if (!step.removed || !paths.has(step.path) || !local || local.hash === null || trash?.kind !== "trash" || !trash.next) return step
    const version = bumpVersion(mergeVersions(local.version, trash.next.version), index.device)
    return { path: step.path, seq: step.seq, actions: [{ kind: "adopt", next: next(local, { version }) }] }
  })
  return { ...plan, steps }
}
