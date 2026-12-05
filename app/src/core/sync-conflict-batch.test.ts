import { describe, expect, it } from "vitest"
import { countKinds, matchTrashed, mergeThreeWay, mesclar, mesclarMaisRecente, normalizeForCompare, resolveConflict, reviewConflict, type ConflictFacts } from "./sync-conflict-batch"

const note = (original: string, copy: string, extra: Partial<ConflictFacts> = {}): ConflictFacts => ({ originalExists: true, originalTime: 2_000, copyTime: 1_000, original, copy, ...extra })

describe("classificar conflitos para o lote", () => {
  it("iguais de verdade: só fim de linha, espaços no fim, BOM ou linha final", () => {
    expect(reviewConflict("a.md", note("# A\nlinha\n", "# A\r\nlinha\r\n"))).toMatchObject({ kind: "iguais", suggestion: { keep: "original" }, detail: "iguais (fim de linha)" })
    expect(reviewConflict("a.md", note("x  \ny", "x\ny")).detail).toBe("iguais (espaços no fim)")
    expect(reviewConflict("a.md", note("﻿x", "x")).detail).toBe("iguais (BOM)")
    expect(reviewConflict("a.md", note("x\n\n", "x")).detail).toBe("iguais (linha final)")
    expect(normalizeForCompare("﻿a \r\nb\t\r\n\r\n")).toBe("a\nb")
  })

  it("uma versão contém a outra: fica a mais completa", () => {
    expect(reviewConflict("a.md", note("a\nb", "a\nb\nc\nd"))).toMatchObject({ kind: "contida", suggestion: { keep: "copy" }, detail: "a cópia tem tudo: +2 linhas da cópia" })
    expect(reviewConflict("a.md", note("a\nnovo\nb", "a\nb"))).toMatchObject({ kind: "contida", suggestion: { keep: "original" }, detail: "o original tem tudo: +1 linha do original" })
  })

  it("trechos diferentes mudaram: junta as duas sem repetir nada", () => {
    const review = reviewConflict("Notas/Sessão.md", note("# Sessão\nA\nlinha do PC\nB\nC", "# Sessão\nA\nB\nC\nlinha do celular\n"))
    expect(review.kind).toBe("juntar")
    expect(review.detail).toBe("juntar: +1 do original, +1 da cópia")
    expect(review.suggestion).toEqual({ text: "# Sessão\nA\nlinha do PC\nB\nC\nlinha do celular" })
  })

  it("imagens, PDFs, mesas e .json: fica a mais nova pela data", () => {
    expect(reviewConflict("Anexos/mapa.png", { originalExists: true, originalTime: 1_000, copyTime: 5_000 })).toMatchObject({ kind: "mais-nova", suggestion: { keep: "copy" }, newer: "copy" })
    expect(reviewConflict("Mesa.canvas", note('{"a":1}', '{"a":2}'))).toMatchObject({ kind: "mais-nova", suggestion: { keep: "original" } })
    // Um .json igual a menos do fim de linha é igual de verdade.
    expect(reviewConflict("dados.json", note('{"a":1}\n', '{"a":1}\r\n')).kind).toBe("iguais")
  })

  it("o original sumiu: a cópia vai para o lugar", () => {
    expect(reviewConflict("a.md", { originalExists: false, copyTime: 1, copy: "x" })).toMatchObject({ kind: "sem-original", suggestion: { keep: "copy" } })
  })

  it("os dois mudaram o mesmo trecho: precisa da pessoa", () => {
    const review = reviewConflict("a.md", note("a\nversão do PC\nb", "a\nversão do celular\nb"))
    expect(review).toMatchObject({ kind: "choque", detail: "precisa de você: 1 trecho mudado dos dois lados" })
    expect(review.suggestion).toBeUndefined()
  })

  it("propriedades diferentes no frontmatter são choque, e chave repetida na união também", () => {
    expect(reviewConflict("a.md", note("---\nstatus: feito\n---\nx", "---\nstatus: aberto\n---\nx")).detail).toBe("precisa de você: propriedades diferentes")
    // Cada lado tem a chave numa linha diferente: juntar repetiria `data:` e quebraria o YAML.
    expect(reviewConflict("a.md", note('---\ndata: "2026-12-01"\ntags: [a]\n---\nx', '---\ntags: [a]\ndata: "2026-12-02"\n---\nx')).kind).toBe("choque")
    // Uma propriedade nova num lado só se junta.
    expect(reviewConflict("a.md", note("---\na: 1\n---\ny\nx", "---\na: 1\nb: 2\n---\nx\nz")).suggestion).toEqual({ text: "---\na: 1\nb: 2\n---\ny\nx\nz" })
  })

  it("frontmatter quebrado num lado: compara o arquivo inteiro, sem juntar pedaços", () => {
    const original = "---\ndata: \"2026-10-24\"\ncor: red\n---\n"
    const broken = "---\ndata: \"2026-10-24\"\nLinha nova\ncor: red\n"
    expect(reviewConflict("a.md", note(original, broken)).detail).toBe("precisa de você: propriedades diferentes")
    expect(mesclarMaisRecente(original, broken, "original")).toBe(original)
    expect(mesclar(original, broken)).toContain("> [!conflito] O começo do arquivo era diferente em: Cópia\n> ```\n> ---\n> data:")
    // Um lado sem frontmatter e o outro com: o frontmatter novo entra inteiro, como acréscimo.
    expect(reviewConflict("a.md", note("texto", "---\na: 1\n---\ntexto")).suggestion).toEqual({ keep: "copy" })
  })

  it("conta por tipo", () => {
    const reviews = [note("a", "a\r\n"), note("a", "a\nb"), note("a\nx", "a\ny")].map((facts) => reviewConflict("n.md", facts))
    expect(countKinds(reviews)).toEqual({ iguais: 1, contida: 1, juntar: 0, "mais-nova": 0, "sem-original": 0, choque: 1 })
  })
})

describe("mesclar", () => {
  const labels = { original: "Original", copy: "Cópia do aparelho Celular" }

  it("deixa o trecho mudado dos dois lados duas vezes, num aviso [!conflito] com o nome do aparelho", () => {
    expect(mesclar("# T\nantes\nPC\ndepois\n", "# T\nantes\nCelular\n\nmais\ndepois\nfim\n", { labels })).toBe(
      "# T\nantes\n> [!conflito] Os dois aparelhos mudaram este trecho\n> **Original:**\n>\n> PC\n>\n> **Cópia do aparelho Celular:**\n>\n> Celular\n>\n> mais\ndepois\nfim\n",
    )
  })

  it("mantém o BOM e o fim de linha do original", () => {
    expect(mesclar("﻿a\r\nb\r\n", "a\nb\nc\n")).toBe("﻿a\r\nb\r\nc\r\n")
  })

  it("propriedades em choque: fica o frontmatter da mais nova e o outro vai num aviso logo abaixo", () => {
    const merged = mesclar("---\nstatus: feito\n---\ntexto", "---\nstatus: aberto\n---\ntexto", { newer: "copy", labels })
    expect(merged).toBe("---\nstatus: aberto\n---\n> [!conflito] As propriedades eram diferentes em: Original\n> ```yaml\n> status: feito\n> ```\n\ntexto")
  })

  it("com uma versão vazia, fica a outra", () => {
    expect(mesclar("", "a\nb")).toBe("a\nb")
    expect(mesclar("a\n", "")).toBe("a\n")
  })
})

describe("mesclarMaisRecente", () => {
  it("junta o que só um lado tem e, no trecho em choque, fica a versão mais nova", () => {
    expect(mesclarMaisRecente("a\nPC\nb\nsó no PC", "a\nCelular\nb", "copy")).toBe("a\nCelular\nb\nsó no PC")
    expect(mesclarMaisRecente("a\nPC\nb", "a\nCelular\nb\nsó no celular", "original")).toBe("a\nPC\nb\nsó no celular")
  })

  it("nas propriedades em choque fica o frontmatter da mais nova, sem aviso", () => {
    expect(mesclarMaisRecente("---\ns: 1\n---\nx", "---\ns: 2\n---\nx\ny", "original")).toBe("---\ns: 1\n---\nx\ny")
  })
})

describe("ações para todos", () => {
  const clash = note("a\nPC\nb", "a\nCelular\nb", { labels: { original: "Original", copy: "Cópia do aparelho Celular" } })
  const resolve = (action: Parameters<typeof resolveConflict>[0], path: string, facts: ConflictFacts) => resolveConflict(action, facts, reviewConflict(path, facts))

  it("sugestões deixam os choques para a pessoa", () => {
    expect(resolve("sugestoes", "a.md", clash)).toBeUndefined()
    expect(resolve("sugestoes", "a.md", note("a", "a\nb"))).toEqual({ keep: "copy" })
  })

  it("mesclar e usar a mais recente mesclando escrevem o texto juntado", () => {
    expect(resolve("mesclar", "a.md", clash)).toEqual({ text: expect.stringContaining("> [!conflito]") })
    expect(resolve("mais-recente-mesclando", "a.md", clash)).toEqual({ text: "a\nPC\nb" })
    expect(resolve("mais-recente-mesclando", "a.md", { ...clash, copyTime: 9_000 })).toEqual({ text: "a\nCelular\nb" })
  })

  it("nas duas formas de mesclar, o que não se mescla fica com a mais nova", () => {
    const image: ConflictFacts = { originalExists: true, originalTime: 1, copyTime: 2 }
    expect(resolve("mesclar", "m.png", image)).toEqual({ keep: "copy" })
    expect(resolve("mais-recente-mesclando", "m.png", image)).toEqual({ keep: "copy" })
  })

  it("ficar com a mais nova e com as cópias", () => {
    expect(resolve("mais-nova", "a.md", clash)).toEqual({ keep: "original" })
    expect(resolve("mais-nova", "a.md", { ...clash, copyTime: 9_000 })).toEqual({ keep: "copy" })
    expect(resolve("copias", "a.md", clash)).toEqual({ keep: "copy" })
    expect(resolve("mais-nova", "a.md", { originalExists: false, copyTime: 1, copy: "x" })).toEqual({ keep: "copy" })
  })
})

describe("onde os arquivos foram parar na lixeira", () => {
  it("acha pelo nome do computador (nome 1.md) e do navegador (1-nome.md), na ordem de envio", () => {
    const sent = ["Notas/Sessão 12.md", "Wikis/Sessão 12.md", "a/mapa.png", "b/mapa.png"]
    const before = [".trash/Sessão 12.md", ".trash/velho.md"]
    const after = [...before, ".trash/Sessão 12 1.md", ".trash/Sessão 12 2.md", ".trash/mapa.png", ".trash/1-mapa.png"]
    expect([...matchTrashed(sent, before, after)]).toEqual([
      ["Notas/Sessão 12.md", ".trash/Sessão 12 1.md"],
      ["Wikis/Sessão 12.md", ".trash/Sessão 12 2.md"],
      ["a/mapa.png", ".trash/mapa.png"],
      ["b/mapa.png", ".trash/1-mapa.png"],
    ])
  })
})

describe("desempenho", () => {
  it("classifica 500 notas de 400 linhas sem demorar", () => {
    const base = Array.from({ length: 400 }, (_, i) => `Linha ${i} da sessão, com algum texto para pesar.`)
    const start = performance.now()
    for (let n = 0; n < 500; n++) {
      const copy = [...base]; copy[n % 400] = `mudada no celular ${n}`
      const original = [...base]; original[(n + 200) % 400] = `mudada no PC ${n}`
      reviewConflict(`n${n}.md`, note(original.join("\n"), copy.join("\n")))
    }
    expect(performance.now() - start).toBeLessThan(5_000)
  })
})

describe("mesclagem de três vias", () => {
  const base = "# Sessão\n\nA\nB\nC\nD\n"

  it("junta mudanças em trechos diferentes, inclusive linhas apagadas de um lado", () => {
    expect(mergeThreeWay(base, "# Sessão\n\nA mudada no PC\nB\nC\nD\n", "# Sessão\n\nA\nB\nD\nE do celular\n")).toEqual({ clean: true, text: "# Sessão\n\nA mudada no PC\nB\nD\nE do celular\n" })
  })

  it("a mesma mudança dos dois lados entra uma vez", () => {
    expect(mergeThreeWay(base, "# Sessão\n\nA\nB2\nC\nD\n", "# Sessão\n\nA\nB2\nC\nD\nfim\n")).toEqual({ clean: true, text: "# Sessão\n\nA\nB2\nC\nD\nfim\n" })
  })

  it("o mesmo trecho mudado de jeitos diferentes não se junta", () => {
    expect(mergeThreeWay(base, "# Sessão\n\nA\nB do PC\nC\nD\n", "# Sessão\n\nA\nB do celular\nC\nD\n")).toEqual({ clean: false })
    // Duas linhas novas no mesmo lugar: a ordem é ambígua.
    expect(mergeThreeWay(base, `${base}x\n`, `${base}y\n`)).toEqual({ clean: false })
  })

  it("um lado sem mudança fica com o outro; o formato é o de ours", () => {
    expect(mergeThreeWay(base, base.replace(/\n/g, "\r\n"), base.replace("D", "D2"))).toEqual({ clean: true, text: base.replace("D", "D2").replace(/\n/g, "\r\n") })
    expect(mergeThreeWay("", "", "novo")).toEqual({ clean: true, text: "novo" })
  })

  it("uma mudança só de espaços no fim da linha (quebra do Markdown) não se perde", () => {
    expect(mergeThreeWay(base, base.replace("A\n", "A  \n"), base.replace("D", "D2"))).toEqual({ clean: true, text: base.replace("A\n", "A  \n").replace("D", "D2") })
  })

  it("propriedades: chaves diferentes se juntam; a mesma chave mudada nos dois lados não", () => {
    const front = "---\nstatus: aberto\ntags: [a]\n---\ntexto\n"
    expect(mergeThreeWay(front, front.replace("aberto", "feito"), front.replace("[a]", "[a, b]"))).toEqual({ clean: true, text: "---\nstatus: feito\ntags: [a, b]\n---\ntexto\n" })
    expect(mergeThreeWay(front, front.replace("aberto", "feito"), front.replace("aberto", "adiado"))).toEqual({ clean: false })
  })
})
