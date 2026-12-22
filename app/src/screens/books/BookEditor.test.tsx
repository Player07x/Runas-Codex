import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { BookEditor } from "./BookEditor"
import { newBookText } from "../../core/books"
import { VaultIndex } from "../../core/vault-index"
import { VaultView, type VaultState } from "../../platform/VaultProvider"

// Os testes rodam sem navegador: a plataforma do app é a em memória.
vi.mock("../../platform/index", async () => ({ platform: (await import("../../platform/memory-platform")).createMemoryPlatform() }))

// Texto inventado para o teste (nada dos livros do cofre).
function render(files: Record<string, string>, bookPath: string) {
  const index = new VaultIndex(Object.entries(files).map(([p, text]) => ({ path: p, size: text.length, mtime: 1 })), files)
  const vault = { index, version: 1, info: { name: "Teste", path: "/teste", readOnly: false }, save: async () => undefined } as unknown as VaultState
  return renderToStaticMarkup(<VaultView value={vault}><BookEditor book={index.note(bookPath)!} /></VaultView>)
}

describe("Livros no Tome (fase 5, opção A)", () => {
  it("abre o primeiro capítulo no Tome, sem o editor de Markdown nem a prévia ao lado", () => {
    const html = render({
      "Livros/Farol/Farol.md": newBookText("Farol", ["[[Capítulo 1]]"]),
      "Livros/Farol/Capítulo 1.md": "---\ntipo: capitulo\n---\n# A luz\n\nO farol acendeu às sete horas.\n",
    }, "Livros/Farol/Farol.md")
    expect(html).toContain("Abrindo o capítulo…")
    expect(html).not.toContain("cm-content")
    expect(html).not.toContain("Prévia ao lado")
    expect(html).not.toContain("Máquina de escrever")
  })

  it("um capítulo de fora da pasta Livros, sem a propriedade tome, também abre no Tome", () => {
    const html = render({
      "Livros/Farol/Farol.md": newBookText("Farol", ["[[Notas/Solto]]"]),
      "Notas/Solto.md": "# Solto\n\nUm capítulo guardado em Notas.\n",
    }, "Livros/Farol/Farol.md")
    expect(html).toContain("Abrindo o capítulo…")
    expect(html).not.toContain("Esta nota não é um capítulo")
  })

  it("um livro sem capítulos mostra o sumário com Novo capítulo e as ações do livro", () => {
    const html = render({ "Livros/Vazio/Vazio.md": newBookText("Vazio") }, "Livros/Vazio/Vazio.md")
    expect(html).toContain("Novo capítulo")
    expect(html).toContain("Diagramar")
    expect(html).toContain('aria-label="Sumário do livro"')
  })
})
