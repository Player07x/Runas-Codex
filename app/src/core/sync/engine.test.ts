import { describe, expect, it } from "vitest"
import { memoryBaseStore } from "./bases"
import { SyncEngine, type PullResult } from "./engine"
import { directVault, MemorySyncStore, memoryVault, type MemorySyncVault, sha256Hex } from "./test-helpers"
import type { DeviceId } from "./types"

const A = "a".repeat(64), B = "b".repeat(64), C = "c".repeat(64)

/** Aparelhos em memória ligados pela mesma “rede”, com um relógio que anda um segundo a cada gravação. */
async function setup(ids: DeviceId[], options: { includeWorlds?: Record<DeviceId, boolean>; pageSize?: number; bases?: boolean } = {}) {
  const network = new Map<DeviceId, MemorySyncVault>()
  let time = Date.UTC(2026, 11, 3, 12)
  const clock = () => (time += 1000)
  const devices = await Promise.all(ids.map(async id => {
    const vault = memoryVault(id, network, clock), store = new MemorySyncStore(), bases = memoryBaseStore()
    const engine = await SyncEngine.open(id, directVault(vault), store, { includeWorlds: options.includeWorlds?.[id] ?? true, now: () => time, pageSize: options.pageSize, newId: () => `indice-${id[0]}-${time}`, bases: options.bases ? bases : undefined })
    vault.onChange = () => engine.markDirty()
    return { id, vault, store, engine, bases }
  }))
  return { devices, clock, network }
}
type Device = Awaited<ReturnType<typeof setup>>["devices"][number]

const done = (result: PullResult) => {
  if (result.status !== "done") throw new Error("rodada pausada")
  return result
}
async function sync(x: Device, y: Device, allowMassDeletion = false) {
  const first = done(await x.engine.pull(y.engine.asPeer(), { allowMassDeletion }))
  const second = done(await y.engine.pull(x.engine.asPeer(), { allowMassDeletion }))
  return [first, second]
}

describe("motor da sincronização", () => {
  it("leva notas, anexos, pastas novas e exclusões de um aparelho para o outro", async () => {
    const { devices: [a, b] } = await setup([A, B])
    a.vault.write("Notas/Sessão 1.md", "# Sessão 1")
    a.vault.write("Wikis/Mundo/Mapa.png", new Uint8Array([137, 80, 78, 71]))
    await sync(a, b)
    expect(b.vault.snapshot()).toEqual(a.vault.snapshot())

    b.vault.write("Notas/Sessão 1.md", "# Sessão 1\n\nNPCs novos")
    a.vault.remove("Wikis/Mundo/Mapa.png")
    await sync(a, b)
    expect(a.vault.text("Notas/Sessão 1.md")).toContain("NPCs novos")
    expect(b.vault.files.has("Wikis/Mundo/Mapa.png")).toBe(false)
    expect(b.vault.trashed.map(item => item.path)).toEqual(["Wikis/Mundo/Mapa.png"])
  })

  it("não pede de novo o que já recebeu", async () => {
    const { devices: [a, b] } = await setup([A, B])
    a.vault.write("a.md", "um")
    await sync(a, b)
    const [again] = await sync(a, b)
    expect(again.applied).toBe(0)
    let asked: number | undefined
    await b.engine.pull({ device: A, records: async (since, index) => { asked = since; return a.engine.records(since, index) } })
    expect(asked).toBeGreaterThan(0)
  })

  it("renomear chega como cópia local, sem baixar o arquivo de novo", async () => {
    const { devices: [a, b] } = await setup([A, B])
    a.vault.write("Imagens/mapa.png", new Uint8Array(1000).fill(7))
    await sync(a, b)
    a.vault.rename("Imagens/mapa.png", "Wikis/Mundo/mapa.png")
    const download = b.vault.download.bind(b.vault)
    let downloads = 0
    b.vault.download = async (...args) => { downloads++; return download(...args) }
    await sync(a, b)
    expect(downloads).toBe(0)
    expect(Object.keys(b.vault.snapshot())).toEqual(["Wikis/Mundo/mapa.png"])
  })

  it("conflito: fica a versão salva por último e a outra vira cópia, igual nos dois aparelhos", async () => {
    const { devices: [a, b] } = await setup([A, B])
    a.vault.write("Campanhas/Sessão 12.md", "base")
    await sync(a, b)
    a.vault.write("Campanhas/Sessão 12.md", "versão do notebook")
    b.vault.write("Campanhas/Sessão 12.md", "versão do celular")
    await sync(a, b)
    await sync(a, b)
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    expect(a.vault.text("Campanhas/Sessão 12.md")).toBe("versão do celular")
    const copies = Object.keys(a.vault.snapshot()).filter(path => path.includes(".sync-conflict-"))
    expect(copies).toHaveLength(1)
    expect(copies[0]).toMatch(/^Campanhas\/Sessão 12\.sync-conflict-\d{8}-\d{6}-AAAAAAA\.md$/)
    expect(a.vault.text(copies[0])).toBe("versão do notebook")
  })

  it("nota editada durante a rodada não é sobrescrita: vira conflito na rodada seguinte", async () => {
    const { devices: [a, b] } = await setup([A, B])
    a.vault.write("n.md", "base")
    await sync(a, b)
    a.vault.write("n.md", "do notebook")
    const download = b.vault.download.bind(b.vault)
    b.vault.download = async (...args) => {
      b.vault.write("n.md", "digitando no celular")
      b.vault.download = download
      return download(...args)
    }
    const result = done(await b.engine.pull(a.engine.asPeer()))
    expect(result.failed.map(item => item.path)).toEqual(["n.md"])
    expect(b.vault.text("n.md")).toBe("digitando no celular")
    await sync(a, b)
    await sync(a, b)
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    const texts = Object.keys(a.vault.snapshot()).map(path => a.vault.text(path)).sort()
    expect(texts).toEqual(["digitando no celular", "do notebook"])
  })

  it("para e pergunta antes de apagar muita coisa", async () => {
    const { devices: [a, b] } = await setup([A, B])
    for (let n = 0; n < 60; n++) a.vault.write(`Notas/n${n}.md`, `nota ${n}`)
    await sync(a, b)
    for (let n = 0; n < 60; n++) a.vault.remove(`Notas/n${n}.md`)
    const paused = await b.engine.pull(a.engine.asPeer())
    expect(paused.status).toBe("paused")
    expect(paused.status === "paused" && paused.deletions).toHaveLength(60)
    expect(Object.keys(b.vault.snapshot())).toHaveLength(60)
    done(await b.engine.pull(a.engine.asPeer(), { allowMassDeletion: true }))
    expect(Object.keys(b.vault.snapshot())).toHaveLength(0)
    expect(b.vault.trashed).toHaveLength(60)
  })

  it("“Manter os arquivos”: a exclusão em massa não entra, o resto da rodada sim, e os arquivos voltam para o outro", async () => {
    const { devices: [a, b] } = await setup([A, B])
    for (let n = 0; n < 60; n++) a.vault.write(`Wikis/Reinos/r${n}.md`, `reino ${n}`)
    await sync(a, b)
    for (let n = 0; n < 60; n++) a.vault.remove(`Wikis/Reinos/r${n}.md`)
    a.vault.write("Notas/nova.md", "nova no outro aparelho")
    const paused = await b.engine.pull(a.engine.asPeer())
    if (paused.status !== "paused") throw new Error("devia pausar")
    expect(paused.applied).toBe(1) // 1.11.1: a nota nova já entrou na rodada pausada
    const kept = done(await b.engine.pull(a.engine.asPeer(), { keep: paused.deletions }))
    expect(kept.applied).toBe(60)
    expect(b.vault.trashed).toHaveLength(0)
    expect(b.vault.text("Notas/nova.md")).toBe("nova no outro aparelho")
    expect(Object.keys(b.vault.snapshot()).filter(path => path.startsWith("Wikis/"))).toHaveLength(60)
    // Na rodada seguinte do outro aparelho, a versão daqui é mais nova que a exclusão de lá: os arquivos voltam.
    done(await a.engine.pull(b.engine.asPeer()))
    expect(a.vault.text("Wikis/Reinos/r7.md")).toBe("reino 7")
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    await sync(a, b)
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
  })

  it("“Mandar para a lixeira” vale para a lista conferida: se o outro apagou mais coisa, pausa de novo", async () => {
    const { devices: [a, b] } = await setup([A, B])
    for (let n = 0; n < 70; n++) a.vault.write(`Notas/n${n}.md`, `nota ${n}`)
    await sync(a, b)
    for (let n = 0; n < 60; n++) a.vault.remove(`Notas/n${n}.md`)
    const first = await b.engine.pull(a.engine.asPeer())
    if (first.status !== "paused") throw new Error("devia pausar")
    for (let n = 60; n < 70; n++) a.vault.remove(`Notas/n${n}.md`) // apagou mais depois que a pessoa viu a lista
    const again = await b.engine.pull(a.engine.asPeer(), { allowMassDeletion: first.deletions })
    expect(again.status === "paused" && again.deletions).toHaveLength(70)
    expect(b.vault.trashed).toHaveLength(0)
    done(await b.engine.pull(a.engine.asPeer(), { allowMassDeletion: again.status === "paused" ? again.deletions : [] }))
    expect(b.vault.trashed).toHaveLength(70)
  })

  it("pausada, só as exclusões esperam: o resto da rodada entra, e depois da resposta os dois ficam iguais (1.11.1)", async () => {
    const { devices: [a, b] } = await setup([A, B])
    for (let n = 0; n < 60; n++) a.vault.write(`Wikis/Velha/v${n}.md`, `velha ${n}`)
    a.vault.write("Agenda/TCC.md", "- [ ] ler artigos")
    await sync(a, b)
    // No “notebook”: apaga 60 de uma vez, marca a tarefa, cria notas novas; no “celular”: uma nota nova.
    for (let n = 0; n < 60; n++) a.vault.remove(`Wikis/Velha/v${n}.md`)
    a.vault.write("Agenda/TCC.md", "- [x] ler artigos ✅")
    for (let n = 0; n < 30; n++) a.vault.write(`Wikis/Nova/n${n}.md`, `nova ${n}`)
    b.vault.write("Notas/do celular.md", "escrita no celular")
    const paused = await b.engine.pull(a.engine.asPeer())
    if (paused.status !== "paused") throw new Error("devia pausar")
    expect(paused.deletions).toHaveLength(60)
    expect(paused.applied).toBe(31)
    expect(b.vault.text("Agenda/TCC.md")).toBe("- [x] ler artigos ✅")
    expect(b.vault.text("Wikis/Nova/n29.md")).toBe("nova 29")
    expect(b.vault.text("Wikis/Velha/v7.md")).toBe("velha 7") // a exclusão espera
    expect(b.vault.trashed).toHaveLength(0)
    // Outra rodada sem resposta: pausa com a mesma lista e não aplica nada de novo nem de novo.
    const still = await b.engine.pull(a.engine.asPeer())
    expect(still.status === "paused" && still.deletions).toHaveLength(60)
    expect(still.status === "paused" && still.applied).toBe(0)
    // Mudança nova no notebook durante a pausa também chega.
    a.vault.write("Agenda/TCC.md", "- [x] ler artigos ✅\n- [ ] escrever")
    const more = await b.engine.pull(a.engine.asPeer())
    expect(more.status).toBe("paused")
    expect(b.vault.text("Agenda/TCC.md")).toBe("- [x] ler artigos ✅\n- [ ] escrever")
    // A pessoa responde: vão para a lixeira e, depois de uma volta completa, os cofres ficam idênticos.
    done(await b.engine.pull(a.engine.asPeer(), { allowMassDeletion: paused.deletions }))
    expect(b.vault.trashed).toHaveLength(60)
    await sync(a, b)
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    expect(a.vault.text("Notas/do celular.md")).toBe("escrita no celular")
  })

  it("renomear uma pasta grande não dispara a proteção contra exclusão em massa", async () => {
    const { devices: [a, b] } = await setup([A, B])
    for (let n = 0; n < 60; n++) a.vault.write(`Velha/n${n}.md`, `nota ${n}`)
    await sync(a, b)
    for (let n = 0; n < 60; n++) a.vault.rename(`Velha/n${n}.md`, `Nova/n${n}.md`)
    await sync(a, b)
    expect(Object.keys(b.vault.snapshot()).every(path => path.startsWith("Nova/"))).toBe(true)
  })

  it("mesa aberta só recebe as mudanças depois de fechar", async () => {
    const { devices: [a, b] } = await setup([A, B])
    const cena = ".runas/mesas/m1/cenas/c1.json"
    a.vault.write(cena, "{\"v\":1}")
    let open = true
    b.engine.setOptions({ busy: path => open && path.startsWith(".runas/mesas/m1/") })
    const first = done(await b.engine.pull(a.engine.asPeer()))
    expect(first.deferred).toBe(1)
    expect(first.postponed).toEqual([cena])
    expect(b.vault.files.has(cena)).toBe(false)
    open = false
    await b.engine.pull(a.engine.asPeer())
    expect(b.vault.text(cena)).toBe("{\"v\":1}")
  })

  it("aparelho sem as mesas não as recebe nem as apaga dos outros", async () => {
    const { devices: [a, b] } = await setup([A, B], { includeWorlds: { [B]: false } })
    a.vault.write(".runas/mesas/m1/mesa.json", "{}")
    a.vault.write("Notas/a.md", "a")
    await sync(a, b)
    expect(Object.keys(b.vault.snapshot())).toEqual(["Notas/a.md"])
    await sync(a, b)
    expect(a.vault.files.has(".runas/mesas/m1/mesa.json")).toBe(true)
  })

  it("índice perdido num aparelho junta de novo sem apagar nada", async () => {
    const { devices: [a, b], clock } = await setup([A, B])
    a.vault.write("a.md", "a")
    a.vault.write("b.md", "b")
    await sync(a, b)
    a.vault.remove("b.md")
    await sync(a, b)
    // O celular perde o índice (app reinstalado), mas a pasta continua lá, com um arquivo velho de volta.
    b.vault.write("b.md", "b")
    const fresh = await SyncEngine.open(B, directVault(b.vault), new MemorySyncStore(), { includeWorlds: true, now: clock, newId: () => "novo" })
    done(await fresh.pull(a.engine.asPeer()))
    done(await a.engine.pull(fresh.asPeer()))
    expect(a.vault.text("a.md")).toBe("a")
    expect(a.vault.text("b.md")).toBe("b")
    expect(a.vault.trashed).toEqual([])
  })

  it("lê o outro aparelho em páginas e recomeça se o índice dele foi recriado", async () => {
    const { devices: [a, b] } = await setup([A, B], { pageSize: 3 })
    for (let n = 0; n < 10; n++) a.vault.write(`n${n}.md`, `nota ${n}`)
    await sync(a, b)
    expect(Object.keys(b.vault.snapshot())).toHaveLength(10)
    // O notebook reinstalou o app: índice novo, mesmos arquivos.
    const reset = await SyncEngine.open(A, directVault(a.vault), new MemorySyncStore(), { includeWorlds: true, now: Date.now, pageSize: 3, newId: () => "recriado" })
    const calls: { since: number; first?: number }[] = []
    const result = done(await b.engine.pull({ device: A, records: async (since, index) => { const batch = await reset.records(since, index); calls.push({ since, first: (batch.records[0] as { seq?: number } | undefined)?.seq }); return batch } }))
    expect(calls[0].since).toBeGreaterThan(0)
    expect(calls[0].first).toBe(1)
    expect(calls).toHaveLength(4)
    expect(result.failed).toEqual([])
    expect(b.vault.snapshot()).toEqual(a.vault.snapshot())
  })

  it("dois aparelhos puxando ao mesmo tempo não travam", async () => {
    const { devices: [a, b] } = await setup([A, B])
    a.vault.write("a.md", "a")
    b.vault.write("b.md", "b")
    await Promise.all([a.engine.pull(b.engine.asPeer()), b.engine.pull(a.engine.asPeer())])
    await sync(a, b)
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
  })

  it("guarda o índice e continua de onde parou depois de reabrir", async () => {
    const { devices: [a, b], clock } = await setup([A, B])
    a.vault.write("a.md", "a")
    await sync(a, b)
    const reopened = await SyncEngine.open(B, directVault(b.vault), b.store, { includeWorlds: true, now: clock })
    expect(reopened.indexId).toBe(b.engine.indexId)
    const result = done(await reopened.pull(a.engine.asPeer()))
    expect(result.applied).toBe(0)
  })

  it("descarta registro malformado e baixa só o que confere com o SHA-256", async () => {
    const { devices: [a, b] } = await setup([A, B])
    a.vault.write("a.md", "a")
    const real = await a.engine.records(0, null)
    const bogus = { ...real, records: [...real.records, { path: "../fora.md", hash: sha256Hex(new Uint8Array()), size: 0, mtime: 1, version: { [C]: 1 }, origin: C, seq: 99 }, { lixo: true }] }
    const result = done(await b.engine.pull({ device: A, records: async () => bogus }))
    expect(Object.keys(b.vault.snapshot())).toEqual(["a.md"])
    expect(result.problems.map(problem => problem.path)).toEqual(["../fora.md"])
  })
})

describe("conflitos de nota que se resolvem sozinhos (1.11, C4)", () => {
  const copiesOf = (device: Device) => [...device.vault.files.keys()].filter(path => path.includes(".sync-conflict-"))

  it("na primeira rodada, a mesma nota com fim de linha diferente (CRLF/LF) não vira conflito", async () => {
    const { devices: [a, b] } = await setup([A, B])
    a.vault.write("Notas/Sessão.md", "# Sessão\r\nlinha\r\n")
    b.vault.write("Notas/Sessão.md", "# Sessão\nlinha\n")
    b.vault.write("Notas/Outra.md", "só no celular\n")
    await sync(a, b)
    await sync(a, b)
    expect(copiesOf(a)).toEqual([])
    expect(copiesOf(b)).toEqual([])
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    expect(a.vault.text("Notas/Outra.md")).toBe("só no celular\n")
  })

  it("com a base guardada, edições em trechos diferentes se juntam sem cópia, iguais nos dois aparelhos", async () => {
    const { devices: [a, b] } = await setup([A, B], { bases: true })
    a.vault.write("Campanhas/Sessão 12.md", "# Sessão 12\nabertura\nmeio\nfim\n")
    await sync(a, b)
    expect(a.bases.latest("Campanhas/Sessão 12.md")).toBe("# Sessão 12\nabertura\nmeio\nfim\n")
    expect(b.bases.latest("Campanhas/Sessão 12.md")).toBe("# Sessão 12\nabertura\nmeio\nfim\n")

    a.vault.write("Campanhas/Sessão 12.md", "# Sessão 12\nabertura no notebook\nmeio\nfim\n")
    b.vault.write("Campanhas/Sessão 12.md", "# Sessão 12\nabertura\nmeio\nfim\nNPC novo do celular\n")
    await sync(a, b)
    await sync(a, b)
    const merged = "# Sessão 12\nabertura no notebook\nmeio\nfim\nNPC novo do celular\n"
    expect(a.vault.text("Campanhas/Sessão 12.md")).toBe(merged)
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    expect(copiesOf(a)).toEqual([])
    expect(copiesOf(b)).toEqual([])
    expect(a.engine.metrics().merged + b.engine.metrics().merged).toBeGreaterThan(0)
    // A cópia criada no meio da rodada vai para a lixeira, não some.
    expect([...a.vault.trashed, ...b.vault.trashed].some(item => item.path.includes(".sync-conflict-"))).toBe(true)
    expect(a.bases.latest("Campanhas/Sessão 12.md")).toBe(merged)
    expect(b.bases.latest("Campanhas/Sessão 12.md")).toBe(merged)

    // E a rodada seguinte continua juntando a partir da base nova.
    a.vault.write("Campanhas/Sessão 12.md", merged.replace("meio", "meio editado no notebook"))
    b.vault.write("Campanhas/Sessão 12.md", merged.replace("# Sessão 12", "# Sessão 12 (revisada)"))
    await sync(a, b)
    await sync(a, b)
    expect(a.vault.text("Campanhas/Sessão 12.md")).toBe("# Sessão 12 (revisada)\nabertura no notebook\nmeio editado no notebook\nfim\nNPC novo do celular\n")
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    expect(copiesOf(a)).toEqual([])
  })

  it("o mesmo trecho mudado dos dois lados continua virando cópia de conflito", async () => {
    const { devices: [a, b] } = await setup([A, B], { bases: true })
    a.vault.write("n.md", "a\nb\nc\n")
    await sync(a, b)
    a.vault.write("n.md", "a\nb do notebook\nc\n")
    b.vault.write("n.md", "a\nb do celular\nc\n")
    await sync(a, b)
    await sync(a, b)
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
    expect(copiesOf(a)).toHaveLength(1)
    expect([a.vault.text("n.md"), a.vault.text(copiesOf(a)[0])].sort()).toEqual(["a\nb do celular\nc\n", "a\nb do notebook\nc\n"])
  })

  it("sem base (nota que os dois criaram separados) e textos diferentes: cópia, como antes", async () => {
    const { devices: [a, b] } = await setup([A, B], { bases: true })
    a.vault.write("n.md", "a\nb\n")
    b.vault.write("n.md", "a\nb\nc\n")
    await sync(a, b)
    await sync(a, b)
    expect(copiesOf(a)).toHaveLength(1)
    expect(a.vault.snapshot()).toEqual(b.vault.snapshot())
  })

  it("anexos e mesas não passam pela mesclagem de texto", async () => {
    const { devices: [a, b] } = await setup([A, B], { bases: true })
    a.vault.write("mesa.canvas", '{"nodes":[]}\n')
    await sync(a, b)
    expect(a.bases.latest("mesa.canvas")).toBeUndefined()
    a.vault.write("mesa.canvas", '{"nodes":[1]}\n')
    b.vault.write("mesa.canvas", '{"nodes":[2]}\n')
    await sync(a, b)
    await sync(a, b)
    expect(copiesOf(a)).toHaveLength(1)
  })
})
