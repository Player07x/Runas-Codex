import { describe, expect, it } from "vitest"
import { checkBook } from "./book-check"
import { readBook } from "./books"
import { VaultIndex } from "./vault-index"

const vault = (files: Record<string, string>) => new VaultIndex(Object.entries(files).map(([path, text]) => ({ path, size: text.length, mtime: 1 })), files)

describe("checkBook", () => {
  it("acha links quebrados, imagens faltando, títulos e itens do sumário sem nota", () => {
    const index = vault({
      "Livros/Guia/Guia.md": "---\ntipo: livro\nestrutura:\n  - \"[[Abertura]]\"\n  - \"[[Sumiu]]\"\n  - \"[[Mapa]]\"\n---\n",
      "Livros/Guia/Abertura.md": "---\nlocal: \"[[Lugar nenhum]]\"\n---\n# Abertura\n\nVeja [[Mapa]] e [[Torre]].\n\n![[torre.png]]\n\n![[Mapa#Rios]]\n",
      "Livros/Guia/Mapa.md": "# Mapa\n\n## Estradas\n\n[[Abertura]] e ![[mapa.png]].\n",
      "mapa.png": "",
    })
    const report = checkBook(index, readBook(index, index.note("Livros/Guia/Guia.md")!).items)
    expect(report.map((c) => [c.name, c.issues.map((i) => [i.kind, i.raw, i.line])])).toEqual([
      ["Sumário do livro", [["sumario", "[[Sumiu]]", 0]]],
      ["Abertura", [["link", "[[Torre]]", 6], ["imagem", "![[torre.png]]", 8], ["titulo", "![[Mapa#Rios]]", 10]]],
    ])
  })

  it("não acusa nada num livro em ordem, nem conta duas vezes o capítulo repetido", () => {
    const index = vault({
      "Livros/L/L.md": "---\ntipo: livro\nestrutura:\n  - \"[[A]]\"\n  - \"[[A]]\"\n---\n",
      "Livros/L/A.md": "# A\n\n[[#A]] e [[B]]\n",
      "Livros/L/B.md": "# B\n\n[[C|o C]]\n",
    })
    const items = readBook(index, index.note("Livros/L/L.md")!).items
    expect(checkBook(index, items)).toEqual([])
  })
})
