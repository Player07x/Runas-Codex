import { splitLinkTarget } from "./link-preview"
import type { LinkRef } from "./parse"
import type { IndexedNote, VaultIndex } from "./vault-index"

/**
 * Links do cofre no Runas-Tome (Tome 0.10). Os nomes dos artigos da Wiki (e os apelidos deles) ficam sublinhados de
 * leve no capítulo e abrem a nota; os `[[links]]` que o texto já tem abrem pelo índice, como em Notas.
 */

/** A mesma chave do Tome para comparar nomes: sem diferença de maiúsculas e com os espaços juntados. */
export function nameKey(name: string): string {
  return name.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR")
}

/** Viram links automáticos os artigos da Wiki; o resto do cofre (diários, sessões) teria nomes comuns demais. */
const isLinkable = (note: IndexedNote) => note.path.startsWith("Wikis/")

export interface TomeLinkNames {
  /** Os nomes que o Tome sublinha. */
  names: string[]
  /** A nota de cada nome (pela chave de `nameKey`). */
  pathOf(name: string): string | undefined
}

/**
 * Os nomes dos artigos da Wiki e os apelidos deles, menos o próprio capítulo. Com dois artigos de mesmo nome, vale o
 * de caminho mais curto (o Tome liga o nome a um só).
 */
export function tomeLinkNames(notes: readonly IndexedNote[], chapterPath: string): TomeLinkNames {
  const byKey = new Map<string, { name: string; path: string }>()
  const sorted = notes.filter((note) => isLinkable(note) && note.path !== chapterPath).sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path, "pt-BR"))
  for (const note of sorted) {
    for (const name of [note.name, ...note.meta.aliases]) {
      const clean = name.normalize("NFC").replace(/\s+/g, " ").trim()
      const key = nameKey(clean)
      if (clean.length >= 3 && !byKey.has(key)) byKey.set(key, { name: clean, path: note.path })
    }
  }
  return { names: [...byKey.values()].map((entry) => entry.name), pathOf: (name) => byKey.get(nameKey(name))?.path }
}

/** A nota de um `[[link]]` do capítulo (o alvo como está no Markdown, com `#Título` se houver). */
export function resolveTomeLink(index: Pick<VaultIndex, "resolve">, target: string, from: string): { path: string; subpath?: string } | null {
  const { target: name, subpath } = splitLinkTarget(target)
  if (!name) return null
  const link: LinkRef = { kind: "wiki", embed: false, target: name, ...(subpath ? { subpath } : {}), start: 0, end: 0, raw: target, inFrontmatter: false }
  const dest = index.resolve(link, from).dest
  return dest ? { path: dest, ...(subpath ? { subpath } : {}) } : null
}
