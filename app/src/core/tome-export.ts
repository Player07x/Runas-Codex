import { dimensoesDaImagem, type CapituloParaExportar, type ImagemParaExportar, type OpcoesImpressao } from "@runas/tome"
import { readBook } from "./books"
import { printOptions } from "./books-finish"
import { editorPair, openTomeChapter, type TomeChapterVault } from "./tome-chapters"
import { chapterImagePaths, tomeImagePath } from "./tome-images"
import type { IndexedNote, VaultIndex } from "./vault-index"

/**
 * O livro inteiro exportado pelo Runas-Tome (ADR 0041, fase 6): o Word (`exportarDocx`) e o PDF (`LivroImpresso`),
 * com os capítulos como o Tome os abre (o `.md` e o auxiliar) e o Estilo do livro por baixo. O Diagramar continua com
 * os outros formatos e com a versão dos jogadores.
 */

/** Um capítulo lido para exportar: o caminho (as imagens e as inclusões se resolvem a partir dele) e o par. */
export interface BookChapterForExport { path: string; name: string; md: string; aux: string | null }

/** Os capítulos do livro, na ordem da estrutura: só as notas Markdown que existem (links quebrados ficam de fora). */
export async function readBookChapters(index: VaultIndex, book: IndexedNote, reader: Pick<TomeChapterVault, "noteText" | "readTomeAux">): Promise<BookChapterForExport[]> {
  const structure = readBook(index, book)
  if (structure.error) throw new Error(structure.error)
  const notes = structure.items.flatMap((item) => item.note && /\.md$/i.test(item.note.path) ? [item.note] : [])
  if (!notes.length) throw new Error("O livro ainda não tem capítulos.")
  const chapters: BookChapterForExport[] = []
  for (const note of notes) {
    const pair = editorPair(await openTomeChapter(reader, note.path))
    chapters.push({ path: note.path, name: note.name, md: pair.md, aux: pair.aux })
  }
  return chapters
}

/** Os capítulos como o `exportarDocx` os recebe: o nome do capítulo vai para o cabeçalho (`{capitulo}`). */
export const docxChapters = (chapters: readonly BookChapterForExport[]): CapituloParaExportar[] =>
  chapters.map((c) => ({ md: c.md, aux: c.aux, titulo: c.name }))

const DOCX_TYPES: Record<string, ImagemParaExportar["tipo"]> = { png: "png", jpg: "jpeg", jpeg: "jpeg", gif: "gif" }

/**
 * As imagens do Word: o `exportarDocx` pede cada uma na hora, sem esperar, então os arquivos são lidos antes. O `src`
 * se resolve a partir do primeiro capítulo que acha a imagem (como o Obsidian, pelo nome em qualquer pasta). Ficam de
 * fora os tipos que o Word não abre aqui (WebP, AVIF, SVG) e os arquivos que não deram para ler.
 */
export async function docxImages(index: Pick<VaultIndex, "resolve">, chapters: readonly BookChapterForExport[], readBinary: (path: string) => Promise<Uint8Array>): Promise<(src: string) => ImagemParaExportar | null> {
  const files = new Map<string, ImagemParaExportar | null>()
  for (const chapter of chapters) {
    for (const path of chapterImagePaths(index, chapter.md, chapter.path)) {
      if (files.has(path)) continue
      const tipo = DOCX_TYPES[path.split(".").pop()!.toLowerCase()]
      const dados = tipo ? await readBinary(path).catch(() => null) : null
      const size = dados && dimensoesDaImagem(dados)
      files.set(path, tipo && dados && size ? { dados, tipo, ...size } : null)
    }
  }
  return (src) => {
    for (const chapter of chapters) {
      const path = tomeImagePath(index, src, chapter.path)
      if (path && files.has(path)) return files.get(path) ?? null
    }
    return null
  }
}

/**
 * O que a janela de exportar mostra marcado no começo: o livro que já tem sangria ou marcas de corte no Estilo do livro
 * (as do Diagramar) começa na gráfica com elas; os outros, na tela, com 3 mm e marcas se a pessoa trocar.
 */
export function bookPrintDefaults(book: IndexedNote): OpcoesImpressao {
  const options = printOptions(book)
  if (options.bleed > 0 || options.crop) return { perfil: "grafica", sangria: options.bleed, marcas: options.crop }
  return { perfil: "tela", sangria: 3, marcas: true }
}

/** O nome do arquivo exportado: o do livro, sem os caracteres que os sistemas recusam. */
export const bookExportName = (name: string) => name.replace(/[\\/:*?"<>|]/g, "-").trim() || "Livro"
