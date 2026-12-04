import { useEffect, useMemo, useRef, useState } from "react"
import { GitCompare, Layers, Undo2 } from "lucide-react"
import {
  CONFLICT_KIND_LABEL, CONFLICT_KINDS, countKinds, isMergeable, isTextFile, reviewConflict,
  type BatchAction, type ConflictKind, type ConflictReview,
} from "../../core/sync-conflict-batch"
import { syncConflictDetails, type SyncConflict } from "../../core/sync-conflicts"
import { factsOf, runBatch, undoBatch, yieldToBrowser, type BatchResult } from "../../lib/conflict-batch"
import { flushOpenNotes } from "../../lib/vault-notes"
import { useVault } from "../../platform/VaultProvider"
import { Notice } from "../kit/Layout"
import { Modal } from "../ui"

/**
 * “Resolver em lote” (1.11.0, plano C3): no topo de Configurações › Conflitos, cada cópia é comparada com o original e
 * cai num tipo (core/sync-conflict-batch). A pessoa marca os tipos, confere a lista e aplica as sugestões ou uma ação
 * para todos. Antes: salva as notas abertas e faz um backup. As cópias e os arquivos trocados vão para a lixeira do
 * cofre; o texto de antes de cada nota mudada fica no histórico de versões dela e na memória, para “Desfazer o lote”.
 */

type Vault = ReturnType<typeof useVault>

interface Item { conflict: SyncConflict; review: ConflictReview; folder: string; device: string }

const ACTION_LABEL: Record<BatchAction, string> = {
  sugestoes: "Aplicar as sugestões",
  mesclar: "Mesclar todos",
  "mais-recente-mesclando": "Usar a mais recente, mesclando",
  "mais-nova": "Ficar com a mais nova",
  copias: "Ficar com as cópias",
}

const ACTION_HINT: Record<BatchAction, string> = {
  sugestoes: "Cada arquivo segue a sugestão do tipo dele. Os que precisam de você ficam como estão.",
  mesclar: "Junta as duas versões. Um trecho mudado dos dois lados fica duas vezes, num aviso [!conflito] para conferir. Imagens, PDFs e mesas ficam com a mais nova.",
  "mais-recente-mesclando": "Junta as duas versões e, no trecho mudado dos dois lados, fica o da versão mais nova. Imagens, PDFs e mesas ficam com a mais nova.",
  "mais-nova": "Fica a versão com a data de modificação mais nova; a outra vai para a lixeira.",
  copias: "A cópia toma o lugar do original, que vai para a lixeira.",
}

const PAGE = 200
const deviceOf = (conflict: SyncConflict) => conflict.deviceName ?? syncConflictDetails(conflict.path, conflict.provider).device ?? "Aparelho desconhecido"
const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.indexOf("/")) : "Raiz do cofre")

const textPaths = (conflicts: SyncConflict[]) => conflicts.flatMap((conflict) => (isTextFile(conflict.path) ? [conflict.originalPath, conflict.path] : []))

// Classificar lê os dois textos: guardado por arquivo e data, para não reler tudo a cada mudança do cofre.
const reviewCache = new Map<string, ConflictReview>()
const cacheKey = (vault: Vault, conflict: SyncConflict) => `${conflict.path}\u0000${vault.index?.entry(conflict.path)?.mtime ?? 0}\u0000${vault.index?.entry(conflict.originalPath)?.mtime ?? "-"}`

/** Classifica as cópias aos poucos, cedendo a vez à tela entre os grupos. */
function useReviews(vault: Vault, conflicts: SyncConflict[], paused: boolean) {
  const [reviews, setReviews] = useState<Map<string, ConflictReview>>(() => new Map())
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState("")
  useEffect(() => {
    if (paused) return
    let cancelled = false
    const run = async () => {
      const missing = conflicts.filter((conflict) => !reviewCache.has(cacheKey(vault, conflict)))
      if (missing.length) setProgress({ done: 0, total: missing.length })
      for (let start = 0; start < missing.length && !cancelled; start += 25) {
        const group = missing.slice(start, start + 25)
        const paths = textPaths(group).filter((path) => vault.index?.hasFile(path))
        const texts = paths.length ? await vault.platform.readTexts(paths) : {}
        for (const conflict of group) reviewCache.set(cacheKey(vault, conflict), reviewConflict(conflict.path, factsOf(vault, conflict, texts)))
        if (!cancelled) setProgress({ done: Math.min(start + 25, missing.length), total: missing.length })
        await yieldToBrowser()
      }
      if (cancelled) return
      setReviews(new Map(conflicts.flatMap((conflict) => {
        const review = reviewCache.get(cacheKey(vault, conflict))
        return review ? [[conflict.path, review] as const] : []
      })))
      setProgress(null)
    }
    run().catch((reason: unknown) => { if (!cancelled) { setError(reason instanceof Error ? reason.message : String(reason)); setProgress(null) } })
    return () => { cancelled = true }
  }, [vault, conflicts, paused])
  return { reviews, progress, error }
}

// O último lote fica guardado enquanto o app está aberto: dá para sair da seção e voltar para desfazer.
let lastBatch: BatchResult | null = null

export function SyncConflictBatch({ conflicts, onCompare }: { conflicts: SyncConflict[]; onCompare(conflict: SyncConflict): void }) {
  const vault = useVault()
  const readOnly = Boolean(vault.info?.readOnly)
  const [running, setRunning] = useState<{ label: string; done: number; total: number; phase: string } | null>(null)
  const { reviews, progress, error } = useReviews(vault, conflicts, running !== null)
  const [chosen, setChosen] = useState<Set<ConflictKind>>(() => new Set(CONFLICT_KINDS.filter((kind) => kind !== "choque")))
  const [confirm, setConfirm] = useState<BatchAction | null>(null)
  const [result, setResult] = useState<BatchResult | null>(lastBatch)
  const [showList, setShowList] = useState(false)
  const [filters, setFilters] = useState({ folder: "", device: "", onlyYou: false })
  const [shown, setShown] = useState(PAGE)
  const stop = useRef(false)

  const items = useMemo<Item[]>(() => conflicts.flatMap((conflict) => {
    const review = reviews.get(conflict.path)
    return review ? [{ conflict, review, folder: folderOf(conflict.originalPath), device: deviceOf(conflict) }] : []
  }), [conflicts, reviews])
  const counts = useMemo(() => countKinds(items.map((item) => item.review)), [items])
  const selected = items.filter((item) => chosen.has(item.review.kind))
  const suggestions = selected.filter((item) => item.review.suggestion)
  const folders = useMemo(() => [...new Set(items.map((item) => item.folder))].sort((a, b) => a.localeCompare(b, "pt-BR")), [items])
  const devices = useMemo(() => [...new Set(items.map((item) => item.device))].sort((a, b) => a.localeCompare(b, "pt-BR")), [items])
  const listed = items.filter((item) => (!filters.folder || item.folder === filters.folder) && (!filters.device || item.device === filters.device) && (!filters.onlyYou || item.review.kind === "choque"))
  const analyzing = progress !== null && progress.total > 0
  const blocked = readOnly || analyzing || running !== null

  const toggle = (kind: ConflictKind) => setChosen((current) => {
    const next = new Set(current)
    if (next.has(kind)) next.delete(kind)
    else next.add(kind)
    return next
  })

  const apply = async (action: BatchAction) => {
    setConfirm(null)
    const targets = (action === "sugestoes" ? suggestions : selected).map((item) => item.conflict)
    stop.current = false
    const label = ACTION_LABEL[action]
    setRunning({ label, done: 0, total: targets.length, phase: "Salvando as notas abertas e fazendo o backup…" })
    const batch: BatchResult = { label, done: 0, skipped: 0, failed: [], steps: [] }
    try {
      await flushOpenNotes()
      await vault.platform.backup()
      await runBatch(vault, action, targets, batch, {
        shouldStop: () => stop.current,
        onProgress: (done) => setRunning({ label, done, total: targets.length, phase: "" }),
      })
    } catch (error) {
      batch.failed.push(error instanceof Error ? error.message : String(error))
    } finally {
      lastBatch = batch.steps.length || batch.failed.length ? batch : lastBatch
      setResult(lastBatch)
      setRunning(null)
    }
  }

  const undo = async () => {
    if (!result) return
    setRunning({ label: "Desfazendo o lote", done: 0, total: result.steps.length, phase: "" })
    try {
      await flushOpenNotes()
      const undone = await undoBatch(vault, result.steps)
      lastBatch = { ...result, steps: [], undone }
      setResult(lastBatch)
    } finally {
      setRunning(null)
    }
  }

  const actionCount = (action: BatchAction) => (action === "sugestoes" ? suggestions.length : selected.length)

  return (
    <div className="sync-batch" aria-labelledby="sync-batch-title">
      <span id="sync-batch-title" className="small sync-batch-title"><Layers size={15} aria-hidden="true" /> Resolver em lote</span>
      {analyzing ? (
        <p className="small muted" role="status">Comparando as versões: {progress.done} de {progress.total}…</p>
      ) : (
        <p className="small sync-batch-sum">
          <strong>{items.length} {items.length === 1 ? "conflito" : "conflitos"}</strong> · {items.length - counts.choque} com sugestão · {counts.choque} {counts.choque === 1 ? "precisa" : "precisam"} de você
        </p>
      )}
      {error && <p role="alert" className="query-error">{error}</p>}
      <ul className="sync-batch-kinds" aria-label="Tipos de conflito">
        {CONFLICT_KINDS.filter((kind) => counts[kind] > 0 || kind === "choque").map((kind) => (
          <li key={kind}>
            <label className={`sync-batch-kind ${kind}`}>
              <input type="checkbox" checked={chosen.has(kind)} onChange={() => toggle(kind)} disabled={running !== null} />
              <span className="sync-batch-n">{counts[kind]}</span>
              <span>{CONFLICT_KIND_LABEL[kind].title}<small>{CONFLICT_KIND_LABEL[kind].hint}</small></span>
            </label>
          </li>
        ))}
      </ul>
      <div className="row-wrap sync-batch-buttons">
        <button className="btn sm" aria-expanded={showList} aria-controls="sync-batch-list" onClick={() => setShowList((open) => !open)}>{showList ? "Esconder a lista" : "Ver a lista"}</button>
        <button className="btn sm primary" disabled={blocked || suggestions.length === 0} onClick={() => setConfirm("sugestoes")}>
          Aplicar {suggestions.length} {suggestions.length === 1 ? "sugestão" : "sugestões"}
        </button>
      </div>
      <span className="tiny faint sync-batch-label">Para todos os escolhidos ({selected.length})</span>
      <div className="row-wrap sync-batch-buttons">
        {(["mesclar", "mais-recente-mesclando", "mais-nova", "copias"] as const).map((action) => (
          <button key={action} className="btn sm" disabled={blocked || selected.length === 0} onClick={() => setConfirm(action)}>{ACTION_LABEL[action]}</button>
        ))}
      </div>
      {readOnly && <p className="tiny faint">Libere a gravação no cofre para resolver em lote.</p>}

      {running && (
        <div className="sync-batch-progress" role="status">
          <span className="small">{running.phase || `${running.label}: ${running.done} de ${running.total}…`}</span>
          <div className="sync-batch-track" role="progressbar" aria-label={running.label} aria-valuemin={0} aria-valuemax={running.total} aria-valuenow={running.done}>
            <div style={{ width: `${running.total ? (running.done / running.total) * 100 : 0}%` }} />
          </div>
          {running.label !== "Desfazendo o lote" && <button className="btn sm" onClick={() => { stop.current = true }}>Parar depois deste arquivo</button>}
        </div>
      )}
      {!running && result && (
        <Notice
          tone={result.failed.length || result.undone?.failed.length ? "warn" : "ok"}
          title={result.undone ? `Lote desfeito: ${result.undone.ok} ${result.undone.ok === 1 ? "passo" : "passos"}` : `${result.label}: ${result.done} ${result.done === 1 ? "resolvido" : "resolvidos"}`}
          actions={!result.undone && result.steps.length ? <button className="btn sm" onClick={() => void undo()}><Undo2 size={14} /> Desfazer o lote</button> : undefined}
        >
          {result.undone
            ? (result.undone.failed.length ? `Não deu para desfazer: ${result.undone.failed.slice(0, 5).join("; ")}${result.undone.failed.length > 5 ? "…" : ""}` : "As cópias voltaram da lixeira e as notas voltaram ao texto de antes.")
            : [
                result.skipped ? `${result.skipped} ficaram para você.` : "",
                result.failed.length ? `Não deu em ${result.failed.length}: ${result.failed.slice(0, 3).join("; ")}${result.failed.length > 3 ? "…" : ""}` : "",
                "Backup feito antes; as cópias e as versões trocadas estão na lixeira do cofre.",
              ].filter(Boolean).join(" ")}
        </Notice>
      )}

      {showList && (
        <div id="sync-batch-list" className="sync-batch-list">
          <div className="row-wrap sync-batch-filters">
            <label className="small">Pasta{" "}
              <select value={filters.folder} onChange={(event) => { setFilters({ ...filters, folder: event.target.value }); setShown(PAGE) }}>
                <option value="">Todas</option>
                {folders.map((folder) => <option key={folder}>{folder}</option>)}
              </select>
            </label>
            <label className="small">Aparelho{" "}
              <select value={filters.device} onChange={(event) => { setFilters({ ...filters, device: event.target.value }); setShown(PAGE) }}>
                <option value="">Todos</option>
                {devices.map((device) => <option key={device}>{device}</option>)}
              </select>
            </label>
            <label className="small sync-batch-check"><input type="checkbox" checked={filters.onlyYou} onChange={(event) => { setFilters({ ...filters, onlyYou: event.target.checked }); setShown(PAGE) }} /> Só os que precisam de você</label>
          </div>
          <p className="tiny faint" aria-live="polite">{listed.length} de {items.length} arquivos</p>
          <ul className="sync-batch-files" aria-label="O que acontece com cada arquivo">
            {listed.slice(0, shown).map(({ conflict, review, device }) => (
              <li key={conflict.path} className={`sync-batch-file ${review.kind}`}>
                <span className="sync-batch-file-text">
                  <code>{conflict.originalPath}</code>
                  <span className="tiny">{chosen.has(review.kind) || review.kind === "choque" ? review.detail : "fora do lote (tipo desmarcado)"} · {device}</span>
                </span>
                {review.kind !== "sem-original" && isMergeable(conflict.path) && (
                  <button className="btn sm ghost" onClick={() => onCompare(conflict)}><GitCompare size={14} /> Comparar</button>
                )}
              </li>
            ))}
          </ul>
          {listed.length > shown && <button className="btn sm" onClick={() => setShown(shown + PAGE)}>Mostrar mais {Math.min(PAGE, listed.length - shown)}</button>}
        </div>
      )}

      {confirm && (
        <Modal
          title={`${ACTION_LABEL[confirm]} em ${actionCount(confirm)} ${actionCount(confirm) === 1 ? "arquivo" : "arquivos"}?`}
          onClose={() => setConfirm(null)}
          footer={<>
            <button className="btn" onClick={() => setConfirm(null)}>Cancelar</button>
            <button className="btn primary" onClick={() => void apply(confirm)}>Aplicar em {actionCount(confirm)}</button>
          </>}
        >
          <p className="small">{ACTION_HINT[confirm]}</p>
          <p className="small muted">Antes, o app salva as notas abertas e faz um backup. As cópias e os arquivos trocados vão para a lixeira do cofre (<code>.trash</code>), e o texto de antes de cada nota mudada fica no histórico de versões dela. “Desfazer o lote” traz tudo de volta.</p>
        </Modal>
      )}
    </div>
  )
}
