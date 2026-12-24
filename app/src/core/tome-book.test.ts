import { describe, expect, it } from "vitest"
import { resolveStyle } from "./book-style"
import { TomeInclusions, tomeBookStyle, tomeInclusion } from "./tome-book"
import { VaultIndex } from "./vault-index"

const index = (files: Record<string, string>) => new VaultIndex(Object.keys(files).map((path) => ({ path, size: 1, mtime: 1 })), files)

describe("Estilo do livro no Tome", () => {
  it("leva o modelo e o que o livro muda para o tema e o texto do Tome", () => {
    const estilo = tomeBookStyle(resolveStyle({ modelo: "romance", corpo_pt: 11, recuo: "todos" }), "A5")
    expect(estilo.tema).toMatchObject({ corpo: "Libre Baskerville", titulos: "Libre Baskerville", papel: "#fbf8f1", colunas: { n: 1 } })
    expect(estilo.tema?.pagina).toEqual({ tamanho: "A5", margens: { cima: 13, baixo: 13, interna: 13, externa: 13 } })
    expect(estilo.texto).toMatchObject({ corpoPt: 11, entrelinha: 1.6, alinhamento: "justificado", recuoEm: 1.5, espacamentoLinhas: 0 })
  })

  it("sem recuo, o Tome não recua; Leitura fácil alinha à esquerda", () => {
    expect(tomeBookStyle(resolveStyle({ modelo: "facil" })).texto).toMatchObject({ recuoEm: 0, alinhamento: "esquerda", hifenizar: false })
  })
})

describe("Inclusões no Tome", () => {
  const vault = index({
    "Livros/Forja/Cap 1.md": "# Cap 1\n\n![[Regras]]\n",
    "Wikis/Regras.md": "---\ntipo: regra\n---\n# Regras\n\nTexto geral.\n\n## Preço\n\nUma semana.\n\n## Outra\n\nFim.\n",
    "Notas/Diario.md": "Segredo do dia.\n",
  })
  const from = "Livros/Forja/Cap 1.md"

  it("dá a nota sem o frontmatter, ou só o trecho pedido", () => {
    expect(tomeInclusion(vault, from, "Regras", () => false)).toBe("# Regras\n\nTexto geral.\n\n## Preço\n\nUma semana.\n\n## Outra\n\nFim.\n")
    expect(tomeInclusion(vault, from, "Regras#Preço", () => false)?.trim()).toBe("## Preço\n\nUma semana.")
  })

  it("não mostra nota que não existe, o próprio capítulo nem notas pessoais bloqueadas", () => {
    expect(tomeInclusion(vault, from, "Sumida", () => false)).toBeNull()
    expect(tomeInclusion(vault, from, "Cap 1", () => false)).toBeNull()
    expect(tomeInclusion(vault, from, "Diario", () => true)).toBeNull()
    expect(tomeInclusion(vault, from, "Diario", () => false)).toBe("Segredo do dia.\n")
  })

  it("mantém a mesma função enquanto as notas mostradas não mudam", () => {
    const cache = new TomeInclusions()
    let texto = "A"
    const primeira = cache.resolver(from, () => texto)
    primeira("Regras")
    expect(cache.resolver(from, () => texto)).toBe(primeira)
    texto = "B"
    const segunda = cache.resolver(from, () => texto)
    expect(segunda).not.toBe(primeira)
    expect(segunda("Regras")).toBe("B")
    expect(cache.resolver("Outro.md", () => texto)).not.toBe(segunda)
  })
})
