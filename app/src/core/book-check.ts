import type { BookItem } from "./books"
import type { ResolvedLink, VaultIndex } from "./vault-index"

/** O que a conferência do livro acha num capítulo (ADR 0041, fase 5). */
export type BookCheckKind = "sumario" | "link" | "imagem" | "inclusao" | "titulo" | "ambiguo"

export interface BookCheckIssue {
  kind: BookCheckKind
  /** O link como está no texto (`[[Nome]]`, `![[mapa.png]]`). */
  raw: string
  /** Linha no `.md`, começando em 1; 0 para o próprio sumário. */
  line: number
}

export interface BookCheckChapter {
  /** Caminho do capítulo; vazio para o item do sumário que não achou nota. */
  path: string
  name: string
  issues: BookCheckIssue[]
}

export const CHECK_LABELS: Record<BookCheckKind, string> = {
  sumario: "Item do sumário sem nota",
  link: "Link para uma nota que não existe",
  imagem: "Imagem ou anexo que não está no cofre",
  inclusao: "Inclusão de uma nota que não existe",
  titulo: "Título ou bloco que não existe na nota",
  ambiguo: "Mais de uma nota com esse nome",
}

const ATTACHMENT = /\.(png|jpe?g|gif|webp|avif|svg|bmp|mp3|wav|ogg|m4a|flac|opus|3gp|mp4|webm|ogv|mov|mkv|pdf)$/i

function kindOf(resolved: ResolvedLink): BookCheckKind | null {
  const { link } = resolved
  if (!link.target) return resolved.subpathMissing ? "titulo" : null
  if (!resolved.dest) return link.embed ? (ATTACHMENT.test(link.target) ? "imagem" : "inclusao") : "link"
  if (resolved.subpathMissing) return "titulo"
  if (resolved.ambiguous) return "ambiguo"
  return null
}

/**
 * Confere o livro: itens do sumário que não acham a nota e, em cada capítulo, links quebrados, imagens que não estão
 * no cofre, inclusões e títulos que não existem e nomes que valem para mais de uma nota. Só lê; não muda nada.
 */
export function checkBook(index: Pick<VaultIndex, "outgoing">, items: BookItem[]): BookCheckChapter[] {
  const out: BookCheckChapter[] = []
  const missing = items.filter((item) => !item.note)
  if (missing.length) out.push({ path: "", name: "Sumário do livro", issues: missing.map((item) => ({ kind: "sumario", raw: item.link, line: 0 })) })
  const seen = new Set<string>()
  for (const item of items) {
    const note = item.note
    if (!note || seen.has(note.path)) continue
    seen.add(note.path)
    const issues: BookCheckIssue[] = []
    for (const resolved of index.outgoing(note.path)) {
      // As propriedades não vão para a página.
      if (resolved.link.inFrontmatter) continue
      const kind = kindOf(resolved)
      if (kind) issues.push({ kind, raw: resolved.link.raw, line: note.text.slice(0, resolved.link.start).split("\n").length })
    }
    if (issues.length) out.push({ path: note.path, name: note.name, issues })
  }
  return out
}
