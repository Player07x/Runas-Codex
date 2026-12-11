import { mergeThreeWay, normalizeForCompare } from "../sync-conflict-batch"
import { Sha256 } from "../transfer/sha256"
import { commonBase, isNotePath, type BaseStore } from "./bases"
import { isTomeAuxPath, tomeAuxId } from "./paths"
import { keepDeletions, massDeletion, planPull, type NextRecord, type SyncAction, type SyncStep } from "./plan"
import { latestRecords, previewPull, type SyncPreview } from "./preview"
import { createIndex, deserializeIndex, inScope, parseWireRecord, recordsSince, scanIndex, serializeIndex, type ScanResult } from "./sync-index"
import type { SyncScanEntry } from "./scan-log"
import { chapterText, mergeTomeAux } from "./tome-merge"
import type { DeviceId, FileStat, SyncFile, SyncIndex, SyncProblem, SyncRecord, VersionVector, WireRecord } from "./types"
import { bumpVersion, sameVersion } from "./version"

/**
 * O cofre deste aparelho, visto pela sincronização. Desktop e Android implementam na casca (PRs C e D): o SHA-256 e os
 * bytes não passam pela interface. Toda gravação confere `expected` (tamanho e data que o plano viu) e recusa se o
 * arquivo mudou; o conteúdo baixado ou copiado é conferido pelo SHA-256 antes de ir para o lugar.
 */
export interface SyncVault {
  /** Arquivos do cofre, inclusive os dados das mesas (`.runas/mesas/…`). */
  list(): Promise<SyncFile[]>
  /**
   * Opcional (1.11, D2): só os arquivos em cada caminho ou dentro dele (pasta), para varrer o que o app acabou de gravar
   * sem listar o cofre inteiro. Um caminho que não existe não traz nada. Sem ela, toda varredura lista o cofre todo.
   */
  listPaths?(paths: string[]): Promise<SyncFile[]>
  /** SHA-256 em hexadecimal; um caminho que não deu para ler fica de fora. */
  hash(paths: string[]): Promise<Record<string, string>>
  /** Baixa `source` do par para `target`, confere o hash e publica com a versão esperada. */
  download(peer: DeviceId, source: WireRecord, target: string, expected: FileStat | null): Promise<FileStat>
  /** Copia um arquivo deste cofre (renomeação, cópia de conflito), conferindo a origem e o hash. */
  copy(from: string, to: string, hash: string, expectedFrom: FileStat, expected: FileStat | null): Promise<FileStat>
  /** Manda para a lixeira do cofre (`.trash`), se o arquivo ainda está como o plano viu. */
  trash(path: string, expected: FileStat): Promise<void>
  /** Baixa `source` do par direto para a lixeira do cofre (versão que perdeu um conflito nos dados das mesas). */
  keep(peer: DeviceId, source: WireRecord): Promise<void>
  /** Opcional (1.11, C4): o texto de notas deste cofre; um caminho que não deu para ler fica de fora. */
  readTexts?(paths: string[]): Promise<Record<string, string>>
  /** Opcional (1.11, C4): grava o texto de uma nota juntada, se ela ainda está como `expected`. */
  writeText?(path: string, text: string, expected: FileStat): Promise<FileStat>
}

/** Uma página de registros: `seq` é até onde ela vai; `more`, se há outra depois. */
export interface RecordBatch { index: string; seq: number; more: boolean; records: unknown[] }

/** O outro aparelho, visto deste: só se pede “o que mudou desde o número X” (os bytes vêm por `SyncVault.download`). */
export interface SyncPeer {
  readonly device: DeviceId
  records(since: number, index: string | null): Promise<RecordBatch>
}

/** Onde o índice fica guardado, fora do cofre. */
export interface SyncStore { load(): Promise<string | null>; save(text: string): Promise<void> }

export interface EngineOptions {
  includeWorlds: boolean
  maxFileSize?: number
  /** Caminhos que não podem mudar agora (mesa aberta, sala ligada): ficam para a próxima rodada. */
  busy?: (path: string) => boolean
  now?: () => number
  /** Registros por página ao servir um par. */
  pageSize?: number
  newId?: () => string
  /** Cada varredura terminada (o “Relatório de problema” mostra as últimas; scan-log.ts). */
  onScan?: (scan: SyncScanEntry) => void
  /** Cada vez que o índice é gravado. */
  onSave?: () => void
  /**
   * 1.11 (C4): a base de cada nota, para juntar sozinho as mudanças que não se sobrepõem. Sem ela (ou sem
   * `readTexts`/`writeText` no cofre), todo conflito vira cópia, como antes.
   */
  bases?: BaseStore
}

/** Arquivos de texto que a sincronização junta num conflito: as notas e os auxiliares do Runas-Tome (ADR 0041). */
const isMergeable = (path: string) => isNotePath(path) || isTomeAuxPath(path)

/** Contadores deste motor desde que abriu (roteiros de desempenho). */
export interface EngineMetrics { fullScans: number; pathScans: number; saves: number; hashed: number; scanMs: number; merged: number }

export type PullResult =
  /** `postponed`: os caminhos que ficaram para depois (mesa aberta), para a tela dizer qual mesa espera. */
  | { status: "done"; applied: number; deferred: number; failed: { path: string; error: string }[]; problems: SyncProblem[]; postponed: string[] }
  /**
   * Exclusão em massa: só as exclusões da lista ficam esperando (1.11.1; antes a rodada inteira parava e o aparelho
   * ficava para trás até alguém responder). O resto entrou; a tela pergunta e chama `pull` de novo com
   * `allowMassDeletion` ou `keep`.
   */
  | { status: "paused"; deletions: string[]; applied: number; deferred: number; failed: { path: string; error: string }[]; problems: SyncProblem[]; postponed: string[] }

export interface PullOptions {
  /**
   * A pessoa conferiu a lista da exclusão em massa e mandou seguir. `true` segue com qualquer exclusão; uma lista segue
   * só se o que iria para a lixeira estiver nela (se o par apagou mais coisa depois, a rodada pausa de novo).
   */
  allowMassDeletion?: boolean | readonly string[]
  /** “Manter os arquivos” (U129): estes caminhos não vão para a lixeira e voltam para o par na rodada seguinte dele. */
  keep?: readonly string[]
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Motor da sincronização de um cofre neste aparelho. Uma rodada entre dois aparelhos é cada um puxar do outro
 * (`pull`); ninguém grava no disco do outro. Varredura e rodadas não se sobrepõem; servir registros a um par não
 * espera a rodada em andamento (os dois puxando ao mesmo tempo não podem travar um ao outro).
 */
export class SyncEngine {
  private index: SyncIndex
  /** A próxima varredura lista o cofre inteiro: ao abrir, a cada 10 min, ao voltar ao app e quando eventos se perdem. */
  private full = true
  /** O que o app gravou, renomeou ou apagou desde a última varredura (D2): só isso é varrido. */
  private readonly paths = new Set<string>()
  /** O índice na memória mudou e ainda não foi gravado (D2: grava no fim da rodada, não a cada varredura). */
  private unsaved = false
  /** Bases das notas enviadas sendo guardadas em segundo plano (1.11, C4). */
  private capturing: Promise<void> = Promise.resolve()
  private saving: Promise<void> = Promise.resolve()
  /** Varreduras e rodadas na fila ou rodando. */
  private pending = 0
  private queue: Promise<unknown> = Promise.resolve()
  private scanProblems: SyncProblem[] = []
  private pullProblems = new Map<string, SyncProblem>()
  private readonly counters: EngineMetrics = { fullScans: 0, pathScans: 0, saves: 0, hashed: 0, scanMs: 0, merged: 0 }

  private constructor(readonly device: DeviceId, private readonly vault: SyncVault, private readonly store: SyncStore, private options: EngineOptions, index: SyncIndex) {
    this.index = index
  }

  static async open(device: DeviceId, vault: SyncVault, store: SyncStore, options: EngineOptions): Promise<SyncEngine> {
    const text = await store.load()
    const index = (text && deserializeIndex(text, device)) || createIndex(device, options.newId?.())
    return new SyncEngine(device, vault, store, options, index)
  }

  get indexId(): string { return this.index.id }

  /** Número da última mudança no índice deste aparelho (o par compara com o que já puxou). */
  get seq(): number { return this.index.seq }

  /** Até onde este aparelho já puxou de um par. */
  known(device: DeviceId): { index: string; seq: number } | undefined {
    return this.index.peers.get(device)
  }

  /**
   * O cofre mudou: a próxima varredura olha estes caminhos (arquivos ou pastas). Sem caminhos (não se sabe o quê), ela
   * lista o cofre inteiro.
   */
  markDirty(paths?: readonly string[]): void {
    if (!paths) this.full = true
    else for (const path of paths) { const clean = path.replace(/\/+$/, ""); if (clean) this.paths.add(clean) }
  }

  /** Há algo para varrer. */
  get dirty(): boolean { return this.full || this.paths.size > 0 }

  /** Há mudanças no índice ainda não gravadas (o serviço grava depois de um tempo sem mudanças). */
  get unsavedChanges(): boolean { return this.unsaved }

  /** Grava o índice se ele mudou desde a última gravação. */
  flush(): Promise<void> {
    return this.unsaved ? this.save() : this.saving
  }

  setOptions(options: Partial<EngineOptions>): void {
    if (options.includeWorlds !== undefined && options.includeWorlds !== this.options.includeWorlds) this.full = true
    this.options = { ...this.options, ...options }
  }

  /** Arquivos que não viajam, com o motivo (última varredura e últimas rodadas). */
  problems(): SyncProblem[] {
    const all = new Map(this.pullProblems)
    for (const problem of this.scanProblems) all.set(problem.path, problem)
    return [...all.values()]
  }

  metrics(): EngineMetrics { return { ...this.counters } }

  /** O que este aparelho sabe de um caminho, com o tamanho e a data no disco (para servir o arquivo e para a tela). */
  record(path: string): SyncRecord | undefined {
    return this.index.records.get(path)
  }

  scan(force = false): Promise<ScanResult | null> {
    return this.exclusive(() => this.scanNow(force))
  }

  /** Responde ao par: o que mudou desde `since`. Índice diferente do que o par guardou: manda tudo desde o começo. */
  async records(since: number, index: string | null, limit = this.options.pageSize ?? 2000): Promise<RecordBatch> {
    if (this.dirty && !this.pending) await this.scan()
    // O par vai guardar até onde viu: o que ele vê precisa estar gravado, senão um índice relido depois de o app
    // fechar sem gravar repetiria números de sequência que ele já pulou.
    await this.flush()
    const from = index === this.index.id ? since : 0
    const batch = { index: this.index.id, ...recordsSince(this.index, from, this.options.includeWorlds, limit) }
    this.captureSent(batch.records)
    return batch
  }

  /**
   * 1.11 (C4): o texto das notas que vão para o par fica como base possível (com a versão), em segundo plano. Quem envia
   * não tem outro momento para guardar: quando o conflito chega, a nota daqui já mudou. Só vale num conflito em que o
   * vetor do par mostra que ele recebeu essa versão (`commonBase`).
   */
  private captureSent(records: readonly WireRecord[]): void {
    const bases = this.options.bases, read = this.vault.readTexts?.bind(this.vault)
    if (!bases || !read) return
    const notes = records.filter(record => record.hash !== null && isMergeable(record.path) && this.index.records.get(record.path)?.stat)
    if (!notes.length) return
    this.capturing = this.capturing.then(async () => {
      for (let i = 0; i < notes.length; i += 200) {
        const fresh: WireRecord[] = []
        for (const record of notes.slice(i, i + 200)) if (!(await bases.get(record.path)).some(entry => sameVersion(entry.version, record.version))) fresh.push(record)
        if (!fresh.length) continue
        const texts = await read(fresh.map(record => record.path))
        for (const record of fresh) {
          const text = texts[record.path]
          // Só se o texto lido ainda é o que foi anunciado (a pessoa pode ter editado depois).
          if (text !== undefined && new Sha256().update(new TextEncoder().encode(text)).hex() === record.hash) await bases.add(record.path, { version: record.version, text })
        }
      }
      await bases.flush()
    }).catch(() => undefined)
  }

  /** O par visto como `SyncPeer`, para o transporte em memória e os testes. */
  asPeer(): SyncPeer {
    return { device: this.device, records: (since, index) => this.records(since, index) }
  }

  pull(peer: SyncPeer, options: PullOptions = {}): Promise<PullResult> {
    return this.exclusive(() => this.pullNow(peer, options))
  }

  /** A prévia da primeira rodada (U128): pede tudo o que o par tem e conta, sem gravar nada nem avançar o “já puxei”. */
  preview(peer: SyncPeer): Promise<SyncPreview> {
    return this.exclusive(async () => {
      await this.scanNow(false)
      const { incoming } = await fetchRecords(peer, 0, null)
      return previewPull(this.index, incoming, this.planOptions())
    })
  }

  private planOptions() {
    return { includeWorlds: this.options.includeWorlds, maxFileSize: this.options.maxFileSize, busy: this.options.busy, mergeTome: !!(this.vault.readTexts && this.vault.writeText) }
  }

  private now(): number { return this.options.now?.() ?? Date.now() }

  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    this.pending++
    const run = this.queue.then(task).finally(() => { this.pending-- })
    this.queue = run.catch(() => undefined)
    return run
  }

  private async scanNow(force: boolean): Promise<ScanResult | null> {
    const full = force || this.full || (this.paths.size > 0 && !this.vault.listPaths)
    if (!full && !this.paths.size) return null
    const scope = full ? undefined : [...this.paths]
    this.full = false
    this.paths.clear()
    try {
      const started = this.clock()
      const files = scope ? await this.vault.listPaths!(scope) : await this.vault.list()
      const result = await scanIndex(this.index, files, paths => this.hash(paths), { includeWorlds: this.options.includeWorlds, now: this.now(), maxFileSize: this.options.maxFileSize, scope })
      if (scope) {
        const within = inScope(scope)
        this.scanProblems = [...this.scanProblems.filter(problem => !within(problem.path)), ...result.problems]
      } else this.scanProblems = result.problems
      this.scanned(scope ? "paths" : "full", started, files.length, result.changed.length)
      if (result.changed.length) this.unsaved = true
      return result
    } catch (error) {
      if (scope) for (const path of scope) this.paths.add(path)
      else this.full = true
      throw error
    }
  }

  private clock(): number { return typeof performance === "undefined" ? Date.now() : performance.now() }

  private hash(paths: string[]): Promise<Record<string, string>> {
    this.counters.hashed += paths.length
    return this.vault.hash(paths)
  }

  private scanned(kind: SyncScanEntry["kind"], started: number, files: number, changed: number): void {
    const ms = this.clock() - started
    this.counters[kind === "full" ? "fullScans" : "pathScans"]++
    this.counters.scanMs += ms
    this.options.onScan?.({ at: this.now(), ms, kind, files, changed })
  }

  private async pullNow(peer: SyncPeer, options: PullOptions): Promise<PullResult> {
    if (peer.device === this.device) throw new Error("Um aparelho não sincroniza consigo mesmo.")
    await this.scanNow(false)
    const known = this.index.peers.get(peer.device)
    const { incoming, since, indexId } = await fetchRecords(peer, known?.seq ?? 0, known?.index ?? null)
    // Um caminho que mudou de novo entre uma página e outra chega duas vezes: vale o mais novo.
    let plan = planPull(this.index, latestRecords(incoming), this.planOptions())
    if (options.keep?.length) plan = keepDeletions(plan, this.index, new Set(options.keep))
    const allow = options.allowMassDeletion ?? false
    let held: string[] | null = null
    if (allow !== true) {
      const live = [...this.index.records.values()].filter(record => record.hash !== null).length
      const deletions = massDeletion(plan, live)
      const approved = typeof allow === "object" ? new Set(allow) : null
      if (deletions && !(approved && deletions.every(path => approved.has(path)))) {
        // Só as exclusões esperam a pessoa: ficam para depois como uma mesa aberta (o par as manda de novo), o resto entra.
        held = deletions
        const holding = new Set(deletions)
        plan = {
          ...plan,
          steps: plan.steps.filter(step => !holding.has(step.path)),
          deferred: [...plan.deferred, ...plan.steps.filter(step => holding.has(step.path)).map(step => ({ path: step.path, seq: step.seq, reason: "Exclusão em massa esperando a pessoa." }))],
        }
      }
    }

    // A versão de cada nota daqui antes da rodada, para achar a base de um conflito depois (1.11, C4).
    const before = new Map<string, VersionVector>()
    for (const step of plan.steps) { const mine = this.index.records.get(step.path); if (mine && isMergeable(step.path)) before.set(step.path, mine.version) }
    let stop = Infinity, applied = 0
    const failed: { path: string; error: string }[] = []
    for (const item of plan.deferred) stop = Math.min(stop, item.seq)
    for (const step of plan.steps) {
      try {
        for (const action of step.actions) await this.apply(peer.device, action)
        applied++
      } catch (error) {
        failed.push({ path: step.path, error: message(error) })
        stop = Math.min(stop, step.seq)
      }
    }
    await this.reconcileNotes(plan.steps, new Set(failed.map(item => item.path)), latestRecords(incoming), before)
    // O que falhou ou ficou para depois volta na próxima rodada; o resto não é pedido de novo.
    this.index.peers.set(peer.device, { index: indexId!, seq: stop === Infinity ? since : Math.max(0, stop - 1) })
    for (const problem of plan.problems) this.pullProblems.set(problem.path, problem)
    for (const step of plan.steps) if (!failed.some(item => item.path === step.path)) this.pullProblems.delete(step.path)
    await this.save()
    if (held) {
      const holding = new Set(held), waiting = plan.deferred.filter(item => !holding.has(item.path))
      return { status: "paused", deletions: held, applied, deferred: waiting.length, failed, problems: plan.problems, postponed: waiting.map(item => item.path) }
    }
    return { status: "done", applied, deferred: plan.deferred.length, failed, problems: plan.problems, postponed: plan.deferred.map(item => item.path) }
  }

  /**
   * 1.11 (C4), depois de aplicar a rodada: (1) num conflito de nota, se as duas versões só diferem no fim de linha ou
   * em espaços (basta o cofre ler texto), ou se a mesclagem de três vias com a base junta tudo sem sobreposição, a nota
   * fica com o resultado e a cópia vai para a lixeira (a versão nova contém as duas e volta ao par na rodada seguinte);
   * (2) as notas que ficaram iguais às do par ganham base nova. Qualquer falha aqui deixa a cópia de conflito, como antes.
   */
  private async reconcileNotes(steps: readonly SyncStep[], failed: ReadonlySet<string>, incoming: readonly WireRecord[], before: ReadonlyMap<string, VersionVector>): Promise<void> {
    const bases = this.options.bases, read = this.vault.readTexts?.bind(this.vault)
    if (!read) return
    await this.capturing
    const remote = new Map(incoming.map(record => [record.path, record]))
    const conflicts = new Set<string>()
    const notes = steps.filter(step => isNotePath(step.path)), auxiliaries = steps.filter(step => isTomeAuxPath(step.path))
    // As notas primeiro: o auxiliar de um capítulo se junta sobre o `.md` já juntado.
    for (const step of [...notes, ...auxiliaries]) {
      if (failed.has(step.path)) continue
      const copy = step.actions.find((action): action is Extract<SyncAction, { target: string }> => (action.kind === "download" || action.kind === "copy") && action.target !== step.path)
      if (!copy) continue
      conflicts.add(step.path)
      const sides: [VersionVector, VersionVector] | null = before.has(step.path) && remote.has(step.path) ? [before.get(step.path)!, remote.get(step.path)!.version] : null
      const combine = isNotePath(step.path) ? combineNotes : this.combineTomeAux(step.path, notes.map(note => note.path), read)
      try { await this.mergeConflict(step.path, copy.target, sides, bases, read, combine) } catch { /* fica a cópia */ }
    }
    if (!bases) return
    // Base nova: as notas que chegaram e ficaram iguais às deste aparelho (inclusive as que já eram iguais).
    const agreed: SyncRecord[] = []
    for (const theirs of incoming) {
      if (conflicts.has(theirs.path) || failed.has(theirs.path) || !isMergeable(theirs.path)) continue
      const mine = this.index.records.get(theirs.path)
      if (theirs.hash === null && mine?.hash === null) await bases.delete(theirs.path)
      else if (theirs.hash && mine?.hash === theirs.hash && mine.stat) agreed.push(mine)
    }
    for (let i = 0; i < agreed.length; i += 200) {
      const fresh: SyncRecord[] = []
      for (const mine of agreed.slice(i, i + 200)) if (!(await bases.get(mine.path)).some(entry => sameVersion(entry.version, mine.version))) fresh.push(mine)
      if (!fresh.length) continue
      const texts = await read(fresh.map(mine => mine.path)).catch(() => ({} as Record<string, string>))
      for (const mine of fresh) { const text = texts[mine.path]; if (text !== undefined) await bases.add(mine.path, { version: mine.version, text }) }
    }
    await bases.flush().catch(() => undefined) // sem base gravada, a nota só não se junta sozinha da próxima vez
  }

  /**
   * O auxiliar de um capítulo do Tome em conflito: acha o `.md` dele (entre as notas desta rodada, depois no cofre) e
   * junta a formatação dos dois lados sobre ele. Sem o `.md`, fica a deste aparelho.
   */
  private combineTomeAux(path: string, changed: readonly string[], read: (paths: string[]) => Promise<Record<string, string>>): Combine {
    return async (kept, other, base) => {
      if (kept === other) return kept
      const id = tomeAuxId(path)
      const rest = [...this.index.records.values()].filter(record => record.hash !== null && record.stat && isNotePath(record.path)).map(record => record.path)
      const md = id ? await chapterText(id, changed, rest, read) : undefined
      return mergeTomeAux(md, (await base()) ?? null, kept, other)
    }
  }

  private async mergeConflict(path: string, copyPath: string, sides: [VersionVector, VersionVector] | null, bases: BaseStore | undefined, read: (paths: string[]) => Promise<Record<string, string>>, combine: Combine): Promise<void> {
    const current = this.index.records.get(path), copy = this.index.records.get(copyPath)
    if (!current?.stat || current.hash === null || !copy?.stat || copy.hash === null) return
    const texts = await read([path, copyPath])
    const kept = texts[path], other = texts[copyPath]
    if (kept === undefined || other === undefined) return
    const base = async () => (bases && sides ? commonBase(await bases.get(path), ...sides)?.text : undefined)
    const result = await combine(kept, other, base)
    if (result === undefined) return
    let version = current.version
    if (result !== kept) {
      if (!this.vault.writeText) return
      const stat = await this.vault.writeText(path, result, current.stat)
      const hash = (await this.hash([path]))[path]
      if (!hash) throw new Error(`Não deu para ler “${path}” depois de juntar.`)
      version = bumpVersion(current.version, this.device)
      this.put({ path, hash, size: stat.size, mtime: stat.mtime, version, origin: this.device }, stat)
    }
    await this.vault.trash(copyPath, copy.stat)
    const now = this.now()
    this.put({ path: copyPath, hash: null, size: 0, mtime: now, version: bumpVersion(copy.version, this.device), origin: this.device, deletedAt: now }, null)
    await bases?.add(path, { version, text: result })
    this.counters.merged++
    this.unsaved = true
  }

  private put(next: NextRecord, stat: FileStat | null): void {
    this.index.records.set(next.path, { ...next, seq: ++this.index.seq, stat })
  }

  private async apply(peer: DeviceId, action: SyncAction): Promise<void> {
    switch (action.kind) {
      case "download":
        this.put(action.next, await this.vault.download(peer, action.source, action.target, action.expected))
        return
      case "copy": {
        let stat: FileStat
        try { stat = await this.vault.copy(action.from, action.target, action.hash, action.expectedFrom, action.expected) }
        catch (error) {
          // A origem mudou durante a rodada (outra ação deste plano ou a pessoa): baixa do par, se a cópia era só atalho.
          if (!action.source) throw error
          stat = await this.vault.download(peer, action.source, action.target, action.expected)
        }
        this.put(action.next, stat)
        return
      }
      case "keep":
        await this.vault.keep(peer, action.source)
        return
      case "trash": {
        await this.vault.trash(action.path, action.expected)
        if (action.next) { this.put(action.next, null); return }
        // Versão que perdeu um conflito nos dados das mesas: some daqui sem virar exclusão para os outros aparelhos.
        const current = this.index.records.get(action.path)
        if (current) this.index.records.set(action.path, { ...current, hash: null, size: 0, stat: null, deletedAt: this.now() })
        return
      }
      case "adopt": {
        const current = this.index.records.get(action.next.path)
        this.put(action.next, current && current.hash !== null && current.hash === action.next.hash ? current.stat : null)
      }
    }
  }

  /** Gravações em fila: cada uma serializa o índice na hora de gravar, então a última gravada é sempre a mais nova. */
  private save(): Promise<void> {
    this.unsaved = false
    const run = this.saving.then(async () => {
      await this.store.save(serializeIndex(this.index))
      this.counters.saves++
      this.options.onSave?.()
    })
    this.saving = run.catch(() => { this.unsaved = true })
    return run
  }
}

/** Junta o texto deste aparelho (`kept`) com o da cópia de conflito; undefined deixa a cópia. */
type Combine = (kept: string, other: string, base: () => Promise<string | undefined>) => Promise<string | undefined>

/** Notas: iguais a menos de espaços e fim de linha, ou juntadas em três vias sem sobreposição. */
const combineNotes: Combine = async (kept, other, base) => {
  if (normalizeForCompare(kept) === normalizeForCompare(other)) return kept
  const text = await base()
  const merged = text === undefined ? null : mergeThreeWay(text, kept, other)
  return merged?.clean ? merged.text : undefined
}

/** Todas as páginas do par desde `since`. Índice novo do outro lado: a resposta já começa do zero. */
async function fetchRecords(peer: SyncPeer, since: number, indexId: string | null): Promise<{ incoming: WireRecord[]; since: number; indexId: string }> {
  const incoming: WireRecord[] = []
  for (let pages = 0; ; pages++) {
    if (pages > 10_000) throw new Error("O outro aparelho mandou páginas demais.")
    const batch = await peer.records(since, indexId)
    if (batch.index !== indexId) incoming.length = 0
    for (const raw of batch.records) {
      const record = parseWireRecord(raw)
      if (record) incoming.push(record)
    }
    since = batch.seq
    indexId = batch.index
    if (!batch.more) return { incoming, since, indexId }
  }
}
