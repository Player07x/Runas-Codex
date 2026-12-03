import { describe, expect, it } from "vitest"
import { otherSynchronizer, previewPull } from "./preview"
import { createIndex } from "./sync-index"
import type { SyncIndex, VersionVector, WireRecord } from "./types"

const L = "a".repeat(64), R = "b".repeat(64)
const h = (digit: string) => digit.repeat(64)

function mine(index: SyncIndex, path: string, hash: string | null, version: VersionVector, size = 10, mtime = 1) {
  index.records.set(path, { path, hash, size, mtime, version, origin: L, seq: ++index.seq, stat: hash ? { size, mtime } : null, ...(hash ? {} : { deletedAt: 1 }) })
}
const theirs = (path: string, hash: string | null, version: VersionVector, seq: number, size = 10, mtime = 1): WireRecord =>
  ({ path, hash, size, mtime, version, origin: R, seq, ...(hash ? {} : { deletedAt: 1 }) })

describe("prévia da primeira rodada", () => {
  it("conta o que chega, o que vai, o que é igual, os conflitos e a lixeira, sem mexer no índice", () => {
    const index = createIndex(L, "indice-l")
    mine(index, "Notas/Igual.md", h("1"), { [L]: 1 })
    mine(index, "Notas/Briga.md", h("2"), { [L]: 1 }, 10, 5)
    mine(index, "Notas/Só aqui.md", h("5"), { [L]: 1 }, 7)
    mine(index, "Notas/Apagada lá.md", h("6"), { [L]: 1 }, 3)
    mine(index, "Notas/Velha.md", h("7"), { [L]: 1 })
    const before = JSON.stringify([...index.records])
    const incoming = [
      theirs("Notas/Igual.md", h("1"), { [R]: 1 }, 1),
      theirs("Notas/Briga.md", h("3"), { [R]: 1 }, 2, 10, 9),
      theirs("Notas/Nova.md", h("4"), { [R]: 1 }, 3, 100),
      theirs("Notas/Apagada lá.md", null, { [R]: 1 }, 4), // lápide sem ver a versão daqui: o editado ganha
      theirs("Notas/Velha.md", null, { [L]: 1, [R]: 1 }, 5), // apagada depois de ver a versão daqui: lixeira
      theirs(".obsidian/app.json", h("9"), { [R]: 1 }, 6),
      theirs("Notas/Nova.md", h("8"), { [R]: 2 }, 7, 120), // mudou de novo entre uma página e outra
    ]
    expect(previewPull(index, incoming, { includeWorlds: true })).toEqual({
      receive: { files: 1, bytes: 120 },
      send: { files: 2, bytes: 10 },
      equal: 1,
      conflicts: [{ path: "Notas/Briga.md", newer: "there", mtime: 9 }],
      trash: 1,
      problems: [],
    })
    expect(JSON.stringify([...index.records])).toBe(before)
  })

  it("sem as mesas do VTT, elas não entram na conta", () => {
    const index = createIndex(L, "indice-l")
    mine(index, ".runas/mesas/m1/mesa.json", h("1"), { [L]: 1 })
    const incoming = [theirs(".runas/mesas/m2/mesa.json", h("2"), { [R]: 1 }, 1)]
    const off = previewPull(index, incoming, { includeWorlds: false })
    expect([off.receive.files, off.send.files]).toEqual([0, 0])
    const on = previewPull(index, incoming, { includeWorlds: true })
    expect([on.receive.files, on.send.files]).toEqual([1, 1])
  })

  it("avisa quando o Syncthing ou o Obsidian Sync já cuidam do cofre", () => {
    expect(otherSynchronizer(["Notas/a.md", ".stfolder/syncthing-folder-1a2b.txt"])).toBe("Syncthing")
    expect(otherSynchronizer([".stignore"])).toBe("Syncthing")
    expect(otherSynchronizer([".obsidian/app.json", ".obsidian/sync.json"])).toBe("Obsidian Sync")
    expect(otherSynchronizer(["Notas/.stfolder.md", ".obsidian/app.json"])).toBeNull()
  })
})
