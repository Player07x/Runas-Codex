import { describe, expect, it } from "vitest"
import { strFromU8, unzipSync } from "fflate"
import { exportarDocx } from "@runas/tome"
import { bookExportName, bookPrintDefaults, docxChapters, docxImages, readBookChapters } from "./tome-export"
import { VaultIndex } from "./vault-index"

// Um PNG de 2×3 px (só o cabeçalho e o IHDR bastam para o tamanho).
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 3, 8, 2, 0, 0, 0, 0, 0, 0, 0])
const bookPath = "Livros/Farol/Farol.md"
function fixture(extra: Record<string, string> = {}) {
  const files: Record<string, string> = {
    [bookPath]: '---\ntipo: livro\nestrutura: ["[[Abertura]]", "[[Sumido]]", "[[Fim]]"]\n---\n',
    "Livros/Farol/Abertura.md": "# Abertura\n\nO farol acendeu. ![[Anexos/farol.png]]\n",
    "Livros/Farol/Fim.md": "# Fim\n\nA maré voltou. ![[farol.png]] ![[Anexos/mapa.webp]]\n",
    "Anexos/farol.png": "", "Anexos/mapa.webp": "",
    ...extra,
  }
  const index = new VaultIndex(Object.entries(files).map(([path, text]) => ({ path, size: text.length, mtime: 1 })), files)
  const reader = { noteText: (p: string) => index.note(p)?.text, readTomeAux: async () => null }
  return { index, book: index.note(bookPath)!, reader }
}

describe("Exportar o livro pelo Tome", () => {
  it("lê os capítulos na ordem da estrutura, sem os links quebrados", async () => {
    const { index, book, reader } = fixture()
    const chapters = await readBookChapters(index, book, reader)
    expect(chapters.map((c) => [c.path, c.name])).toEqual([["Livros/Farol/Abertura.md", "Abertura"], ["Livros/Farol/Fim.md", "Fim"]])
    expect(docxChapters(chapters)[1]).toEqual({ md: chapters[1]!.md, aux: null, titulo: "Fim" })
  })

  it("um livro sem capítulos não exporta", async () => {
    const { index, reader } = fixture({ "Livros/Vazio/Vazio.md": "---\ntipo: livro\nestrutura: []\n---\n" })
    await expect(readBookChapters(index, index.note("Livros/Vazio/Vazio.md")!, reader)).rejects.toThrow("ainda não tem capítulos")
  })

  it("lê cada imagem uma vez para o Word e deixa de fora as que o Word não abre", async () => {
    const { index, book, reader } = fixture()
    const chapters = await readBookChapters(index, book, reader)
    const read: string[] = []
    const imagem = await docxImages(index, chapters, async (p) => { read.push(p); return png })
    expect(read).toEqual(["Anexos/farol.png"])
    expect(imagem("Anexos/farol.png")).toMatchObject({ tipo: "png", largura: 2, altura: 3 })
    expect(imagem("farol.png")).toMatchObject({ tipo: "png" })
    expect(imagem("Anexos/mapa.webp")).toBeNull()
    expect(imagem("nada.png")).toBeNull()
    // O livro sai no Word com os dois capítulos e a imagem dentro do pacote.
    const parts = unzipSync(exportarDocx(docxChapters(chapters), { titulo: book.name, imagem }))
    expect(strFromU8(parts["word/document.xml"]!)).toContain("A maré voltou.")
    expect(Object.keys(parts).some((p) => p.startsWith("word/media/"))).toBe(true)
  })

  it("começa na gráfica quando o Estilo do livro já tem sangria ou marcas de corte", () => {
    const { book } = fixture()
    expect(bookPrintDefaults(book)).toEqual({ perfil: "tela", sangria: 3, marcas: true })
    book.meta.frontmatter!.data!.sangria_mm = 5
    expect(bookPrintDefaults(book)).toEqual({ perfil: "grafica", sangria: 5, marcas: false })
    book.meta.frontmatter!.data!.marcas_corte = true
    expect(bookPrintDefaults(book)).toEqual({ perfil: "grafica", sangria: 5, marcas: true })
  })

  it("dá ao arquivo o nome do livro, sem os caracteres que os sistemas recusam", () => {
    expect(bookExportName("Guia: o Farol / parte 1")).toBe("Guia- o Farol - parte 1")
    expect(bookExportName("  ")).toBe("Livro")
  })
})
