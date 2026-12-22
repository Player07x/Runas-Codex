import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { BookReviewDialog } from "./BookReviewDialog"
import { newBookText, readBook } from "../../core/books"
import { VaultIndex } from "../../core/vault-index"
import { VaultView, type VaultState } from "../../platform/VaultProvider"

vi.mock("../../platform/index", async () => ({ platform: (await import("../../platform/memory-platform")).createMemoryPlatform() }))

// Texto inventado para o teste (nada dos livros do cofre).
function render(files: Record<string, string>, bookPath: string) {
  const index = new VaultIndex(Object.entries(files).map(([p, text]) => ({ path: p, size: text.length, mtime: 1 })), files)
  const vault = { index, version: 1, info: { name: "Teste", path: "/teste", readOnly: false } } as unknown as VaultState
  const book = index.note(bookPath)!
  return renderToStaticMarkup(<VaultView value={vault}><BookReviewDialog book={book} items={readBook(index, book).items} locked={false} onClose={() => {}} onOpenChapter={() => {}} onOpenBook={() => {}} /></VaultView>)
}

describe("Revisar o livro: conferência (ADR 0041, fase 5)", () => {
  it("lista o que está quebrado por capítulo, com o botão que abre o capítulo", () => {
    const html = render({
      "Livros/Farol/Farol.md": newBookText("Farol", ["[[Capítulo 1]]", "[[Apagado]]"]),
      "Livros/Farol/Capítulo 1.md": "# A luz\n\nO faroleiro subiu até [[A Lanterna]].\n\n![[farol.png]]\n",
    }, "Livros/Farol/Farol.md")
    expect(html).toContain("3 coisas para conferir em 2 lugares")
    expect(html).toContain("Item do sumário sem nota: <code>[[Apagado]]</code>")
    expect(html).toContain("Link para uma nota que não existe: <code>[[A Lanterna]]</code>")
    expect(html).toContain("Imagem ou anexo que não está no cofre: <code>![[farol.png]]</code>")
    expect(html).toContain("Abrir o capítulo")
    expect(html).toContain("Abrir os metadados do livro")
  })

  it("um livro em ordem diz que não há nada quebrado", () => {
    const html = render({
      "Livros/Farol/Farol.md": newBookText("Farol", ["[[Capítulo 1]]"]),
      "Livros/Farol/Capítulo 1.md": "# A luz\n\nO farol acendeu às sete horas.\n",
    }, "Livros/Farol/Farol.md")
    expect(html).toContain("Nenhum link quebrado, imagem faltando ou título que não existe.")
  })
})
