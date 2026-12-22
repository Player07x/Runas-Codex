/**
 * Segredos do mestre de um capítulo, para o painel Wiki do Tome: cada callout `> [!segredo]` (ou `[!secret]`) do
 * texto, com o título dele e o título da seção onde está (para o Tome levar o cursor até lá). É o mesmo callout que o
 * Codex esconde na versão dos jogadores.
 */
export interface ChapterSecret {
  /** O título escrito no callout (`> [!segredo] O traidor`); vazio quando não tem. */
  title: string
  /** O texto do callout, sem os `>`, numa linha. */
  text: string
  /** O título da seção (`#`…`######`) acima do segredo; null antes do primeiro título. */
  heading: string | null
}

const SECRET_START = /^\s{0,3}>\s*\[!(?:segredo|secret)\][+-]?(?:\s+(.*))?$/i
const QUOTE_LINE = /^\s{0,3}>\s?(.*)$/
const HEADING = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/
const FENCE = /^\s{0,3}(```|~~~)/

export function chapterSecrets(md: string): ChapterSecret[] {
  const lines = md.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n")
  let start = 0
  // O frontmatter não é texto do capítulo.
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1)
    if (end > 0) start = end + 1
  }
  const found: ChapterSecret[] = []
  let heading: string | null = null
  let fence: string | null = null
  for (let i = start; i < lines.length; i++) {
    const line = lines[i]!
    const isFence = FENCE.exec(line)
    if (isFence) {
      if (!fence) fence = isFence[1]!
      else if (fence === isFence[1]) fence = null
      continue
    }
    if (fence) continue
    const title = HEADING.exec(line)
    if (title) { heading = title[1]!; continue }
    const secret = SECRET_START.exec(line)
    if (!secret) continue
    const body: string[] = []
    while (i + 1 < lines.length) {
      const next = QUOTE_LINE.exec(lines[i + 1]!)
      if (!next) break
      body.push(next[1]!.trim())
      i++
    }
    found.push({ title: (secret[1] ?? "").trim(), text: body.filter(Boolean).join(" "), heading })
  }
  return found
}
