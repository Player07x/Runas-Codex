import type { EstiloDoLivro } from "@runas/tome"
import { LEADING, type BookStyle } from "./book-style"
import { BOOK_SIZES, type BookSize } from "./books-preview"
import { noteBody, extractSection } from "./sections"
import { resolveTomeLink } from "./tome-links"
import type { VaultIndex } from "./vault-index"

/**
 * O Estilo do livro (ADR 0033) no Runas-Tome (ADR 0041, fase 5): o modelo e o que o livro muda viram o tema e o texto
 * que os capítulos usam enquanto não escolhem os seus. O capítulo guarda só o que muda por cima (no auxiliar).
 */
export function tomeBookStyle(style: BookStyle, size: BookSize = "A4"): EstiloDoLivro {
  const page = BOOK_SIZES[size]
  const margin = page.margin
  return {
    tema: {
      corpo: style.textFont, titulos: style.titleFont, texto: style.ink, papel: style.paper, colunas: { n: style.columns },
      pagina: { tamanho: size, margens: { cima: margin, baixo: margin, interna: margin, externa: margin } },
    },
    texto: {
      corpoPt: style.sizePt, entrelinha: LEADING[style.leading], alinhamento: style.justify ? "justificado" : "esquerda",
      recuoEm: style.indent === "nenhum" ? 0 : style.indentEm, espacamentoLinhas: style.paragraphGap,
      hifenizar: style.hyphenate, tabelaLarguraToda: style.tables === "largura-toda",
    },
  }
}

/**
 * O texto que uma inclusão (`![[Nota]]`, `![[Nota#Título]]`, `![[Nota#^bloco]]`) mostra no Tome: a nota pelo índice,
 * sem o frontmatter, e o trecho com as regras do Obsidian (`core/sections.ts`). Null quando não há o que mostrar: a
 * nota não existe, não é uma nota (um anexo), é o próprio capítulo ou está no espaço pessoal bloqueado por PIN.
 */
export function tomeInclusion(index: Pick<VaultIndex, "resolve" | "note">, from: string, target: string, locked: () => boolean): string | null {
  const found = resolveTomeLink(index, target, from)
  if (!found || found.path === from || !/\.md$/i.test(found.path)) return null
  if (found.path.startsWith("Notas/") && locked()) return null
  const note = index.note(found.path)
  return note ? extractSection(noteBody(note.text), found.subpath) : null
}

/**
 * A função que o Tome recebe para as inclusões. O Tome compõe de novo quando a função troca; para não recompor a cada
 * gravação do cofre, a anterior continua valendo enquanto as notas que ela já mostrou dão o mesmo texto.
 */
export class TomeInclusions {
  private shown = new Map<string, string | null>()
  private current: ((target: string) => string | null) | null = null
  private key = ""

  resolver(key: string, read: (target: string) => string | null): (target: string) => string | null {
    if (this.current && this.key === key && [...this.shown].every(([target, md]) => read(target) === md)) {
      this.read = read
      return this.current
    }
    this.key = key
    this.read = read
    const shown = new Map<string, string | null>()
    this.shown = shown
    this.current = (target) => { const md = this.read(target); shown.set(target, md); return md }
    return this.current
  }

  private read: (target: string) => string | null = () => null
}
