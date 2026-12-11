import { describe, expect, it } from "vitest"
import { abrirPar, caminhoDoAuxiliar, gravarCapitulo, idDoAuxiliar, type DocumentoSalvo } from "@runas/tome"
import { createMemoryPlatform } from "../platform/memory-platform"
import { VaultIndex } from "./vault-index"
import { editorPair, isTomeChapter, openTomeChapter, saveTomeChapter, tomeIdOf, tomeIdUsedByOther, type TomeChapterVault } from "./tome-chapters"

// Texto inventado para o teste (nada dos livros do cofre).
const CAPITULO = "Livros/Exemplo/Capitulo 1.md"
const TEXTO = "---\ntitulo: Capítulo de teste\n---\n# Teste do Tome\n\nO farol acendeu às sete horas.\n"

/** O cofre em memória com o índice, como o `useVault()` grava: a nota com a versão do índice. */
async function cofre(files: Record<string, string>) {
  const platform = createMemoryPlatform()
  const index = new VaultIndex()
  for (const [path, text] of Object.entries(files)) index.set(await platform.writeText(path, text, null), text)
  const avisos: string[] = []
  const vault: TomeChapterVault = {
    noteText: (path) => index.note(path)?.text,
    async save(path, content) {
      index.set(await platform.writeText(path, content, index.entry(path)), content)
    },
    readTomeAux: (path) => platform.readTomeAux!(path),
    async writeTomeAux(path, content, expected) {
      const entry = await platform.writeTomeAux!(path, content, expected)
      avisos.push(path)
      return entry
    },
  }
  const disco = async (path: string) => (await platform.readTexts([path]))[path]
  return { platform, index, vault, avisos, disco }
}

/** O que o Tome faz entre abrir e salvar: edita o documento (um parágrafo novo, sublinhado) e monta o par. */
function editarESalvar(md: string, aux: string | null, idDeOutro?: (id: string) => boolean): DocumentoSalvo {
  const par = abrirPar(md, aux)
  const schema = par.doc.type.schema
  const novo = schema.nodes.paragrafo!.create(null, schema.text("A ponte rangeu com o vento.", [schema.marks.sublinhado!.create()]))
  const editado = par.doc.copy(par.doc.content.addToEnd(novo))
  const gravado = gravarCapitulo(editado, par, { idDeOutro })
  return { md: gravado.md, aux: gravado.aux, id: gravado.id, caminhoDoAuxiliar: gravado.caminhoDoAuxiliar }
}

const temSublinhado = (md: string, aux: string | null) => {
  let achou = false
  abrirPar(md, aux).doc.descendants((no) => { if (no.marks.some((m) => m.type.name === "sublinhado")) achou = true })
  return achou
}

describe("capítulos no Runas-Tome", () => {
  it("abre no Tome os .md de Livros e os que têm a propriedade tome", () => {
    expect(isTomeChapter({ path: CAPITULO, text: TEXTO })).toBe(true)
    expect(isTomeChapter({ path: "Notas/solta.md", text: "---\ntome: abc123\n---\nTexto." })).toBe(true)
    expect(isTomeChapter({ path: "Notas/solta.md", text: "Texto sem a propriedade." })).toBe(false)
    expect(isTomeChapter({ path: "Livros/Exemplo/mapa.png", text: "" })).toBe(false)
  })

  it("abre um capítulo sem auxiliar só com o .md", async () => {
    const { vault } = await cofre({ [CAPITULO]: TEXTO })
    expect(await openTomeChapter(vault, CAPITULO)).toEqual({ path: CAPITULO, md: TEXTO, aux: null, auxPath: null, auxEntry: null })
  })

  it("abre, edita e salva o par pelo cofre; ao abrir de novo, a formatação volta", async () => {
    const { vault, avisos, disco } = await cofre({ [CAPITULO]: TEXTO })
    const aberto = await openTomeChapter(vault, CAPITULO)
    const salvo = editarESalvar(aberto.md, aberto.aux)
    const depois = await saveTomeChapter(vault, aberto, salvo)

    // O `.md` ganhou a propriedade `tome` e o texto novo; o auxiliar foi para `.runas/tome/<id>.json`.
    expect(idDoAuxiliar((await disco(CAPITULO))!)).toBe(salvo.id)
    expect(await disco(CAPITULO)).toBe(salvo.md)
    expect(salvo.md).toContain("A ponte rangeu com o vento.")
    expect(salvo.caminhoDoAuxiliar).toBe(caminhoDoAuxiliar(salvo.id!))
    expect(await disco(salvo.caminhoDoAuxiliar!)).toBe(salvo.aux)
    // A gravação do auxiliar passou pelo cofre (o `useVault()` avisa a sincronização com esse caminho).
    expect(avisos).toEqual([salvo.caminhoDoAuxiliar])
    // A tela devolve ao Tome o mesmo par que ele entregou: o editor não reabre.
    expect({ md: depois.md, aux: depois.aux }).toEqual({ md: salvo.md, aux: salvo.aux })

    const reaberto = await openTomeChapter(vault, CAPITULO)
    expect(reaberto).toEqual(depois)
    expect(abrirPar(reaberto.md, reaberto.aux).reancorado).toBe(false)
    expect(temSublinhado(reaberto.md, reaberto.aux)).toBe(true)
    // Sem o auxiliar, o sublinhado (que o Markdown não tem) se perderia.
    expect(temSublinhado(reaberto.md, null)).toBe(false)
  })

  it("salva de novo sobre a versão lida do auxiliar e recusa se ele mudou fora", async () => {
    const { vault, platform, disco } = await cofre({ [CAPITULO]: TEXTO })
    const primeiro = await saveTomeChapter(vault, await openTomeChapter(vault, CAPITULO), editarESalvar(TEXTO, null))
    const segundo = await saveTomeChapter(vault, primeiro, editarESalvar(primeiro.md, primeiro.aux))
    expect(segundo.auxPath).toBe(primeiro.auxPath)
    expect(await disco(segundo.auxPath!)).toBe(segundo.aux)

    // A sincronização trouxe outro auxiliar enquanto o capítulo estava aberto: o texto salva, a formatação não.
    await platform.writeTomeAux!(segundo.auxPath!, segundo.aux!.replace("}", ', "outro": 1}'), segundo.auxEntry)
    const terceiro = editarESalvar(segundo.md, segundo.aux)
    await expect(saveTomeChapter(vault, segundo, terceiro)).rejects.toThrow("O texto foi salvo, mas a formatação não")
    expect(await disco(CAPITULO)).toBe(terceiro.md)
  })

  it("não grava nada se o .md mudou fora do Tome desde que abriu", async () => {
    const { vault, platform, index, disco } = await cofre({ [CAPITULO]: TEXTO })
    const aberto = await openTomeChapter(vault, CAPITULO)
    const fora = TEXTO + "\nParágrafo escrito no Obsidian.\n"
    index.set(await platform.writeText(CAPITULO, fora, index.entry(CAPITULO)), fora)
    const salvo = editarESalvar(aberto.md, aberto.aux)
    await expect(saveTomeChapter(vault, aberto, salvo)).rejects.toThrow("mudou fora do Tome")
    expect(await disco(CAPITULO)).toBe(fora)
    expect(await disco(salvo.caminhoDoAuxiliar!)).toBeUndefined()
  })

  it("dá um id novo à cópia de um capítulo, pelo índice do cofre", async () => {
    const { vault, index } = await cofre({ [CAPITULO]: TEXTO })
    const original = await saveTomeChapter(vault, await openTomeChapter(vault, CAPITULO), editarESalvar(TEXTO, null))
    // Copiado no gerenciador de arquivos: a cópia leva a propriedade `tome` junto.
    const COPIA = "Livros/Exemplo/Capitulo 1 copia.md"
    index.set({ path: COPIA, size: original.md.length, mtime: 1 }, original.md)
    const id = idDoAuxiliar(original.md)!
    expect(tomeIdUsedByOther(index.allNotes(), id, COPIA)).toBe(true)
    expect(tomeIdUsedByOther(index.allNotes(), id, CAPITULO)).toBe(true)
    expect(tomeIdUsedByOther([index.note(CAPITULO)!], id, CAPITULO)).toBe(false)
  })

  it("a cópia salva grava um auxiliar só dela e não toca no do original", async () => {
    const { vault, platform, index, disco } = await cofre({ [CAPITULO]: TEXTO })
    const original = await saveTomeChapter(vault, await openTomeChapter(vault, CAPITULO), editarESalvar(TEXTO, null))
    const COPIA = "Livros/Exemplo/Capitulo 1 copia.md"
    index.set(await platform.writeText(COPIA, original.md, null), original.md)
    const aberta = await openTomeChapter(vault, COPIA)
    expect(aberta.auxPath).toBe(original.auxPath)
    const salvo = editarESalvar(aberta.md, aberta.aux, (id) => tomeIdUsedByOther(index.allNotes(), id, COPIA))
    expect(salvo.caminhoDoAuxiliar).not.toBe(original.auxPath)
    const copia = await saveTomeChapter(vault, aberta, salvo)
    expect(await disco(copia.auxPath!)).toBe(salvo.aux)
    expect(await disco(original.auxPath!)).toBe(original.aux)
  })

  it("mantém o \\r\\n de um capítulo gravado no Windows e acha o auxiliar dele ao abrir de novo", async () => {
    const crlf = TEXTO.replace(/\n/g, "\r\n")
    const { vault, disco } = await cofre({ [CAPITULO]: crlf })
    const aberto = await openTomeChapter(vault, CAPITULO)
    // O Tome recebe o `.md` com `\n` (o dele não acha a propriedade `tome` num frontmatter com `\r\n`).
    expect(editorPair(aberto).md).toBe(TEXTO)
    const salvo = editarESalvar(editorPair(aberto).md, aberto.aux)
    const depois = await saveTomeChapter(vault, aberto, salvo)
    const md = (await disco(CAPITULO))!
    expect(md).toBe(salvo.md.replace(/\n/g, "\r\n"))
    expect(md.replace(/\r\n/g, "")).not.toContain("\n")
    expect(tomeIdOf({ path: CAPITULO, text: md })).toBe(salvo.id)
    expect(isTomeChapter({ path: "Notas/copia.md", text: md })).toBe(true)

    const reaberto = await openTomeChapter(vault, CAPITULO)
    expect(reaberto).toEqual(depois)
    expect(reaberto.aux).toBe(salvo.aux)
    expect(abrirPar(editorPair(reaberto).md, reaberto.aux).reancorado).toBe(false)
    expect(temSublinhado(editorPair(reaberto).md, reaberto.aux)).toBe(true)
    // Salvar de novo mantém o mesmo auxiliar (sem id novo a cada gravação).
    const outra = await saveTomeChapter(vault, reaberto, editarESalvar(editorPair(reaberto).md, reaberto.aux))
    expect(outra.auxPath).toBe(depois.auxPath)
  })

  it("recusa um caminho de auxiliar que não é o do id", async () => {
    const { vault } = await cofre({ [CAPITULO]: TEXTO })
    const aberto = await openTomeChapter(vault, CAPITULO)
    const salvo = editarESalvar(aberto.md, aberto.aux)
    await expect(saveTomeChapter(vault, aberto, { ...salvo, caminhoDoAuxiliar: ".runas/mesas/x/mesa.json" })).rejects.toThrow("Caminho inválido")
    await expect(saveTomeChapter(vault, aberto, { md: salvo.md, aux: salvo.aux })).rejects.toThrow("não entregou o auxiliar")
  })
})
