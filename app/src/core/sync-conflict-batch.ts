import { lineDiff } from "./line-diff"

/**
 * Resolver conflitos de sincronização em lote (1.11.0). Cada cópia é comparada com o original e cai num tipo, com uma
 * sugestão; as ações “para todos” (mesclar, usar a mais recente mesclando, ficar com a mais nova, ficar com as cópias)
 * dão uma resolução para qualquer tipo. Aqui não se toca em arquivo: a tela lê os textos, pede a resolução e grava.
 *
 * Sem a versão de antes do conflito (a “base”), não dá para saber qual lado mudou uma linha. Por isso a junção é por
 * união: o que só um lado tem entra; um trecho que existe dos dois lados com textos diferentes é um choque.
 */

export type ConflictKind = "iguais" | "contida" | "juntar" | "mais-nova" | "sem-original" | "choque"

/** A ordem e os nomes dos tipos, como a tela de lote mostra. */
export const CONFLICT_KINDS: readonly ConflictKind[] = ["iguais", "contida", "juntar", "mais-nova", "sem-original", "choque"]

export const CONFLICT_KIND_LABEL: Record<ConflictKind, { title: string; hint: string }> = {
  iguais: { title: "Iguais de verdade", hint: "Só o fim de linha ou espaços mudam → arquivar a cópia" },
  contida: { title: "Uma versão contém a outra", hint: "Só acréscimos de um lado → ficar com a mais completa" },
  juntar: { title: "Trechos diferentes mudaram", hint: "Nada se sobrepõe → juntar as duas" },
  "mais-nova": { title: "Imagens, PDFs e mesas", hint: "Não dá para mesclar → ficar com a mais nova" },
  "sem-original": { title: "O original sumiu", hint: "→ pôr a cópia no lugar" },
  choque: { title: "Os dois mudaram o mesmo trecho", hint: "Ficam para você, ou para uma ação abaixo" },
}

/** O que fazer com um conflito: manter o original (a cópia vai para a lixeira), pôr a cópia no lugar, ou gravar um texto novo no original. */
export type ConflictResolution = { keep: "original" } | { keep: "copy" } | { text: string }

export type BatchAction = "sugestoes" | "mesclar" | "mais-recente-mesclando" | "mais-nova" | "copias"

export interface ConflictFacts {
  /** Quando cada versão foi mudada (ms). A da cópia do Runas-Codex vem do nome, que guarda a hora da versão que perdeu. */
  originalTime?: number
  copyTime: number
  /** `false`: o original não está mais no cofre. */
  originalExists: boolean
  /** Os textos, para notas e outros arquivos de texto; sem eles, o arquivo é tratado como binário. */
  original?: string
  copy?: string
  /** Como o texto chama cada lado dentro do aviso `[!conflito]`. */
  labels?: { original: string; copy: string }
}

export interface ConflictReview {
  kind: ConflictKind
  /** A sugestão; ausente quando o conflito precisa da pessoa. */
  suggestion?: ConflictResolution
  /** Uma linha para a lista: “+3 linhas da cópia”, “iguais (fim de linha)”… */
  detail: string
  /** Qual versão é a mais nova (empate fica com o original). */
  newer: "original" | "copy"
}

/** Notas e texto simples se mesclam; `.json`, `.canvas` e `.base` só se comparam (juntar linhas quebraria o arquivo). */
export const isMergeable = (path: string) => /\.(md|txt)$/i.test(path)
export const isTextFile = (path: string) => /\.(md|txt|json|canvas|base)$/i.test(path)

const BOM = "﻿"
const stripBom = (text: string) => (text.startsWith(BOM) ? text.slice(1) : text)

interface Doc {
  bom: boolean
  eol: "\n" | "\r\n"
  /** Linhas como estão (sem o fim de linha), sem as linhas vazias do fim. */
  lines: string[]
  finalNewline: boolean
}

function parse(text: string): Doc {
  const bom = text.startsWith(BOM)
  const body = stripBom(text)
  const eol = /\r\n/.test(body) ? "\r\n" : "\n"
  const lines = body.split(/\r\n?|\n/)
  const finalNewline = lines.length > 1 && lines[lines.length - 1] === ""
  while (lines.length && lines[lines.length - 1]!.trim() === "") lines.pop()
  return { bom, eol, lines, finalNewline }
}

const key = (line: string) => line.replace(/[ \t]+$/, "")

/** O texto sem o que não muda o conteúdo: BOM, fim de linha, espaços no fim das linhas e linhas vazias no fim. */
export function normalizeForCompare(text: string): string {
  return parse(text).lines.map(key).join("\n")
}

function equalDetail(original: string, copy: string): string {
  const a = parse(original), b = parse(copy)
  const what: string[] = []
  if (a.eol !== b.eol) what.push("fim de linha")
  if (a.lines.some((line, i) => line !== b.lines[i])) what.push("espaços no fim")
  if (a.bom !== b.bom) what.push("BOM")
  if (a.finalNewline !== b.finalNewline || a.lines.length !== b.lines.length || what.length === 0) what.push("linha final")
  return `iguais (${what.join(", ")})`
}

type Piece = { kind: "same"; line: string } | { kind: "hunk"; original: string[]; copy: string[] }

/** As linhas de cada lado, alinhadas: trechos iguais e trechos que só existem num lado ou diferem. */
function align(original: string[], copy: string[]): Piece[] {
  // O diff vê um texto vazio como uma linha vazia: sem linhas de um lado, o trecho inteiro é do outro.
  if (!original.length || !copy.length) return original.length || copy.length ? [{ kind: "hunk", original, copy }] : []
  const diff = lineDiff(original.map(key).join("\n"), copy.map(key).join("\n"))
  const pieces: Piece[] = []
  let i = 0, j = 0
  let hunk: { kind: "hunk"; original: string[]; copy: string[] } | null = null
  for (const line of diff) {
    if (line.kind === "same") {
      hunk = null
      pieces.push({ kind: "same", line: original[i++]! }); j++
      continue
    }
    if (!hunk) pieces.push(hunk = { kind: "hunk", original: [], copy: [] })
    if (line.kind === "removed") hunk.original.push(original[i++]!)
    else hunk.copy.push(copy[j++]!)
  }
  return pieces
}

/** Separa o frontmatter (`---` … `---` no começo) do corpo. */
function splitFrontmatter(lines: string[]): { front: string[] | null; body: string[] } {
  if (lines[0]?.trim() !== "---") return { front: null, body: lines }
  const end = lines.findIndex((line, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(line))
  if (end < 0) return { front: null, body: lines }
  return { front: lines.slice(0, end + 1), body: lines.slice(end + 1) }
}

/** As chaves de primeiro nível repetidas no frontmatter (a união de duas versões pode repetir uma). */
function repeatedKeys(front: string[]): boolean {
  const seen = new Set<string>()
  for (const line of front) {
    const match = /^([^\s#:-][^:]*):(\s|$)/.exec(line)
    if (!match) continue
    if (seen.has(match[1]!)) return true
    seen.add(match[1]!)
  }
  return false
}

const quote = (lines: string[]) => lines.map((line) => (line ? `> ${line}` : ">"))

function conflictCallout(original: string[], copy: string[], labels: { original: string; copy: string }): string[] {
  return [
    "> [!conflito] Os dois aparelhos mudaram este trecho",
    // O nome de cada lado num parágrafo próprio: colado na linha seguinte, viraria uma linha só no leitor.
    `> **${labels.original}:**`,
    ">",
    ...quote(original),
    ">",
    `> **${labels.copy}:**`,
    ">",
    ...quote(copy),
  ]
}

type Mode = "union" | "both" | "newer"

interface MergeResult {
  lines: string[]
  /** Trechos diferentes dos dois lados (choques). */
  clashes: number
  originalOnly: number
  copyOnly: number
  /** O frontmatter não deu para juntar linha a linha. */
  frontClash: boolean
}

function mergeLines(original: string[], copy: string[], mode: Mode, newer: "original" | "copy", labels: { original: string; copy: string }): MergeResult {
  const result: MergeResult = { lines: [], clashes: 0, originalOnly: 0, copyOnly: 0, frontClash: false }
  const split = [splitFrontmatter(original), splitFrontmatter(copy)] as const
  const opens = (lines: string[]) => lines[0]?.trim() === "---"
  if (Boolean(split[0].front) !== Boolean(split[1].front) && opens(original) && opens(copy)) {
    // Um lado com frontmatter e o outro com um começo de frontmatter que não fecha: juntar linha a linha poria texto
    // dentro das propriedades. Fica a versão mais nova inteira; em “mesclar”, a outra vai num aviso no fim.
    const [kept, other, otherLabel] = newer === "copy" ? [copy, original, labels.original] : [original, copy, labels.copy]
    result.lines.push(...kept)
    if (mode === "both") result.lines.push("", `> [!conflito] O começo do arquivo era diferente em: ${otherLabel}`, "> ```", ...quote(other), "> ```")
    result.clashes++; result.frontClash = true
    return result
  }
  // Só um lado com frontmatter (o outro sem ou com ele quebrado): compara o arquivo inteiro, linha a linha.
  const [a, b] = split[0].front && split[1].front ? split : [{ front: null, body: original }, { front: null, body: copy }]
  const after: string[] = []
  if (a.front && b.front) {
    const front = mergeBlock(a.front ?? [], b.front ?? [], "union", newer, labels)
    const clean = front.clashes === 0 && !repeatedKeys(front.lines)
    if (clean) {
      result.lines.push(...front.lines)
      result.originalOnly += front.originalOnly; result.copyOnly += front.copyOnly
    } else {
      // Propriedades não se juntam linha a linha sem quebrar o YAML: fica o frontmatter da mais nova e, em “mesclar”,
      // o da outra vai num aviso logo abaixo, para conferir.
      result.frontClash = true
      result.clashes++
      const [kept, other, otherLabel] = newer === "copy" ? [b.front, a.front, labels.original] : [a.front, b.front, labels.copy]
      result.lines.push(...kept)
      if (mode === "both") after.push(`> [!conflito] As propriedades eram diferentes em: ${otherLabel}`, "> ```yaml", ...quote(other.slice(1, -1)), "> ```", "")
    }
  }
  const body = mergeBlock(a.body, b.body, mode, newer, labels)
  result.lines.push(...after, ...body.lines)
  result.clashes += body.clashes; result.originalOnly += body.originalOnly; result.copyOnly += body.copyOnly
  return result
}

function mergeBlock(original: string[], copy: string[], mode: Mode, newer: "original" | "copy", labels: { original: string; copy: string }) {
  const lines: string[] = []
  let clashes = 0, originalOnly = 0, copyOnly = 0
  for (const piece of align(original, copy)) {
    if (piece.kind === "same") { lines.push(piece.line); continue }
    if (!piece.original.length || !piece.copy.length) {
      lines.push(...piece.original, ...piece.copy)
      originalOnly += piece.original.length; copyOnly += piece.copy.length
      continue
    }
    clashes++
    if (mode === "both") lines.push(...conflictCallout(piece.original, piece.copy, labels))
    else if (mode === "newer") lines.push(...(newer === "copy" ? piece.copy : piece.original))
    else lines.push(...piece.original, ...piece.copy)
  }
  return { lines, clashes, originalOnly, copyOnly }
}

/** Monta o texto no formato do original (BOM, fim de linha e a linha final dele). */
function render(lines: string[], like: Doc): string {
  const text = lines.join(like.eol)
  return (like.bom ? BOM : "") + text + (like.finalNewline && lines.length ? like.eol : "")
}

const DEFAULT_LABELS = { original: "Original", copy: "Cópia" }

/**
 * Junta as duas versões: o que só um lado tem entra; um trecho mudado dos dois lados fica duas vezes, dentro de um aviso
 * `> [!conflito]` com o nome de cada lado. Nunca perde texto.
 */
export function mesclar(original: string, copy: string, options: { newer?: "original" | "copy"; labels?: { original: string; copy: string } } = {}): string {
  const a = parse(original), b = parse(copy)
  return render(mergeLines(a.lines, b.lines, "both", options.newer ?? "original", options.labels ?? DEFAULT_LABELS).lines, a)
}

/** Junta as duas versões como `mesclar`, mas no trecho mudado dos dois lados fica o da versão mais nova. */
export function mesclarMaisRecente(original: string, copy: string, newer: "original" | "copy"): string {
  const a = parse(original), b = parse(copy)
  return render(mergeLines(a.lines, b.lines, "newer", newer, DEFAULT_LABELS).lines, a)
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** Em qual tipo o conflito cai e o que o app sugere fazer. */
export function reviewConflict(path: string, facts: ConflictFacts): ConflictReview {
  const newer: "original" | "copy" = facts.originalTime === undefined || facts.copyTime > facts.originalTime ? "copy" : "original"
  if (!facts.originalExists) return { kind: "sem-original", suggestion: { keep: "copy" }, detail: "o original sumiu: a cópia vai para o lugar", newer: "copy" }
  const texts = facts.original !== undefined && facts.copy !== undefined && isTextFile(path)
  if (texts && normalizeForCompare(facts.original!) === normalizeForCompare(facts.copy!))
    return { kind: "iguais", suggestion: { keep: "original" }, detail: equalDetail(facts.original!, facts.copy!), newer }
  if (!texts || !isMergeable(path)) {
    const when = new Date(newer === "copy" ? facts.copyTime : facts.originalTime ?? facts.copyTime).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
    return { kind: "mais-nova", suggestion: { keep: newer }, detail: `fica a mais nova: ${newer === "copy" ? "a cópia" : "o original"} (${when})`, newer }
  }
  const a = parse(facts.original!), b = parse(facts.copy!)
  const merged = mergeLines(a.lines, b.lines, "union", newer, facts.labels ?? DEFAULT_LABELS)
  if (merged.clashes > 0)
    return { kind: "choque", detail: `precisa de você: ${merged.frontClash ? "propriedades diferentes" : plural(merged.clashes, "trecho mudado dos dois lados", "trechos mudados dos dois lados")}`, newer }
  if (merged.originalOnly === 0) return { kind: "contida", suggestion: { keep: "copy" }, detail: `a cópia tem tudo: +${plural(merged.copyOnly, "linha", "linhas")} da cópia`, newer }
  if (merged.copyOnly === 0) return { kind: "contida", suggestion: { keep: "original" }, detail: `o original tem tudo: +${plural(merged.originalOnly, "linha", "linhas")} do original`, newer }
  return { kind: "juntar", suggestion: { text: render(merged.lines, a) }, detail: `juntar: +${merged.originalOnly} do original, +${merged.copyOnly} da cópia`, newer }
}

/**
 * A resolução de um conflito para uma ação do lote. `review` é o resultado de `reviewConflict` com os mesmos fatos.
 * `undefined` só em “sugestões”, para os que precisam da pessoa.
 */
export function resolveConflict(action: BatchAction, facts: ConflictFacts, review: ConflictReview): ConflictResolution | undefined {
  if (!facts.originalExists || action === "copias") return { keep: "copy" }
  if (action === "sugestoes") return review.suggestion
  if (action === "mais-nova") return { keep: review.newer }
  // As duas formas de mesclar: o que não se mescla fica com a mais nova; o que já tem sugestão segura usa a sugestão.
  if (review.kind !== "choque") return review.suggestion ?? { keep: review.newer }
  const original = facts.original ?? "", copy = facts.copy ?? ""
  const text = action === "mesclar" ? mesclar(original, copy, { newer: review.newer, labels: facts.labels ?? DEFAULT_LABELS }) : mesclarMaisRecente(original, copy, review.newer)
  return { text }
}

/** Contagem por tipo, na ordem da tela. */
export function countKinds(reviews: Iterable<ConflictReview>): Record<ConflictKind, number> {
  const counts = Object.fromEntries(CONFLICT_KINDS.map((kind) => [kind, 0])) as Record<ConflictKind, number>
  for (const review of reviews) counts[review.kind]++
  return counts
}

/** O nome de origem de um arquivo da lixeira: `nome 2.md` (computador) e `2-nome.md` (navegador) podem ser `nome.md`. */
function trashOrigins(path: string): { name: string; n: number }[] {
  const name = path.slice(path.indexOf("/") + 1)
  const origins = [{ name, n: 0 }]
  const desktop = /^(.*) (\d+)(\.[^.]*)?$/.exec(name)
  if (desktop) origins.push({ name: desktop[1]! + (desktop[3] ?? ""), n: Number(desktop[2]) })
  const memory = /^(\d+)-(.+)$/.exec(name)
  if (memory) origins.push({ name: memory[2]!, n: Number(memory[1]) })
  return origins
}

/**
 * Onde cada arquivo mandado para a lixeira foi parar, comparando a lixeira antes e depois do lote (`vault.trash` não
 * devolve o caminho). Com nomes repetidos, vale a ordem de envio: o primeiro ficou com o menor número livre.
 */
export function matchTrashed(sent: readonly string[], before: Iterable<string>, after: Iterable<string>): Map<string, string> {
  const old = new Set(before)
  const byName = new Map<string, { path: string; n: number }[]>()
  for (const path of after) {
    if (old.has(path) || !path.startsWith(".trash/")) continue
    for (const origin of trashOrigins(path)) {
      const list = byName.get(origin.name) ?? []
      list.push({ path, n: origin.n })
      byName.set(origin.name, list)
    }
  }
  for (const list of byName.values()) list.sort((a, b) => a.n - b.n)
  const used = new Set<string>()
  const found = new Map<string, string>()
  for (const path of sent) {
    const match = byName.get(path.slice(path.lastIndexOf("/") + 1))?.find((candidate) => !used.has(candidate.path))
    if (match) { used.add(match.path); found.set(path, match.path) }
  }
  return found
}

type Change = { start: number; end: number; lines: string[] }

/** O que mudou de `base` para `other`: cada trecho trocado, pelas linhas da base que ele substitui. */
function changesFrom(base: string[], other: string[]): Change[] {
  const changes: Change[] = []
  if (!base.length || !other.length) return base.length || other.length ? [{ start: 0, end: base.length, lines: other }] : []
  // Linhas exatas: uma mudança só de espaços no fim (quebra de linha do Markdown) também conta.
  const diff = lineDiff(base.join("\n"), other.join("\n"))
  let i = 0, j = 0
  let current: Change | null = null
  for (const line of diff) {
    if (line.kind === "same") { current = null; i++; j++; continue }
    if (!current) changes.push(current = { start: i, end: i, lines: [] })
    if (line.kind === "removed") current.end = ++i
    else current.lines.push(other[j++]!)
  }
  return changes
}

const sameLines = (a: string[], b: string[]) => a.length === b.length && a.every((line, i) => line === b[i])
const overlaps = (a: Change, b: Change) => (a.start < b.end && b.start < a.end) || (a.start === b.start && (a.start === a.end || b.start === b.end))

/**
 * Mesclagem de três vias (1.11, C4): `base` é como a nota estava quando os dois aparelhos se falaram pela última vez.
 * O que cada lado mudou em lugares diferentes entra; a mesma mudança dos dois lados entra uma vez. Se os dois mudaram
 * o mesmo trecho de jeitos diferentes, `clean` é falso (fica a cópia de conflito, como antes). O texto sai no formato
 * de `ours` (BOM, fim de linha e linha final).
 */
export function mergeThreeWay(base: string, ours: string, theirs: string): { clean: true; text: string } | { clean: false } {
  const b = parse(base).lines, o = parse(ours), t = parse(theirs)
  const mine = changesFrom(b, o.lines), other = changesFrom(b, t.lines)
  const all = [...mine.map(change => ({ change, side: 0 })), ...other.map(change => ({ change, side: 1 }))]
    .sort((x, y) => x.change.start - y.change.start || x.change.end - y.change.end || x.side - y.side)
  const lines: string[] = []
  let at = 0
  for (let k = 0; k < all.length; k++) {
    const { change } = all[k]!
    const next = all[k + 1]
    if (next && overlaps(change, next.change)) {
      // A mesma troca feita nos dois aparelhos não é conflito; qualquer outra sobreposição é.
      if (change.start !== next.change.start || change.end !== next.change.end || !sameLines(change.lines, next.change.lines)) return { clean: false }
      k++
    }
    if (change.start < at) return { clean: false }
    lines.push(...b.slice(at, change.start), ...change.lines)
    at = change.end
  }
  lines.push(...b.slice(at))
  const { front } = splitFrontmatter(lines)
  if (front && repeatedKeys(front)) return { clean: false }
  return { clean: true, text: render(lines, o) }
}
