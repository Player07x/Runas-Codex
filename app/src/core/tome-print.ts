/**
 * PDF de um capítulo do Tome (ADR 0041, fase 5): cada tamanho de folha vira uma página nomeada do CSS (`@page`), e
 * cada folha pintada recebe o nome do seu tamanho. Assim um capítulo com uma seção em paisagem, ou com folhas de
 * tamanhos diferentes, sai no PDF com cada página do tamanho dela, e não tudo no tamanho da primeira.
 */

export interface SheetSize { width: number; height: number }

/** O px do CSS (96 por polegada), arredondado a centésimos: as folhas do Tome vêm de mm, com frações. */
const round = (value: number) => Math.round(value * 100) / 100

/** O nome da página do CSS para um tamanho de folha (só letras, números e hífen). */
export function sheetPageName({ width, height }: SheetSize): string {
  const part = (value: number) => String(round(value)).replace(".", "-")
  return `tome-${part(width)}x${part(height)}`
}

/**
 * As regras `@page` dos tamanhos usados, uma por tamanho, sem margem (a margem já está dentro da folha), e a que põe
 * cada folha (`data-tome-page`) na página do seu tamanho.
 */
export function sheetPageCss(sizes: Iterable<SheetSize>): string {
  const seen = new Map<string, SheetSize>()
  for (const size of sizes) {
    if (!(size.width > 0 && size.height > 0)) continue
    seen.set(sheetPageName(size), size)
  }
  // Sem páginas nomeadas (outro navegador), vale o tamanho da primeira folha para todas.
  const first = [...seen.values()][0]
  const fallback = first ? [`@page { size: ${round(first.width)}px ${round(first.height)}px; margin: 0; }`] : []
  return [...fallback, ...[...seen].flatMap(([name, { width, height }]) => [
    `@page ${name} { size: ${round(width)}px ${round(height)}px; margin: 0; }`,
    `.tome-print .tome-pagina[data-tome-page="${name}"] { page: ${name}; }`,
  ])].join("\n")
}

/** O tamanho de uma folha pintada, pelo estilo que o Tome pôs nela (`width` e `height` em px). */
export function sheetSizeOf(style: { width: string; height: string }): SheetSize | null {
  const width = Number.parseFloat(style.width), height = Number.parseFloat(style.height)
  return width > 0 && height > 0 ? { width, height } : null
}

/** O nome do arquivo do PDF do capítulo: o livro e o capítulo, sem os caracteres que os sistemas recusam. */
export function chapterPdfName(book: string, chapter: string): string {
  const clean = (text: string) => text.replace(/[\\/:*?"<>|]/g, "-").trim()
  return book && book !== chapter ? `${clean(book)} - ${clean(chapter)}` : clean(chapter)
}
