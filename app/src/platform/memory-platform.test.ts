import type { VaultChange } from "./platform"
import { createMemoryPlatform } from "./memory-platform"

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])

describe("plataforma em memória: anexos", () => {
  it("grava, lê, mostra por blob: e segue as regras do texto", async () => {
    const platform = createMemoryPlatform()
    const existing = (await platform.listVault("Anexos/")).map(entry => entry.path)
    const created = await platform.writeBinary("Anexos/mapa.png", png, null)
    expect(created).toMatchObject({ path: "Anexos/mapa.png", size: png.length })
    expect(await platform.readBinary("Anexos/mapa.png")).toEqual(png)
    expect(platform.fileUrl("Anexos/mapa.png")).toMatch(/^blob:/)
    expect((await platform.listVault("Anexos/")).map((e) => e.path)).toEqual([...existing, "Anexos/mapa.png"])
    await expect(platform.writeBinary("Anexos/mapa.png", png, null)).rejects.toThrow("Já existe")
    await expect(platform.writeBinary("Anexos/mapa.png", png, { ...created, size: 1 })).rejects.toThrow("mudou fora do app")
    await expect(platform.writeBinary(".obsidian/x.png", png, null)).rejects.toThrow("ocultos")
    expect(await platform.writeBinary("Anexos/mapa.png", png.slice(), created)).toEqual(created)
  })

  it("renomear leva os bytes junto; somente leitura recusa", async () => {
    const platform = createMemoryPlatform()
    await platform.writeBinary("capa.png", png, null)
    await platform.rename("capa.png", "Livros/capa.png")
    expect(await platform.readBinary("Livros/capa.png")).toEqual(png)
    await platform.setWritable(false)
    await expect(platform.writeBinary("outra.png", png, null)).rejects.toThrow("somente leitura")
  })
})

describe("plataforma em memória: sincronização (1.10)", () => {
  it("o navegador acha o Desktop de exemplo, pareia, e a nota dele chega como mudança de fora", async () => {
    const { SyncService } = await import("../core/sync/service")
    const platform = createMemoryPlatform()
    const changes: VaultChange[] = []
    platform.watch(list => changes.push(...list))
    const service = await SyncService.open(await platform.syncShell!(), { app: "1.10.0", includeWorlds: true, auto: false, vpn: false, pollMs: 1 })
    await new Promise(resolve => setTimeout(resolve, 1))
    const [desktop] = service.status().discovered
    expect(desktop).toMatchObject({ name: "Desktop de exemplo", platform: "windows" })
    await service.pair(desktop!)
    expect(service.status().pairing).toMatchObject({ stage: "comparing", code: expect.stringMatching(/^\d{6}$/) })
    await service.answerPairing(true) // o desktop de exemplo confirma sozinho
    expect(service.status().pairing?.stage).toBe("paired")
    await service.firstSync(desktop!.device)
    expect(service.status().peers[0]).toMatchObject({ name: "Desktop de exemplo", error: null })
    expect((await platform.readTexts(["Notas/Do desktop de exemplo.md"]))["Notas/Do desktop de exemplo.md"]).toMatch(/chegou do “Desktop de exemplo”/)
    expect(changes).toContainEqual({ type: "changed", entry: expect.objectContaining({ path: "Notas/Do desktop de exemplo.md" }) })
    await service.close()
  })
})
