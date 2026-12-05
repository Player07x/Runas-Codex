import { isMergeable, isTextFile, matchTrashed, resolveConflict, reviewConflict, type BatchAction, type ConflictFacts } from "../core/sync-conflict-batch"
import { syncConflictDetails, type SyncConflict } from "../core/sync-conflicts"
import type { Platform, VaultEntry } from "../platform/platform"

/**
 * Executa um lote de conflitos (1.11.0, plano C3) pelas funções do `useVault()`: grava notas com `save`, manda cópias e
 * arquivos trocados para a lixeira e move a cópia para o lugar com `rename`. Guarda os passos para “Desfazer o lote”.
 * A tela faz antes o `flushOpenNotes` e o backup.
 */

/** O pedaço do `useVault()` que o lote usa (nos testes, um cofre em memória). */
export interface BatchVault {
  platform: Pick<Platform, "readTexts" | "archiveSyncConflict" | "listTrash">
  index: { entry(path: string): VaultEntry | undefined; hasFile(path: string): boolean } | null
  save(path: string, content: string): Promise<void>
  trash(path: string): Promise<void>
  rename(from: string, to: string): Promise<unknown>
  restoreTrash(path: string, target: string): Promise<void>
}

/** Os passos de desfazer de um arquivo, na ordem em que foram feitos. */
export type UndoStep =
  | { kind: "copy"; copy: string; trash?: string }
  | { kind: "text"; path: string; previous: string; written: string }
  | { kind: "moved"; from: string; to: string }
  | { kind: "original"; original: string; trash?: string }

export interface BatchResult { label: string; done: number; skipped: number; failed: string[]; steps: UndoStep[]; undone?: { ok: number; failed: string[] } }

/** Cede a vez ao navegador entre um arquivo e outro, para a tela continuar respondendo. */
export const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** O que se sabe de um conflito para classificá-lo; os textos vêm de `texts`, lidos antes em lote. */
export function factsOf(vault: Pick<BatchVault, "index">, conflict: SyncConflict, texts: Record<string, string>): ConflictFacts {
  const original = vault.index?.entry(conflict.originalPath), copy = vault.index?.entry(conflict.path)
  const details = syncConflictDetails(conflict.path, conflict.provider)
  // A cópia do Runas-Codex leva no nome a hora da versão que perdeu; a do disco é a hora em que a cópia foi gravada.
  const named = conflict.provider === "runas-codex" ? details.at?.getTime() : undefined
  const device = conflict.deviceName ?? details.device
  return {
    originalExists: Boolean(original),
    ...(original ? { originalTime: original.mtime } : {}),
    copyTime: named ?? copy?.mtime ?? 0,
    ...(conflict.originalPath in texts ? { original: texts[conflict.originalPath] } : {}),
    ...(conflict.path in texts ? { copy: texts[conflict.path] } : {}),
    labels: { original: "Original", copy: device ? `Cópia do aparelho ${device}` : "Cópia" },
  }
}

/** Manda a cópia para a lixeira; no computador o processo principal diz para onde (e faz o backup do dia antes). */
async function archiveCopy(vault: BatchVault, copy: string, sent: string[]): Promise<UndoStep> {
  if (vault.platform.archiveSyncConflict) return { kind: "copy", copy, trash: await vault.platform.archiveSyncConflict(copy) }
  await vault.trash(copy)
  sent.push(copy)
  return { kind: "copy", copy }
}

/** Resolve um conflito, relendo os dois lados agora (podem ter mudado desde a análise). `null`: ficou para a pessoa. */
async function applyOne(vault: BatchVault, action: BatchAction, conflict: SyncConflict, sent: string[]): Promise<UndoStep[] | null> {
  const paths = isTextFile(conflict.path) ? [conflict.originalPath, conflict.path].filter((path) => vault.index?.hasFile(path)) : []
  const texts = paths.length ? await vault.platform.readTexts(paths) : {}
  const facts = factsOf(vault, conflict, texts)
  const resolution = resolveConflict(action, facts, reviewConflict(conflict.path, facts))
  if (!resolution) return null
  const { originalPath: original, path: copy } = conflict
  if ("text" in resolution) {
    const steps: UndoStep[] = []
    const previous = facts.original ?? ""
    if (resolution.text !== previous) { await vault.save(original, resolution.text); steps.push({ kind: "text", path: original, previous, written: resolution.text }) }
    steps.push(await archiveCopy(vault, copy, sent))
    return steps
  }
  if (resolution.keep === "original") return [await archiveCopy(vault, copy, sent)]
  if (!facts.originalExists) { await vault.rename(copy, original); return [{ kind: "moved", from: copy, to: original }] }
  if (isMergeable(copy) && facts.copy !== undefined && facts.original !== undefined) {
    // Nota: o texto da cópia vai para o original (o de antes fica no histórico de versões) e a cópia, para a lixeira.
    await vault.save(original, facts.copy)
    return [{ kind: "text", path: original, previous: facts.original, written: facts.copy }, await archiveCopy(vault, copy, sent)]
  }
  // Imagem, PDF, mesa: o original vai para a lixeira e a cópia toma o lugar dele.
  await vault.trash(original)
  sent.push(original)
  await vault.rename(copy, original)
  return [{ kind: "original", original }, { kind: "moved", from: copy, to: original }]
}

/** Aplica `action` em cada conflito, um por vez, cedendo a vez à tela entre eles. Erros de um arquivo não param o lote. */
export async function runBatch(vault: BatchVault, action: BatchAction, conflicts: readonly SyncConflict[], batch: BatchResult, options: { shouldStop?(): boolean; onProgress?(done: number): void } = {}): Promise<BatchResult> {
  // `vault.trash` não devolve o caminho na lixeira: compara a lixeira antes e depois para o “Desfazer”.
  const trashBefore = vault.platform.listTrash ? (await vault.platform.listTrash()).map((entry) => entry.path) : []
  const sent: string[] = []
  for (const [index, conflict] of conflicts.entries()) {
    if (options.shouldStop?.()) break
    try {
      const steps = await applyOne(vault, action, conflict, sent)
      if (steps) { batch.steps.push(...steps); batch.done++ } else batch.skipped++
    } catch (error) {
      batch.failed.push(`${conflict.path}: ${error instanceof Error ? error.message : String(error)}`)
    }
    options.onProgress?.(index + 1)
    await yieldToBrowser()
  }
  if (sent.length && vault.platform.listTrash) {
    const found = matchTrashed(sent, trashBefore, (await vault.platform.listTrash()).map((entry) => entry.path))
    for (const step of batch.steps) {
      if (step.kind === "copy" && !step.trash) step.trash = found.get(step.copy)
      if (step.kind === "original" && !step.trash) step.trash = found.get(step.original)
    }
  }
  return batch
}

const stepPath = (step: UndoStep) => (step.kind === "copy" ? step.copy : step.kind === "original" ? step.original : step.kind === "moved" ? step.from : step.path)

/** Desfaz os passos do último para o primeiro. Uma nota mudada depois do lote não é tocada. */
export async function undoBatch(vault: BatchVault, steps: readonly UndoStep[]): Promise<{ ok: number; failed: string[] }> {
  let ok = 0
  const failed: string[] = []
  for (const step of [...steps].reverse()) {
    try {
      if (step.kind === "copy" || step.kind === "original") {
        const target = step.kind === "copy" ? step.copy : step.original
        if (!step.trash) throw new Error("não achei o arquivo na lixeira")
        if (vault.index?.hasFile(target)) throw new Error("já existe um arquivo com esse nome")
        await vault.restoreTrash(step.trash, target)
      } else if (step.kind === "moved") {
        await vault.rename(step.to, step.from)
      } else {
        const current = (await vault.platform.readTexts([step.path]))[step.path]
        if (current !== step.written) throw new Error("mudou depois do lote")
        await vault.save(step.path, step.previous)
      }
      ok++
    } catch (error) {
      failed.push(`${stepPath(step)}: ${error instanceof Error ? error.message : String(error)}`)
    }
    await yieldToBrowser()
  }
  return { ok, failed }
}
