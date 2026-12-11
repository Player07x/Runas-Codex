import { fundirAuxiliares, idDoAuxiliar } from "@runas/tome"
import { isNotePath } from "./bases"

/**
 * A fusão dos auxiliares do Runas-Tome na sincronização (ADR 0041). O `.md` do capítulo se junta como qualquer nota;
 * o auxiliar (a formatação) se junta bloco por bloco sobre o `.md` já juntado, pela fusão do próprio Tome. Quando os
 * dois aparelhos mudaram a mesma coisa de jeitos diferentes, fica a deste aparelho, e o resto se soma.
 */

/** Cópias de conflito de notas não são capítulos: elas também têm a propriedade `tome`, copiada junto. */
const isConflictCopy = (path: string) => /\.sync-conflict-\d{8}-\d{6}-[^/]*$/.test(path)

/**
 * O texto do `.md` cuja propriedade `tome` é `id`. Procura primeiro entre `first` (os capítulos que mudaram nesta
 * rodada, os mais prováveis), depois no resto, em lotes, e para no primeiro que achar.
 */
export async function chapterText(id: string, first: readonly string[], rest: readonly string[], read: (paths: string[]) => Promise<Record<string, string>>): Promise<string | undefined> {
  const seen = new Set<string>()
  const candidates = [...first, ...rest].filter(path => isNotePath(path) && !isConflictCopy(path) && !seen.has(path) && (seen.add(path), true))
  for (let i = 0; i < candidates.length; i += 200) {
    const texts = await read(candidates.slice(i, i + 200))
    for (const path of candidates.slice(i, i + 200)) {
      const text = texts[path]
      // O frontmatter fica no começo: um teste barato antes de ler a propriedade.
      if (text !== undefined && text.includes("tome:") && idDoAuxiliar(text) === id) return text
    }
  }
  return undefined
}

/**
 * Junta dois auxiliares do mesmo capítulo. `md` é o `.md` do capítulo neste aparelho (já juntado, se ele também
 * estava em conflito); sem ele não há onde reancorar, e fica o auxiliar deste aparelho (o outro vai para a lixeira).
 */
export function mergeTomeAux(md: string | undefined, base: string | null, kept: string, other: string): string {
  if (kept === other || md === undefined) return kept
  return fundirAuxiliares(md, base, kept, other).aux
}
