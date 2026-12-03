import { describe, expect, it } from "vitest"
import { conflictPath, shortDevice } from "./sync/paths"
import { detectSyncConflict, findSyncConflicts, syncConflictDetails } from "./sync-conflicts"

describe("sync conflicts", () => {
  it("maps Syncthing copies to the original note", () => {
    expect(detectSyncConflict("Notas/Regra.sync-conflict-20261022-030000-laptop.md")).toEqual({
      path: "Notas/Regra.sync-conflict-20261022-030000-laptop.md",
      originalPath: "Notas/Regra.md",
      provider: "syncthing",
    })
  })

  it("recognizes Obsidian Sync names and ignores ordinary files", () => {
    expect(detectSyncConflict("Regra (conflicted copy).md")?.originalPath).toBe("Regra.md")
    expect(detectSyncConflict("Regra.sync-conflict-2026-10-22.md")?.provider).toBe("obsidian-sync")
    expect(detectSyncConflict("Regra.md")).toBeNull()
    expect(findSyncConflicts(["a.md", "b.sync-conflict-20261022-030000-phone.md"])).toHaveLength(1)
  })

  it("lê a data e o aparelho do nome da cópia do Syncthing", () => {
    const details = syncConflictDetails("Notas/Regra.sync-conflict-20261022-031500-CELULAR.md")
    expect(details.device).toBe("CELULAR")
    expect(details.at?.getHours()).toBe(3)
    expect(details.at?.getMinutes()).toBe(15)
    expect(details.at?.getDate()).toBe(22)
    expect(syncConflictDetails("Regra (conflicted copy).md")).toEqual({})
  })

  it("reconhece a cópia do Runas-Codex e diz de qual aparelho pareado ela veio", () => {
    const celular = "8c41d2e" + "f".repeat(57)
    const devices = new Map([[shortDevice(celular), "Celular"]])
    const path = conflictPath("Notas/Sessão 12.md", Date.UTC(2026, 11, 3, 17, 5, 12), celular)
    expect(path).toBe("Notas/Sessão 12.sync-conflict-20261203-170512-8C41D2E.md")
    expect(detectSyncConflict(path, devices)).toEqual({ path, originalPath: "Notas/Sessão 12.md", provider: "runas-codex", deviceName: "Celular" })
    expect(findSyncConflicts(["Notas/Sessão 12.md", path], devices).map((conflict) => conflict.deviceName)).toEqual(["Celular"])
  })

  it("sem conhecer o aparelho, só o id com 0, 1, 8 ou 9 é com certeza do Runas-Codex (o do Syncthing não tem)", () => {
    expect(detectSyncConflict("a.sync-conflict-20261203-170512-8C41D2E.md")).toMatchObject({ provider: "runas-codex" })
    expect(detectSyncConflict("a.sync-conflict-20261203-170512-8C41D2E.md")?.deviceName).toBeUndefined()
    // Só letras de A a F e dígitos de 2 a 7: pode ser do Syncthing, a não ser que seja um aparelho pareado.
    expect(detectSyncConflict("a.sync-conflict-20261203-170512-ABC2DEF.md")?.provider).toBe("syncthing")
    expect(detectSyncConflict("a.sync-conflict-20261203-170512-ABC2DEF.md", new Map([["ABC2DEF", "Desktop"]]))).toMatchObject({ provider: "runas-codex", deviceName: "Desktop" })
    expect(detectSyncConflict("a.sync-conflict-20261203-170512-7HQX2LM.md")?.provider).toBe("syncthing")
  })

  it("lê a hora do nome da cópia do Runas-Codex em UTC, e a do Syncthing na hora local", () => {
    const path = "Notas/Sessão 12.sync-conflict-20261203-170512-8C41D2E.md"
    expect(syncConflictDetails(path, "runas-codex")).toEqual({ at: new Date(Date.UTC(2026, 11, 3, 17, 5, 12)), device: "8C41D2E" })
    expect(syncConflictDetails(path, "syncthing").at?.getTime()).toBe(new Date(2026, 11, 3, 17, 5, 12).getTime())
  })
})
