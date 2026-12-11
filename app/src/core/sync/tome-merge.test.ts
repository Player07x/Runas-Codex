import { abrirPar, gravarCapitulo } from "@runas/tome"
import { describe, expect, it } from "vitest"
import { memoryBaseStore } from "./bases"
import { SyncEngine, type PullResult, type SyncVault } from "./engine"
import { conflictCopyAllowed, conflictPath, isTomeAuxPath, syncPathStatus, tomeAuxId } from "./paths"
import { directVault, MemorySyncStore, memoryVault, type MemorySyncVault } from "./test-helpers"
import { chapterText, mergeTomeAux } from "./tome-merge"
import type { DeviceId } from "./types"

const A = "a".repeat(64), B = "b".repeat(64)

type Par = ReturnType<typeof abrirPar>
type Bloco = Par["doc"]

/** Abre o capítulo, muda os parágrafos de cima e grava como o Codex gravaria: o `.md` e o auxiliar. */
function editar(md: string, aux: string | null, f: (bloco: Bloco, texto: string) => Bloco) {
  const par = abrirPar(md, aux)
  let doc = par.doc
  doc.forEach((bloco, _, i) => { const novo = f(bloco, bloco.textContent); if (novo !== bloco) doc = doc.copy(doc.content.replaceChild(i, novo)) })
  return gravarCapitulo(doc, par)
}
const comAttrs = (bloco: Bloco, attrs: Record<string, unknown>) => bloco.type.create({ ...bloco.attrs, ...attrs }, bloco.content, bloco.marks)
const formatar = (inicio: string, attrs: Record<string, unknown>) => (b: Bloco, t: string) => (t.startsWith(inicio) ? comAttrs(b, attrs) : b)
const atributos = (md: string, aux: string | undefined, inicio: string) => {
  let attrs: Record<string, unknown> = {}
  abrirPar(md, aux).doc.forEach(b => { if (b.textContent.startsWith(inicio)) attrs = b.attrs })
  return attrs
}

const CAPITULO = "# A Forja\n\nO escudo de bronze brilha na forja.\n\nO martelo dorme no frio.\n\nA bigorna espera o ferreiro.\n"
const MD = "Livros/Valknut/3. A Forja.md"

async function setup(options: { merge?: Record<DeviceId, boolean> } = {}) {
  const network = new Map<DeviceId, MemorySyncVault>()
  let time = Date.UTC(2026, 11, 10, 12)
  const clock = () => (time += 1000)
  const devices = await Promise.all([A, B].map(async id => {
    const vault = memoryVault(id, network, clock), bases = memoryBaseStore()
    const shell: SyncVault = directVault(vault)
    // O celular de hoje não lê nem grava texto pela sincronização: lá não há fusão.
    if (options.merge?.[id] === false) { delete shell.readTexts; delete shell.writeText }
    const engine = await SyncEngine.open(id, shell, new MemorySyncStore(), { includeWorlds: true, now: () => time, newId: () => `indice-${id[0]}-${time}`, bases })
    vault.onChange = () => engine.markDirty()
    return { id, vault, engine }
  }))
  return devices
}
type Device = Awaited<ReturnType<typeof setup>>[number]
const done = (result: PullResult) => { if (result.status !== "done") throw new Error("rodada pausada"); return result }
async function sync(x: Device, y: Device) {
  done(await x.engine.pull(y.engine.asPeer()))
  done(await y.engine.pull(x.engine.asPeer()))
}
const copiesOf = (d: Device) => [...d.vault.files.keys()].filter(path => path.includes(".sync-conflict-"))

/** Um capítulo já gravado pelo Tome nos dois aparelhos, sincronizado. */
async function capitulo(options?: Parameters<typeof setup>[0]) {
  const [a, b] = await setup(options)
  const g = editar(CAPITULO, null, b => b)
  a.vault.write(MD, g.md)
  a.vault.write(g.caminhoDoAuxiliar, g.aux)
  await sync(a, b)
  return { a, b, g }
}

describe("os caminhos dos auxiliares do Tome", () => {
  it("o auxiliar viaja sempre, com ou sem as mesas; o resto de .runas/tome fica", () => {
    expect(syncPathStatus(".runas/tome/7f3c9a.json", false)).toEqual({ kind: "sync", path: ".runas/tome/7f3c9a.json" })
    for (const path of [".runas/tome/sub/x.json", ".runas/tome/x.txt", ".runas/tome/ação.json", ".runas/tome/.x.json", ".runas/tome.json", ".runas/config.json"])
      expect(syncPathStatus(path, true).kind, path).toBe("skip")
  })

  it("a cópia de conflito do auxiliar tem o mesmo id, e só existe onde o motor funde", () => {
    const copia = conflictPath(".runas/tome/7f3c9a.json", Date.UTC(2026, 11, 10, 10, 9, 8), A)
    expect(copia).toBe(".runas/tome/7f3c9a.sync-conflict-20261210-100908-AAAAAAA.json")
    expect(syncPathStatus(copia, true).kind).toBe("sync")
    expect(isTomeAuxPath(copia)).toBe(false)
    expect(tomeAuxId(copia)).toBe("7f3c9a")
    expect(tomeAuxId(".runas/tome/7f3c9a.json")).toBe("7f3c9a")
    expect(conflictCopyAllowed(".runas/tome/7f3c9a.json")).toBe(false)
    expect(conflictCopyAllowed(".runas/tome/7f3c9a.json", true)).toBe(true)
    expect(conflictCopyAllowed("Notas/x.md")).toBe(true)
  })

  it("acha o .md do capítulo pela propriedade tome, sem confundir com a cópia de conflito", async () => {
    const g = editar(CAPITULO, null, b => b)
    const files: Record<string, string> = { "Notas/a.md": "# Nada\n", "Livros/x.sync-conflict-20261210-100908-AAAAAAA.md": g.md.replace("# A Forja", "# Cópia"), [MD]: g.md }
    const read = async (paths: string[]) => Object.fromEntries(paths.filter(p => p in files).map(p => [p, files[p]!]))
    expect(await chapterText(g.id, [], Object.keys(files), read)).toBe(g.md)
    expect(await chapterText("outro", [], Object.keys(files), read)).toBeUndefined()
    expect(mergeTomeAux(undefined, null, "nosso", "deles")).toBe("nosso")
  })
})

describe("sincronizar capítulos do Tome", () => {
  it("o auxiliar chega ao outro aparelho junto com o .md", async () => {
    const { b, g } = await capitulo()
    expect(b.vault.text(MD)).toBe(g.md)
    expect(b.vault.text(g.caminhoDoAuxiliar)).toBe(g.aux)
  })

  it("formatado nos dois aparelhos, em parágrafos diferentes: as duas formatações ficam, sem cópia", async () => {
    const { a, b, g } = await capitulo()
    const nosso = editar(g.md, g.aux, formatar("O escudo", { estilo: "Abertura" }))
    const deles = editar(g.md, g.aux, formatar("A bigorna", { alinhamento: "centro" }))
    a.vault.write(g.caminhoDoAuxiliar, nosso.aux)
    b.vault.write(g.caminhoDoAuxiliar, deles.aux)
    await sync(a, b)
    await sync(a, b)
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    expect(copiesOf(a)).toEqual([])
    const aux = a.vault.text(g.caminhoDoAuxiliar)
    expect(atributos(g.md, aux, "O escudo").estilo).toBe("Abertura")
    expect(atributos(g.md, aux, "A bigorna").alinhamento).toBe("centro")
  })

  it("texto mudado num aparelho e formatação no outro: o .md e o auxiliar se juntam", async () => {
    const { a, b, g } = await capitulo()
    // aqui: um parágrafo novo no fim, escrito no Tome (o .md e o auxiliar mudam)
    const nosso = editar(g.md.replace("A bigorna espera o ferreiro.\n", "A bigorna espera o ferreiro.\n\nO fole respira devagar.\n"), g.aux, formatar("O martelo", { estilo: "Citação" }))
    // lá: o primeiro parágrafo formatado
    const deles = editar(g.md, g.aux, formatar("O escudo", { estilo: "Abertura" }))
    a.vault.write(MD, nosso.md)
    a.vault.write(g.caminhoDoAuxiliar, nosso.aux)
    b.vault.write(g.caminhoDoAuxiliar, deles.aux)
    await sync(a, b)
    await sync(a, b)
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    expect(copiesOf(a)).toEqual([])
    const md = a.vault.text(MD)!, aux = a.vault.text(g.caminhoDoAuxiliar)
    expect(md).toContain("O fole respira devagar.")
    expect(atributos(md, aux, "O escudo").estilo).toBe("Abertura")
    expect(atributos(md, aux, "O martelo").estilo).toBe("Citação")
    expect(abrirPar(md, aux).perdas).toEqual([])
  })

  it("os dois mudaram a mesma formatação: fica a da versão que ganha o conflito, e o resto se soma", async () => {
    const { a, b, g } = await capitulo()
    a.vault.write(g.caminhoDoAuxiliar, editar(g.md, g.aux, formatar("O escudo", { estilo: "Regra" })).aux)
    b.vault.write(g.caminhoDoAuxiliar, editar(g.md, g.aux, (x, t) => formatar("A bigorna", { alinhamento: "direita" })(formatar("O escudo", { estilo: "Aviso" })(x, t), t)).aux)
    await sync(a, b)
    await sync(a, b)
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    expect(copiesOf(a)).toEqual([])
    const aux = a.vault.text(g.caminhoDoAuxiliar)
    // como nas notas, ganha a versão gravada por último (a de `b`); a outra mudança dela se soma do mesmo jeito
    expect(atributos(g.md, aux, "O escudo").estilo).toBe("Aviso")
    expect(atributos(g.md, aux, "A bigorna").alinhamento).toBe("direita")
  })

  it("onde o cofre não grava texto pela sincronização (o celular), quem perde vai para a lixeira, sem cópia", async () => {
    const { a, b, g } = await capitulo({ merge: { [B]: false } })
    a.vault.write(g.caminhoDoAuxiliar, editar(g.md, g.aux, formatar("O escudo", { estilo: "Abertura" })).aux)
    b.vault.write(g.caminhoDoAuxiliar, editar(g.md, g.aux, formatar("A bigorna", { alinhamento: "centro" })).aux)
    // o celular puxa primeiro: não há fusão, e a versão que perde vai para a lixeira dele
    done(await b.engine.pull(a.engine.asPeer()))
    done(await a.engine.pull(b.engine.asPeer()))
    done(await b.engine.pull(a.engine.asPeer()))
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    expect(copiesOf(a)).toEqual([])
    expect(copiesOf(b)).toEqual([])
    expect([...a.vault.trashed, ...b.vault.trashed].some(item => item.path.startsWith(".runas/tome/"))).toBe(true)
  })
})
