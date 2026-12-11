import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanPartials, downloadVerified, hashSyncFiles, keepInTrash, listSyncFiles, publishSyncFile, readSyncTexts, stageLocalCopy, stageSyncText, trashSyncFile, type FileResponse } from "../src/main/sync/files"

let root: string, partials: string
beforeEach(async () => {
  const base = await mkdtemp(join(tmpdir(), "runas-sync-files-"))
  root = join(base, "cofre")
  partials = join(base, "perfil", "parciais")
  await mkdir(root)
})
afterEach(async () => { await rm(join(root, ".."), { recursive: true, force: true }) })

const sha = (text: string | Buffer) => createHash("sha256").update(text).digest("hex")
const put = async (path: string, text: string) => {
  await mkdir(join(root, path, ".."), { recursive: true })
  await writeFile(join(root, path), text)
  const info = await stat(join(root, path))
  return { size: info.size, mtime: info.mtimeMs }
}

/** Um “outro aparelho” que serve `content` com Range, registrando os offsets pedidos. */
function remote(content: string, options: { ignoreRange?: boolean; dropAt?: number } = {}) {
  const bytes = Buffer.from(content)
  const offsets: number[] = []
  let drops = options.dropAt === undefined ? 0 : 1
  const fetch = async (offset: number): Promise<FileResponse> => {
    offsets.push(offset)
    const start = options.ignoreRange ? 0 : offset
    const slice = bytes.subarray(start)
    const dropAt = drops > 0 ? options.dropAt! - start : Infinity
    if (drops > 0) drops--
    async function* body() {
      for (let at = 0; at < slice.length; at += 4) {
        if (at >= dropAt) throw Object.assign(new Error("caiu"), { code: "ECONNRESET" })
        yield slice.subarray(at, at + 4)
      }
    }
    return { status: offset > 0 && !options.ignoreRange ? 206 : 200, body: body(), error: null, abort: () => undefined }
  }
  return { fetch, offsets }
}

const fail = (response: FileResponse) => new Error(`erro ${response.status}`)

describe("listar e calcular o SHA-256 do cofre", () => {
  it("lista tudo, inclusive os ocultos e as mesas, sem entrar em .git e .trash nem seguir atalhos", async () => {
    await put("Notas/a.md", "a")
    await put(".obsidian/sync.json", "{}")
    await put(".runas/mesas/porto/mesa.json", "{}")
    await put(".git/objects/ab/cdef", "x")
    await put(".trash/velha.md", "x")
    const paths = (await listSyncFiles(root)).map(file => file.path).sort()
    expect(paths).toEqual([".obsidian/sync.json", ".runas/mesas/porto/mesa.json", "Notas/a.md"])
  })

  it("calcula o SHA-256 em lote e deixa de fora o que não deu para ler", async () => {
    await put("a.md", "um")
    await put("b.md", "dois")
    expect(await hashSyncFiles(root, ["a.md", "b.md", "sumiu.md"])).toEqual({ "a.md": sha("um"), "b.md": sha("dois") })
  })
})

describe("baixar para o .parcial fora do cofre e conferir", () => {
  const source = (content: string) => ({ path: "Notas/nova.md", hash: sha(content), size: Buffer.byteLength(content) })

  it("baixa, confere o SHA-256 e deixa o .parcial fora do cofre", async () => {
    const content = "conteúdo que veio do outro aparelho"
    const partial = await downloadVerified(partials, source(content), remote(content).fetch, fail)
    expect(partial.startsWith(partials)).toBe(true)
    expect(partial.endsWith(".parcial")).toBe(true)
    expect(await readFile(partial, "utf8")).toBe(content)
    expect(await readdir(root)).toEqual([])
  })

  it("retoma de onde parou com Range quando já há um pedaço baixado", async () => {
    const content = "0123456789ABCDEFGHIJ"
    await mkdir(partials, { recursive: true })
    await writeFile(join(partials, `${sha(content)}.parcial`), "0123456789")
    const server = remote(content)
    expect(await readFile(await downloadVerified(partials, source(content), server.fetch, fail), "utf8")).toBe(content)
    expect(server.offsets).toEqual([10])
  })

  it("tenta de novo de onde a conexão caiu", async () => {
    const content = "0123456789ABCDEFGHIJ"
    const server = remote(content, { dropAt: 8 })
    expect(await readFile(await downloadVerified(partials, source(content), server.fetch, fail), "utf8")).toBe(content)
    expect(server.offsets).toEqual([0, 8])
  })

  it("recomeça do zero quando o outro lado ignora o Range", async () => {
    const content = "0123456789ABCDEFGHIJ"
    await mkdir(partials, { recursive: true })
    await writeFile(join(partials, `${sha(content)}.parcial`), "0123456789")
    expect(await readFile(await downloadVerified(partials, source(content), remote(content, { ignoreRange: true }).fetch, fail), "utf8")).toBe(content)
  })

  it("apaga o .parcial e recusa quando o conteúdo não confere", async () => {
    await expect(downloadVerified(partials, { path: "Notas/x.md", hash: sha("esperado!"), size: 9 }, remote("diferente").fetch, fail)).rejects.toThrow("mudou no outro aparelho")
    expect(await readdir(partials)).toEqual([])
  })

  it("um .parcial velho que não confere é jogado fora e o download recomeça", async () => {
    const content = "0123456789ABCDEFGHIJ"
    await mkdir(partials, { recursive: true })
    await writeFile(join(partials, `${sha(content)}.parcial`), "XXXXXXXXXX")
    const server = remote(content)
    expect(await readFile(await downloadVerified(partials, source(content), server.fetch, fail), "utf8")).toBe(content)
    expect(server.offsets).toEqual([10, 0])
  })

  it("recusa quem manda mais bytes do que o arquivo tem", async () => {
    await expect(downloadVerified(partials, { path: "x.md", hash: sha("abc"), size: 3 }, remote("abcdefgh").fetch, fail)).rejects.toThrow("mais bytes")
  })

  it("passa adiante o erro do outro aparelho", async () => {
    const fetch = async (): Promise<FileResponse> => ({ status: 409, body: null, error: { status: 409, body: { error: "changed" } }, abort: () => undefined })
    await expect(downloadVerified(partials, source("abc"), fetch, fail)).rejects.toThrow("erro 409")
  })

  it("apaga os .parcial esquecidos há mais de uma semana", async () => {
    await mkdir(partials, { recursive: true })
    await writeFile(join(partials, "velho.parcial"), "x")
    await writeFile(join(partials, "novo.parcial"), "x")
    const old = (Date.now() - 8 * 24 * 60 * 60 * 1000) / 1000
    await utimes(join(partials, "velho.parcial"), old, old)
    expect(await cleanPartials(partials)).toBe(1)
    expect(await readdir(partials)).toEqual(["novo.parcial"])
  })
})

describe("publicar com a versão esperada", () => {
  async function staged(content: string) {
    await mkdir(partials, { recursive: true })
    const file = join(partials, `${sha(content)}.parcial`)
    await writeFile(file, content)
    return file
  }

  it("cria o arquivo novo (versão esperada nula) e recusa se ele já existir", async () => {
    const source = await staged("nova")
    const stat = await publishSyncFile(root, "Notas/Nova.md", source, 4, null)
    expect(await readFile(join(root, "Notas/Nova.md"), "utf8")).toBe("nova")
    expect(stat.size).toBe(4)
    await expect(publishSyncFile(root, "Notas/Nova.md", source, 4, null)).rejects.toThrow("Já existe")
  })

  it("substitui só se o arquivo ainda está como o plano viu", async () => {
    const seen = await put("Notas/a.md", "antes")
    const source = await staged("depois")
    await writeFile(join(root, "Notas/a.md"), "editado aqui")
    await expect(publishSyncFile(root, "Notas/a.md", source, 6, seen)).rejects.toThrow("mudou neste aparelho")
    expect(await readFile(join(root, "Notas/a.md"), "utf8")).toBe("editado aqui")
    const now = await stat(join(root, "Notas/a.md"))
    await publishSyncFile(root, "Notas/a.md", source, 6, { size: now.size, mtime: now.mtimeMs })
    expect(await readFile(join(root, "Notas/a.md"), "utf8")).toBe("depois")
    expect((await readdir(join(root, "Notas"))).filter(name => name.includes("runas-tmp"))).toEqual([])
  })

  it("publica os dados das mesas pela área delas e recusa outras pastas ocultas", async () => {
    const source = await staged("{}")
    await publishSyncFile(root, ".runas/mesas/porto/cenas/s1.json", source, 2, null)
    expect(await readFile(join(root, ".runas/mesas/porto/cenas/s1.json"), "utf8")).toBe("{}")
    await expect(publishSyncFile(root, ".obsidian/app.json", source, 2, null)).rejects.toThrow("não grava")
    await expect(publishSyncFile(root, ".runas/mesas/porto/arquivo.js", source, 2, null)).rejects.toThrow("não grava")
    await expect(publishSyncFile(root, "../fora.md", source, 2, null)).rejects.toThrow()
  })

  it("publica os auxiliares do Tome pela área deles, e as cópias de conflito deles; recusa subpastas", async () => {
    const source = await staged("{}")
    await publishSyncFile(root, ".runas/tome/7f3c9a.json", source, 2, null)
    expect(await readFile(join(root, ".runas/tome/7f3c9a.json"), "utf8")).toBe("{}")
    await publishSyncFile(root, ".runas/tome/7f3c9a.sync-conflict-20261210-100908-AAAAAAA.json", source, 2, null)
    expect(await readdir(join(root, ".runas/tome"))).toEqual(["7f3c9a.json", "7f3c9a.sync-conflict-20261210-100908-AAAAAAA.json"])
    await expect(publishSyncFile(root, ".runas/tome/sub/x.json", source, 2, null)).rejects.toThrow("não grava")
    await expect(publishSyncFile(root, ".runas/tome/x.js", source, 2, null)).rejects.toThrow("não grava")
    await expect(publishSyncFile(root, ".runas/config.json", source, 2, null)).rejects.toThrow("não grava")
  })

  it("copia um arquivo deste cofre conferindo a origem e o SHA-256", async () => {
    const seen = await put("Notas/a.md", "original")
    const copy = await stageLocalCopy(partials, root, "Notas/a.md", sha("original"), seen)
    await publishSyncFile(root, "Notas/a.sync-conflict-20261203-120000-ABCDEFG.md", copy, seen.size, null)
    expect(await readFile(join(root, "Notas/a.sync-conflict-20261203-120000-ABCDEFG.md"), "utf8")).toBe("original")
    await expect(stageLocalCopy(partials, root, "Notas/a.md", sha("outro"), seen)).rejects.toThrow("mudou neste aparelho")
    await writeFile(join(root, "Notas/a.md"), "mudou!!!")
    await expect(stageLocalCopy(partials, root, "Notas/a.md", sha("original"), seen)).rejects.toThrow("mudou neste aparelho")
  })
})

describe("lixeira do cofre", () => {
  it("manda para a .trash só se o arquivo está como o plano viu, inclusive os dados das mesas", async () => {
    const note = await put("Notas/velha.md", "velha")
    await trashSyncFile(root, "Notas/velha.md", note)
    expect(await readFile(join(root, ".trash/velha.md"), "utf8")).toBe("velha")
    const scene = await put(".runas/mesas/porto/cenas/s1.json", "{\"a\":1}")
    await trashSyncFile(root, ".runas/mesas/porto/cenas/s1.json", scene)
    expect(await readFile(join(root, ".trash/s1.json"), "utf8")).toBe("{\"a\":1}")
    const other = await put("Notas/outra.md", "outra")
    await writeFile(join(root, "Notas/outra.md"), "editada")
    await expect(trashSyncFile(root, "Notas/outra.md", other)).rejects.toThrow("mudou neste aparelho")
    await expect(trashSyncFile(root, ".obsidian/app.json", other)).rejects.toThrow("não lê")
  })

  it("guarda a versão que perdeu um conflito nas mesas direto na .trash, sem substituir nada", async () => {
    await mkdir(partials, { recursive: true })
    const source = join(partials, "x.parcial")
    await writeFile(source, "perdeu")
    expect(await keepInTrash(root, source, "s1.json")).toBe(".trash/s1.json")
    expect(await keepInTrash(root, source, "s1.json")).toBe(".trash/s1 1.json")
    expect(await readFile(join(root, ".trash/s1 1.json"), "utf8")).toBe("perdeu")
  })
})

describe("texto das notas para juntar conflitos (1.11, C4)", () => {
  it("lê só notas e auxiliares do Tome em UTF-8, com o BOM, e deixa de fora o resto", async () => {
    await put("Notas/a.md", "\uFEFF# A\r\nlinha\r\n")
    await put("mapa.canvas", "{}")
    await mkdir(join(root, "Notas"), { recursive: true })
    await writeFile(join(root, "Notas/binario.md"), Buffer.from([0xff, 0xfe, 0x00]))
    await put(".runas/tome/7f3c9a.json", "{\"formato\":1}")
    await put(".runas/config.json", "{}")
    const texts = await readSyncTexts(root, ["Notas/a.md", "mapa.canvas", "Notas/binario.md", "Notas/sumiu.md", "../fora.md", ".runas/tome/7f3c9a.json", ".runas/config.json"])
    expect(texts).toEqual({ "Notas/a.md": "\uFEFF# A\r\nlinha\r\n", ".runas/tome/7f3c9a.json": "{\"formato\":1}" })
  })

  it("grava o texto juntado pela publicação segura, só se a nota ainda está como o motor viu", async () => {
    const before = await put("Notas/a.md", "antes")
    const staged = await stageSyncText(partials, "juntado ç")
    expect(staged.size).toBe(Buffer.byteLength("juntado ç"))
    await publishSyncFile(root, "Notas/a.md", staged.path, staged.size, before)
    expect(await readFile(join(root, "Notas/a.md"), "utf8")).toBe("juntado ç")
    const again = await stageSyncText(partials, "outra")
    await expect(publishSyncFile(root, "Notas/a.md", again.path, again.size, before)).rejects.toThrow()
  })
})
