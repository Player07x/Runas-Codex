import { describe, expect, it } from "vitest"
import { findSyncConflicts } from "../core/sync-conflicts"
import { createMemoryPlatform } from "../platform/memory-platform"
import type { VaultEntry } from "../platform/platform"
import { runBatch, undoBatch, type BatchResult, type BatchVault } from "./conflict-batch"

const png = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, n])
const COPY = ".sync-conflict-20261203-170512-8C41D2E"

/** Um cofre em memória com o mínimo do `useVault()`: o índice relido a cada gravação. */
async function memoryVault(files: Record<string, string | Uint8Array>) {
  const platform = createMemoryPlatform()
  for (const [path, content] of Object.entries(files)) {
    if (typeof content === "string") await platform.writeText(path, content, null)
    else await platform.writeBinary(path, content, null)
  }
  let entries = new Map<string, VaultEntry>()
  const refresh = async () => { entries = new Map((await platform.listVault()).map((entry) => [entry.path, entry])) }
  await refresh()
  const vault: BatchVault = {
    platform,
    index: { entry: (path) => entries.get(path), hasFile: (path) => entries.has(path) },
    async save(path, content) { await platform.writeText(path, content, entries.get(path)); await refresh() },
    async trash(path) { await platform.trash(path); await refresh() },
    async rename(from, to) { await platform.rename(from, to); await refresh() },
    async restoreTrash(path, target) { await platform.restoreTrash!(path, target); await refresh() },
  }
  const conflicts = () => findSyncConflicts(entries.keys())
  const text = async (path: string) => (await platform.readTexts([path]))[path]
  return { vault, platform, conflicts, text, has: (path: string) => entries.has(path) }
}

const fresh = (label: string): BatchResult => ({ label, done: 0, skipped: 0, failed: [], steps: [] })

describe("lote de conflitos no cofre", () => {
  const files = {
    "Lote/Iguais.md": "# Iguais\nlinha\n",
    [`Lote/Iguais${COPY}.md`]: "# Iguais\r\nlinha\r\n",
    "Lote/Juntar.md": "# Juntar\nA\nB\nC\nsó aqui\n",
    [`Lote/Juntar${COPY}.md`]: "# Juntar\nsó lá\nA\nB\nC\n",
    "Lote/Choque.md": "# Choque\nversão do PC\n",
    [`Lote/Choque${COPY}.md`]: "# Choque\nversão do celular\n",
    [`Lote/Sumiu${COPY}.md`]: "# Sumiu\n",
    "Lote/mapa.png": png(1),
    [`Lote/mapa${COPY}.png`]: png(2),
  }

  it("aplica as sugestões, deixa os choques e desfaz tudo", async () => {
    const cofre = await memoryVault(files)
    const before = Object.fromEntries(await Promise.all(Object.keys(files).filter((path) => path.endsWith(".md")).map(async (path) => [path, await cofre.text(path)])))
    const batch = await runBatch(cofre.vault, "sugestoes", cofre.conflicts(), fresh("Aplicar as sugestões"))
    expect(batch).toMatchObject({ done: 4, skipped: 1, failed: [] })
    expect(await cofre.text("Lote/Juntar.md")).toBe("# Juntar\nsó lá\nA\nB\nC\nsó aqui\n")
    expect(await cofre.text("Lote/Sumiu.md")).toBe("# Sumiu\n")
    expect(cofre.conflicts().map((conflict) => conflict.originalPath)).toEqual(["Lote/Choque.md"])
    // A imagem do original é mais nova que a da cópia (a hora vem do nome): fica o original.
    expect(await cofre.platform.readBinary("Lote/mapa.png")).toEqual(png(1))
    const trash = (await cofre.platform.listTrash!()).map((entry) => entry.path)
    expect(trash).toEqual(expect.arrayContaining([`.trash/Iguais${COPY}.md`, `.trash/Juntar${COPY}.md`, `.trash/mapa${COPY}.png`]))
    expect(batch.steps.every((step) => step.kind !== "copy" || step.trash)).toBe(true)

    const undone = await undoBatch(cofre.vault, batch.steps)
    expect(undone.failed).toEqual([])
    for (const [path, text] of Object.entries(before)) expect(await cofre.text(path)).toBe(text)
    expect(cofre.has("Lote/Sumiu.md")).toBe(false)
    expect(cofre.conflicts()).toHaveLength(5)
  })

  it("mesclar todos marca o trecho em choque; desfazer não mexe numa nota mudada depois", async () => {
    const cofre = await memoryVault(files)
    const choque = cofre.conflicts().filter((conflict) => conflict.originalPath === "Lote/Choque.md")
    const batch = await runBatch(cofre.vault, "mesclar", choque, fresh("Mesclar todos"))
    const merged = await cofre.text("Lote/Choque.md")
    expect(merged).toContain("> [!conflito] Os dois aparelhos mudaram este trecho")
    expect(merged).toContain("> versão do PC")
    expect(merged).toContain("> **Cópia do aparelho 8C41D2E:**")
    await cofre.vault.save("Lote/Choque.md", `${merged}\neditei depois\n`)
    const undone = await undoBatch(cofre.vault, batch.steps)
    expect(undone.failed).toEqual(["Lote/Choque.md: mudou depois do lote"])
    expect(cofre.has(`Lote/Choque${COPY}.md`)).toBe(true)
  })

  it("ficar com as cópias troca a imagem e manda o original para a lixeira; desfazer devolve as duas", async () => {
    const cofre = await memoryVault(files)
    const mapa = cofre.conflicts().filter((conflict) => conflict.originalPath === "Lote/mapa.png")
    const batch = await runBatch(cofre.vault, "copias", mapa, fresh("Ficar com as cópias"))
    expect(await cofre.platform.readBinary("Lote/mapa.png")).toEqual(png(2))
    expect(cofre.has(`Lote/mapa${COPY}.png`)).toBe(false)
    expect((await cofre.platform.listTrash!()).map((entry) => entry.path)).toContain(".trash/mapa.png")
    expect((await undoBatch(cofre.vault, batch.steps)).failed).toEqual([])
    expect(await cofre.platform.readBinary("Lote/mapa.png")).toEqual(png(1))
    expect(await cofre.platform.readBinary(`Lote/mapa${COPY}.png`)).toEqual(png(2))
  })

  it("para depois do arquivo atual quando pedem", async () => {
    const cofre = await memoryVault(files)
    let calls = 0
    const batch = await runBatch(cofre.vault, "mais-nova", cofre.conflicts(), fresh("Ficar com a mais nova"), { shouldStop: () => calls >= 2, onProgress: () => { calls++ } })
    expect(batch.done).toBe(2)
    expect(cofre.conflicts()).toHaveLength(3)
  })
})
