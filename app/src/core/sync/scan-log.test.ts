import { afterEach, describe, expect, it } from "vitest"
import { buildReport } from "../error-report"
import { SyncEngine } from "./engine"
import { recentSyncScans, recordSyncIndexSave, recordSyncScan, resetSyncScanLog, syncScanReport, syncScanTotals } from "./scan-log"
import { directVault, MemorySyncStore, memoryVault, type MemorySyncVault } from "./test-helpers"
import type { DeviceId } from "./types"

const A = "a".repeat(64)

afterEach(resetSyncScanLog)

describe("Registro das varreduras (1.11, D1)", () => {
  it("guarda só as dez últimas e conta todas", () => {
    for (let n = 0; n < 12; n++) recordSyncScan({ at: n, ms: n * 10, kind: "full", files: 100, changed: 0 })
    recordSyncScan({ at: 99, ms: 3, kind: "paths", files: 1, changed: 1 })
    recordSyncIndexSave()
    expect(recentSyncScans()).toHaveLength(10)
    expect(recentSyncScans().at(-1)).toMatchObject({ kind: "paths", files: 1 })
    expect(syncScanTotals()).toEqual({ full: 12, paths: 1, saves: 1 })
  })

  it("entra no relatório com a duração de cada varredura, sem nomes de arquivo", () => {
    expect(syncScanReport()).toEqual([])
    recordSyncScan({ at: Date.UTC(2026, 11, 4, 15), ms: 1234.4, kind: "full", files: 10044, changed: 2 })
    const lines = syncScanReport()
    expect(lines[0]).toContain("1 varredura(s) do cofre inteiro")
    expect(lines.at(-1)).toMatch(/cofre inteiro: 10\.044 arquivo\(s\) em 1\.234 ms, 2 mudaram/)
    const report = buildReport({ version: "1.11.0", system: "Linux", screen: "1×1", route: "/", errors: [], sync: lines }, "")
    expect(report).toContain("## Sincronização: últimas varreduras")
    expect(buildReport({ version: "1.11.0", system: "Linux", screen: "1×1", route: "/", errors: [] }, "")).not.toContain("Sincronização")
  })

  it("o motor avisa cada varredura e cada gravação do índice", async () => {
    const network = new Map<DeviceId, MemorySyncVault>()
    let time = Date.UTC(2026, 11, 4, 12)
    const vault = memoryVault(A, network, () => (time += 1000))
    vault.write("Notas/a.md", "a")
    const engine = await SyncEngine.open(A, directVault(vault), new MemorySyncStore(), { includeWorlds: true, now: () => time, onScan: recordSyncScan, onSave: recordSyncIndexSave })
    await engine.scan()
    // D2: a varredura não grava o índice; quem grava é a rodada, o par pedindo ou o tempo sem mudanças.
    expect(engine.metrics().saves).toBe(0)
    await engine.flush()
    expect(recentSyncScans()).toEqual([expect.objectContaining({ kind: "full", files: 1, changed: 1 })])
    expect(engine.metrics()).toMatchObject({ fullScans: 1, pathScans: 0, saves: 1, hashed: 1 })
    expect(syncScanTotals().saves).toBe(1)
  })
})
