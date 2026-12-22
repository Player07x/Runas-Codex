import { describe, expect, it } from "vitest"
import { chapterPdfName, sheetPageCss, sheetPageName, sheetSizeOf } from "./tome-print"

describe("PDF do capítulo do Tome: páginas nomeadas por tamanho", () => {
  it("dá um nome por tamanho e uma regra @page por tamanho usado", () => {
    const a4 = { width: 793.701, height: 1122.52 }, deitada = { width: 1122.52, height: 793.701 }
    expect(sheetPageName(a4)).toBe("tome-793-7x1122-52")
    expect(sheetPageName(deitada)).not.toBe(sheetPageName(a4))
    expect(sheetPageCss([a4, deitada, a4, { width: 0, height: 10 }]).split("\n")).toEqual([
      "@page { size: 793.7px 1122.52px; margin: 0; }",
      "@page tome-793-7x1122-52 { size: 793.7px 1122.52px; margin: 0; }",
      '.tome-print .tome-pagina[data-tome-page="tome-793-7x1122-52"] { page: tome-793-7x1122-52; }',
      "@page tome-1122-52x793-7 { size: 1122.52px 793.7px; margin: 0; }",
      '.tome-print .tome-pagina[data-tome-page="tome-1122-52x793-7"] { page: tome-1122-52x793-7; }',
    ])
  })

  it("lê o tamanho do estilo da folha e recusa o que não é tamanho", () => {
    expect(sheetSizeOf({ width: "616px", height: "1122.52px" })).toEqual({ width: 616, height: 1122.52 })
    expect(sheetSizeOf({ width: "", height: "10px" })).toBeNull()
  })

  it("o nome do arquivo junta o livro e o capítulo, sem barras", () => {
    expect(chapterPdfName("Guia", "A Cidade/Alta")).toBe("Guia - A Cidade-Alta")
    expect(chapterPdfName("Solto", "Solto")).toBe("Solto")
  })
})
