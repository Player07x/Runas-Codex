import { describe, expect, it } from "vitest"
import { SyncEngine } from "./engine"
import { directVault, MemorySyncStore, memoryVault, type MemorySyncVault } from "./test-helpers"
import type { DeviceId } from "./types"

const A = "a".repeat(64), B = "b".repeat(64)

/** Um aparelho cujo cofre não avisa sozinho: o teste diz ao motor o que mudou, como o app faz (1.11, D2). */
async function setup(ids: DeviceId[] = [A, B]) {
  const network = new Map<DeviceId, MemorySyncVault>()
  let time = Date.UTC(2026, 11, 4, 12)
  const clock = () => (time += 1000)
  return Promise.all(ids.map(async id => {
    const vault = memoryVault(id, network, clock), store = new MemorySyncStore()
    const engine = await SyncEngine.open(id, directVault(vault), store, { includeWorlds: true, now: () => time, newId: () => `indice-${id[0]}` })
    return { id, vault, store, engine }
  }))
}

describe("varredura incremental (1.11, D2)", () => {
  it("varre só os caminhos gravados, sem listar o cofre inteiro nem recalcular os outros", async () => {
    const [a] = await setup()
    for (let i = 0; i < 50; i++) a.vault.write(`Notas/Nota ${i}.md`, `nota ${i}`)
    await a.engine.scan()
    expect(a.vault.listings).toEqual({ full: 1, paths: 0 })
    const before = a.engine.metrics()
    a.vault.write("Notas/Nota 7.md", "nota 7 editada")
    a.engine.markDirty(["Notas/Nota 7.md"])
    const result = await a.engine.scan()
    expect(result?.changed).toEqual(["Notas/Nota 7.md"])
    expect(a.vault.listings).toEqual({ full: 1, paths: 1 })
    expect(a.engine.metrics().hashed - before.hashed).toBe(1)
    expect(a.engine.metrics()).toMatchObject({ fullScans: 1, pathScans: 1 })
    // Nada marcado: nada a varrer.
    expect(await a.engine.scan()).toBeNull()
  })

  it("pasta renomeada ou apagada: os arquivos de dentro viram lápide e os novos entram", async () => {
    const [a] = await setup()
    a.vault.write("Campanha/a.md", "a")
    a.vault.write("Campanha/b.md", "b")
    a.vault.write("Outra/c.md", "c")
    await a.engine.scan()
    a.vault.rename("Campanha/a.md", "Mesa/a.md")
    a.vault.rename("Campanha/b.md", "Mesa/b.md")
    a.engine.markDirty(["Campanha", "Mesa"])
    const result = await a.engine.scan()
    expect(result?.changed.sort()).toEqual(["Campanha/a.md", "Campanha/b.md", "Mesa/a.md", "Mesa/b.md"])
    expect(a.engine.record("Campanha/a.md")?.hash).toBeNull()
    expect(a.engine.record("Outra/c.md")?.hash).not.toBeNull()
  })

  it("o que mudou sem aviso fica para a lista inteira (ao abrir, a cada 10 min, ao voltar ao app)", async () => {
    const [a] = await setup()
    a.vault.write("a.md", "a")
    a.vault.write("b.md", "b")
    await a.engine.scan()
    a.vault.write("b.md", "b mudou fora do app")
    a.vault.write("a.md", "a mudou")
    a.engine.markDirty(["a.md"])
    expect((await a.engine.scan())?.changed).toEqual(["a.md"])
    a.engine.markDirty()
    expect((await a.engine.scan())?.changed).toEqual(["b.md"])
  })

  it("nome que só difere por maiúsculas de um que já viaja vira problema também na varredura parcial", async () => {
    const [a] = await setup()
    a.vault.write("Notas/Ideias.md", "a")
    await a.engine.scan()
    a.vault.write("notas/ideias.md", "b")
    a.engine.markDirty(["notas/ideias.md"])
    expect((await a.engine.scan())?.changed).toEqual([])
    expect(a.engine.problems().map(problem => problem.path)).toEqual(["notas/ideias.md"])
    // Apagado, o problema some na varredura seguinte desse caminho.
    a.vault.remove("notas/ideias.md")
    a.engine.markDirty(["notas/ideias.md"])
    await a.engine.scan()
    expect(a.engine.problems()).toEqual([])
  })

  it("o índice é gravado no fim da rodada ou antes de o par ler, não a cada varredura", async () => {
    const [a, b] = await setup()
    a.vault.write("a.md", "a")
    await a.engine.scan()
    expect(a.store.text).toBeNull()
    expect(a.engine.unsavedChanges).toBe(true)
    // O par vai guardar até onde leu: o que ele lê já está gravado.
    const batch = await a.engine.records(0, null)
    expect(batch.records).toHaveLength(1)
    expect(a.store.text).toContain("a.md")
    expect(a.engine.unsavedChanges).toBe(false)
    const result = await b.engine.pull(a.engine.asPeer())
    expect(result.status).toBe("done")
    expect(b.store.text).toContain("a.md")
    a.vault.write("a.md", "a2")
    a.engine.markDirty(["a.md"])
    await a.engine.scan()
    await a.engine.flush()
    const reopened = await SyncEngine.open(A, directVault(a.vault), a.store, { includeWorlds: true })
    expect(reopened.seq).toBe(a.engine.seq)
  })

  it("cofre sem a lista por caminhos (casca antiga) varre inteiro como antes", async () => {
    const [a] = await setup()
    a.vault.write("a.md", "a")
    const { listPaths: _unused, ...vault } = directVault(a.vault)
    void _unused
    const engine = await SyncEngine.open(A, vault, new MemorySyncStore(), { includeWorlds: true })
    await engine.scan()
    a.vault.write("a.md", "a2")
    engine.markDirty(["a.md"])
    expect((await engine.scan())?.changed).toEqual(["a.md"])
    expect(engine.metrics()).toMatchObject({ fullScans: 2, pathScans: 0 })
  })
})
