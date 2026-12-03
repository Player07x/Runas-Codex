import { conflictWinner, planPull, type PlanOptions } from "./plan"
import { syncPathStatus } from "./paths"
import type { SyncIndex, SyncProblem, WireRecord } from "./types"
import { compareVersions } from "./version"

/**
 * Prévia da primeira rodada com um par (U128): o que chega aqui, o que vai para lá, o que já é igual e o que mudou dos
 * dois lados. Conta a partir de tudo o que o par tem (como a primeira rodada pede) e não mexe em nada.
 */
export interface SyncPreview {
  receive: { files: number; bytes: number }
  send: { files: number; bytes: number }
  equal: number
  /** Mudou dos dois lados: fica a versão mais nova e a outra vira cópia ao lado. */
  conflicts: { path: string; newer: "here" | "there"; mtime: number }[]
  /** Apagados no par que iriam para a lixeira daqui (numa primeira rodada, quase sempre nenhum). */
  trash: number
  problems: SyncProblem[]
}

/** Só a última versão de cada caminho (um caminho que mudou entre uma página e outra chega duas vezes). */
export function latestRecords(incoming: readonly WireRecord[]): WireRecord[] {
  const latest = new Map<string, WireRecord>()
  for (const record of incoming) if ((latest.get(record.path)?.seq ?? -1) < record.seq) latest.set(record.path, record)
  return [...latest.values()].sort((a, b) => a.seq - b.seq)
}

export function previewPull(index: SyncIndex, incoming: readonly WireRecord[], options: PlanOptions): SyncPreview {
  const remote = latestRecords(incoming)
  const byPath = new Map(remote.map(record => [record.path, record]))
  const preview: SyncPreview = { receive: { files: 0, bytes: 0 }, send: { files: 0, bytes: 0 }, equal: 0, conflicts: [], trash: 0, problems: [] }

  const conflicted = new Set<string>()
  for (const theirs of remote) {
    const mine = index.records.get(theirs.path)
    if (!mine || mine.hash === null || theirs.hash === null) continue
    if (syncPathStatus(theirs.path, options.includeWorlds).kind !== "sync") continue
    if (mine.hash === theirs.hash) { preview.equal++; continue }
    if (compareVersions(theirs.version, mine.version) !== "concurrent") continue
    conflicted.add(theirs.path)
    const winner = conflictWinner(mine, theirs)
    preview.conflicts.push({ path: theirs.path, newer: winner === theirs ? "there" : "here", mtime: winner.mtime })
  }
  preview.conflicts.sort((a, b) => a.path.localeCompare(b.path, "pt-BR"))

  const plan = planPull(index, remote, options)
  preview.problems = plan.problems
  for (const step of plan.steps) {
    if (step.removed) { preview.trash++; continue }
    if (conflicted.has(step.path)) continue
    for (const action of step.actions) {
      if ((action.kind === "download" || action.kind === "copy") && action.target === step.path) {
        preview.receive.files++
        if (action.kind === "download") preview.receive.bytes += action.source.size
      }
    }
  }

  // O que o par vai puxar daqui: arquivos vivos que ele não tem, ou cuja versão daqui já contém a dele.
  for (const mine of index.records.values()) {
    if (mine.hash === null || conflicted.has(mine.path)) continue
    if (syncPathStatus(mine.path, options.includeWorlds).kind !== "sync") continue
    const theirs = byPath.get(mine.path)
    if (theirs) {
      if (theirs.hash === mine.hash) continue
      const order = compareVersions(mine.version, theirs.version)
      // Contra uma lápide do par, o editado ganha do apagado: o par baixa o daqui.
      if (order === "equal" || order === "older" || (order === "concurrent" && theirs.hash !== null)) continue
    }
    preview.send.files++
    preview.send.bytes += mine.size
  }
  return preview
}

/** Outro sincronizador já cuida deste cofre (S5): avisar ao parear, sem bloquear. */
export type OtherSynchronizer = "Syncthing" | "Obsidian Sync"

export function otherSynchronizer(paths: readonly string[]): OtherSynchronizer | null {
  for (const path of paths) {
    if (path === ".stignore" || path.startsWith(".stfolder/") || path.startsWith(".stversions/")) return "Syncthing"
    if (path === ".obsidian/sync.json") return "Obsidian Sync"
  }
  return null
}

export interface FirstSyncPreview extends SyncPreview { otherSync: OtherSynchronizer | null }
