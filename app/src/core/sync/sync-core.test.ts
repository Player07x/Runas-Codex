import { describe, expect, it } from "vitest"
import { detectSyncConflict, syncConflictDetails } from "../sync-conflicts"
import { conflictWinner, massDeletion, planPull, type PullPlan } from "./plan"
import { conflictPath, syncPathStatus } from "./paths"
import { createIndex, deserializeIndex, parseWireRecord, recordsSince, scanIndex, serializeIndex } from "./sync-index"
import { TOMBSTONE_TTL, type SyncIndex, type WireRecord } from "./types"
import { bumpVersion, compareVersions, mergeVersions } from "./version"

const A = "a".repeat(64), B = "b".repeat(64), C = "c".repeat(64)
const H1 = "1".repeat(64), H2 = "2".repeat(64), H3 = "3".repeat(64)
const hashes = (map: Record<string, string>) => async (paths: string[]) => Object.fromEntries(paths.filter(path => map[path]).map(path => [path, map[path]]))
const wire = (record: Partial<WireRecord> & Pick<WireRecord, "path" | "version">): WireRecord => ({ hash: H1, size: 3, mtime: 1000, origin: B, seq: 1, ...record })

describe("vetores de versão", () => {
  it("sabem quando uma versão contém a outra e quando as duas mudaram em paralelo", () => {
    expect(compareVersions({ [A]: 2 }, { [A]: 1 })).toBe("newer")
    expect(compareVersions({ [A]: 1 }, { [A]: 1, [B]: 1 })).toBe("older")
    expect(compareVersions({ [A]: 2, [B]: 1 }, { [A]: 1, [B]: 2 })).toBe("concurrent")
    expect(compareVersions({}, {})).toBe("equal")
  })

  it("juntam pelo maior contador, com as chaves em ordem", () => {
    expect(Object.keys(mergeVersions({ [C]: 1, [A]: 3 }, { [B]: 2, [A]: 1 }))).toEqual([A, B, C])
    expect(mergeVersions({ [A]: 3 }, { [A]: 1, [B]: 2 })).toEqual({ [A]: 3, [B]: 2 })
    expect(bumpVersion({ [A]: 3 }, B)).toEqual({ [A]: 3, [B]: 1 })
  })
})

describe("caminhos que viajam", () => {
  it("leva notas, anexos e dados das mesas; deixa pastas ocultas", () => {
    expect(syncPathStatus("Notas/Sessão 12.md", true)).toEqual({ kind: "sync", path: "Notas/Sessão 12.md" })
    expect(syncPathStatus(".obsidian/app.json", true).kind).toBe("skip")
    expect(syncPathStatus(".trash/velha.md", true).kind).toBe("skip")
    expect(syncPathStatus(".runas/config.json", true).kind).toBe("skip")
    expect(syncPathStatus(".runas/mesas/m1/cenas/c1.json", true).kind).toBe("sync")
    expect(syncPathStatus(".runas/mesas/m1/cenas/c1.json", false).kind).toBe("skip")
    expect(syncPathStatus(".runas/mesas/m1/outra-coisa.bin", true).kind).toBe("skip")
  })

  it("aponta o nome que quebra em outro sistema, com o motivo", () => {
    const status = syncPathStatus("Notas/Pergunta?.md", true)
    expect(status.kind).toBe("problem")
    expect(syncPathStatus("Notas/CON.md", true).kind).toBe("problem")
  })

  it("dá à cópia de conflito o nome que o app já reconhece, com a hora em UTC", () => {
    const path = conflictPath("Campanhas/Sessão 12.md", Date.UTC(2026, 11, 3, 10, 15, 0), "3fa9c21" + "0".repeat(57))
    expect(path).toBe("Campanhas/Sessão 12.sync-conflict-20261203-101500-3FA9C21.md")
    expect(detectSyncConflict(path)?.originalPath).toBe("Campanhas/Sessão 12.md")
    expect(syncConflictDetails(path).device).toBe("3FA9C21")
    expect(conflictPath("LEIA-ME", 0, A)).toBe("LEIA-ME.sync-conflict-19700101-000000-AAAAAAA")
  })
})

describe("varredura do cofre", () => {
  const files = (list: [string, number, number][]) => list.map(([path, size, mtime]) => ({ path, size, mtime }))

  it("dá versão nova ao que mudou e lápide ao que sumiu", async () => {
    const index = createIndex(A, "i1")
    const first = await scanIndex(index, files([["a.md", 3, 10], ["b.md", 3, 10]]), hashes({ "a.md": H1, "b.md": H2 }), { includeWorlds: true, now: 100 })
    expect(first.changed.sort()).toEqual(["a.md", "b.md"])
    expect(index.records.get("a.md")).toMatchObject({ hash: H1, version: { [A]: 1 }, origin: A, stat: { size: 3, mtime: 10 } })

    const second = await scanIndex(index, files([["a.md", 3, 20]]), hashes({ "a.md": H3 }), { includeWorlds: true, now: 200 })
    expect(second.changed.sort()).toEqual(["a.md", "b.md"])
    expect(index.records.get("a.md")).toMatchObject({ hash: H3, version: { [A]: 2 } })
    expect(index.records.get("b.md")).toMatchObject({ hash: null, version: { [A]: 2 }, deletedAt: 200, stat: null })
  })

  it("arquivo só tocado (mesmo conteúdo, data nova) não vira versão", async () => {
    const index = createIndex(A, "i1")
    await scanIndex(index, files([["a.md", 3, 10]]), hashes({ "a.md": H1 }), { includeWorlds: true, now: 0 })
    const touched = await scanIndex(index, files([["a.md", 3, 99]]), hashes({ "a.md": H1 }), { includeWorlds: true, now: 0 })
    expect(touched.changed).toEqual([])
    expect(index.records.get("a.md")?.stat).toEqual({ size: 3, mtime: 99 })
    expect(index.seq).toBe(1)
  })

  it("só calcula o hash do que mudou de tamanho ou data", async () => {
    const index = createIndex(A, "i1"), asked: string[][] = []
    const hash = async (paths: string[]) => { asked.push(paths); return Object.fromEntries(paths.map(path => [path, H1])) }
    await scanIndex(index, files([["a.md", 3, 10], ["b.md", 3, 10]]), hash, { includeWorlds: true, now: 0 })
    await scanIndex(index, files([["a.md", 3, 10], ["b.md", 4, 11]]), hash, { includeWorlds: true, now: 0 })
    expect(asked).toEqual([["a.md", "b.md"], ["b.md"]])
  })

  it("desligar as mesas neste aparelho não apaga as mesas dos outros", async () => {
    const index = createIndex(A, "i1"), mesa = ".runas/mesas/m1/mesa.json"
    await scanIndex(index, files([[mesa, 3, 10]]), hashes({ [mesa]: H1 }), { includeWorlds: true, now: 0 })
    const result = await scanIndex(index, [], hashes({}), { includeWorlds: false, now: 0 })
    expect(result.changed).toEqual([])
    expect(index.records.get(mesa)?.hash).toBe(H1)
  })

  it("não deixa viajar dois nomes que só mudam nas maiúsculas, nem arquivo grande demais", async () => {
    const index = createIndex(A, "i1")
    const result = await scanIndex(index, files([["Nota.md", 3, 10], ["nota.md", 3, 10], ["video.mp4", 600, 10]]), hashes({ "Nota.md": H1, "nota.md": H2, "video.mp4": H3 }), { includeWorlds: true, now: 0, maxFileSize: 500 })
    expect([...index.records.keys()]).toEqual(["Nota.md"])
    expect(result.problems.map(problem => problem.path).sort()).toEqual(["nota.md", "video.mp4"])
  })

  it("esquece lápides com mais de 180 dias", async () => {
    const index = createIndex(A, "i1")
    await scanIndex(index, files([["a.md", 3, 10]]), hashes({ "a.md": H1 }), { includeWorlds: true, now: 0 })
    await scanIndex(index, [], hashes({}), { includeWorlds: true, now: 1000 })
    await scanIndex(index, [], hashes({}), { includeWorlds: true, now: 1000 + TOMBSTONE_TTL - 1 })
    expect(index.records.has("a.md")).toBe(true)
    await scanIndex(index, [], hashes({}), { includeWorlds: true, now: 1000 + TOMBSTONE_TTL + 1 })
    expect(index.records.has("a.md")).toBe(false)
  })
})

describe("registros que chegam e índice guardado", () => {
  it("descarta registros fora do formato", () => {
    expect(parseWireRecord(wire({ path: "a.md", version: { [B]: 1 } }))).not.toBeNull()
    expect(parseWireRecord({ ...wire({ path: "a.md", version: { [B]: 1 } }), hash: "xyz" })).toBeNull()
    expect(parseWireRecord(wire({ path: "a.md", version: { curto: 1 } }))).toBeNull()
    expect(parseWireRecord(wire({ path: "a.md", version: { [B]: 1.5 } }))).toBeNull()
    expect(parseWireRecord(wire({ path: "a.md", version: {} }))).toBeNull()
    expect(parseWireRecord({ ...wire({ path: "a.md", version: { [B]: 1 } }), size: -1 })).toBeNull()
    expect(parseWireRecord(null)).toBeNull()
  })

  it("guarda e lê o índice; índice de outro aparelho ou corrompido é recriado", async () => {
    const index = createIndex(A, "i1")
    await scanIndex(index, [{ path: "a.md", size: 3, mtime: 10 }], hashes({ "a.md": H1 }), { includeWorlds: true, now: 0 })
    index.peers.set(B, { index: "ib", seq: 7 })
    const text = serializeIndex(index), back = deserializeIndex(text, A)!
    expect(back.records.get("a.md")).toEqual(index.records.get("a.md"))
    expect(back.peers.get(B)).toEqual({ index: "ib", seq: 7 })
    expect(back.seq).toBe(1)
    expect(deserializeIndex(text, B)).toBeNull()
    expect(deserializeIndex("{", A)).toBeNull()
  })

  it("manda o que mudou desde um número, em páginas", async () => {
    const index = createIndex(A, "i1")
    await scanIndex(index, ["a.md", "b.md", "c.md"].map(path => ({ path, size: 1, mtime: 1 })), async paths => Object.fromEntries(paths.map(path => [path, H1])), { includeWorlds: true, now: 0 })
    expect(recordsSince(index, 1, true).records.map(record => record.path)).toEqual(["b.md", "c.md"])
    const page = recordsSince(index, 0, true, 2)
    expect(page).toMatchObject({ seq: 2, more: true })
    expect(page.records[0]).not.toHaveProperty("stat")
  })
})

describe("plano da rodada", () => {
  const live = (index: SyncIndex, path: string, hash: string, version: Record<string, number>, mtime = 1000, origin = A) =>
    index.records.set(path, { path, hash, size: 3, mtime, version, origin, seq: ++index.seq, stat: { size: 3, mtime } })

  it("conflito: os dois aparelhos escolhem a mesma versão e o mesmo nome de cópia", () => {
    const left = createIndex(A, "ia"), right = createIndex(B, "ib")
    live(left, "n.md", H1, { [A]: 2, [B]: 1 }, 5000, A)
    live(right, "n.md", H2, { [A]: 1, [B]: 2 }, 6000, B)
    const fromRight = planPull(left, [{ ...right.records.get("n.md")!, seq: 9 }], { includeWorlds: true })
    const fromLeft = planPull(right, [{ ...left.records.get("n.md")!, seq: 9 }], { includeWorlds: true })
    // B salvou por último: fica no lugar; a versão de A vira cópia nos dois lados.
    const copyName = conflictPath("n.md", 5000, A)
    expect(fromRight.steps[0].actions.map(action => action.kind)).toEqual(["copy", "download"])
    expect(fromLeft.steps[0].actions.map(action => action.kind)).toEqual(["download", "adopt"])
    const leftCopy = fromRight.steps[0].actions[0], rightCopy = fromLeft.steps[0].actions[0]
    expect(leftCopy.kind === "copy" && leftCopy.target).toBe(copyName)
    expect(rightCopy.kind === "download" && rightCopy.target).toBe(copyName)
    if (leftCopy.kind !== "copy" || rightCopy.kind !== "download") throw new Error("ações erradas")
    expect(leftCopy.next).toEqual(rightCopy.next)
    // Cada lado soma 1 no próprio contador ao decidir: o conteúdo é o mesmo e, quando se encontram, só juntam.
    const leftWinner = fromRight.steps[0].actions[1], rightWinner = fromLeft.steps[0].actions[1]
    if (leftWinner.kind !== "download" || rightWinner.kind !== "adopt") throw new Error("ações erradas")
    expect({ ...leftWinner.next, version: null }).toEqual({ ...rightWinner.next, version: null })
    expect(leftWinner.next).toMatchObject({ hash: H2, origin: B, version: { [A]: 3, [B]: 2 } })
    expect(rightWinner.next.version).toEqual({ [A]: 2, [B]: 3 })
  })

  it("editado ganha de apagado", () => {
    const index = createIndex(A, "ia")
    live(index, "n.md", H1, { [A]: 2 })
    const plan = planPull(index, [wire({ path: "n.md", hash: null, size: 0, version: { [A]: 1, [B]: 1 }, deletedAt: 1 })], { includeWorlds: true })
    expect(plan.steps[0].actions).toEqual([{ kind: "adopt", next: expect.objectContaining({ hash: H1, version: { [A]: 3, [B]: 1 } }) }])
  })

  it("renomear usa o arquivo que já está aqui em vez de baixar de novo", () => {
    const index = createIndex(A, "ia")
    live(index, "velho.md", H1, { [A]: 1 })
    const plan = planPull(index, [
      wire({ path: "novo.md", hash: H1, version: { [B]: 1 }, seq: 1 }),
      wire({ path: "velho.md", hash: null, size: 0, version: { [A]: 1, [B]: 1 }, deletedAt: 1, seq: 2 }),
    ], { includeWorlds: true })
    expect(plan.steps.map(step => step.actions[0].kind)).toEqual(["copy", "trash"])
  })

  it("adia o que está aberto neste aparelho e o que colide nas maiúsculas", () => {
    const index = createIndex(A, "ia")
    live(index, "Nota.md", H1, { [A]: 1 })
    const plan = planPull(index, [
      wire({ path: ".runas/mesas/m1/mesa.json", version: { [B]: 1 }, seq: 3 }),
      wire({ path: "nota.md", version: { [B]: 1 }, seq: 4 }),
    ], { includeWorlds: true, busy: path => path.startsWith(".runas/mesas/m1/") })
    expect(plan.steps).toEqual([])
    expect(plan.deferred.map(item => item.seq)).toEqual([3, 4])
  })

  it("nos dados das mesas, a versão que perde vai para a lixeira em vez de virar cópia", () => {
    const index = createIndex(A, "ia"), path = ".runas/mesas/m1/cenas/c1.json"
    live(index, path, H1, { [A]: 1 }, 1000)
    const plan = planPull(index, [wire({ path, hash: H2, version: { [B]: 1 }, mtime: 2000 })], { includeWorlds: true })
    expect(plan.steps[0].actions.map(action => action.kind)).toEqual(["trash", "download"])
  })

  it("o desempate do conflito não depende de quem pergunta", () => {
    const a = { mtime: 5, origin: A, hash: H1 }, b = { mtime: 5, origin: B, hash: H2 }
    expect(conflictWinner(a, b)).toBe(b)
    expect(conflictWinner(b, a)).toBe(b)
  })

  it("para em exclusão em massa, mas não conta pasta renomeada", () => {
    const deletion = (n: number, hash: string): PullPlan["steps"][number] => ({ path: `p${n}.md`, seq: n, actions: [], removed: hash })
    const plan = (steps: PullPlan["steps"]): PullPlan => ({ steps, deferred: [], problems: [] })
    expect(massDeletion(plan(Array.from({ length: 51 }, (_, n) => deletion(n, H1))), 10_000)).toHaveLength(51)
    expect(massDeletion(plan(Array.from({ length: 50 }, (_, n) => deletion(n, H1))), 10_000)).toBeNull()
    expect(massDeletion(plan(Array.from({ length: 10 }, (_, n) => deletion(n, H1))), 99)).toHaveLength(10)
    expect(massDeletion(plan(Array.from({ length: 9 }, (_, n) => deletion(n, H1))), 20)).toBeNull()
    const moved = Array.from({ length: 60 }, (_, n) => deletion(n, H1))
    moved.push({ path: "nova/p.md", seq: 99, actions: [{ kind: "download", target: "nova/p.md", source: wire({ path: "nova/p.md", version: { [B]: 1 } }), expected: null, next: { ...wire({ path: "nova/p.md", version: { [B]: 1 } }) } }] })
    expect(massDeletion(plan(moved), 100)).toBeNull()
  })
})
