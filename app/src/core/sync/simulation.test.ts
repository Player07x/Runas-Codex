import { describe, expect, it } from "vitest"
import { SyncEngine } from "./engine"
import { directVault, MemorySyncStore, memoryVault, type MemorySyncVault, sha256Hex } from "./test-helpers"
import type { DeviceId } from "./types"

/**
 * Simulação de três aparelhos (notebook, desktop, celular) com edições, criações, renomeações e exclusões aleatórias,
 * e rodadas entre pares em ordem aleatória, inclusive pela metade (só um lado puxa). No fim, depois de todos se
 * encontrarem, os três cofres precisam ser iguais e nenhuma versão pode sumir: todo conteúdo que alguém escreveu e
 * que ninguém substituiu ou apagou de propósito está em algum cofre (no lugar ou como cópia de conflito) ou na
 * lixeira de algum aparelho.
 */
const DEVICES: DeviceId[] = ["1".repeat(64), "2".repeat(64), "3".repeat(64)]
const POOL = ["Notas/Sessão 1.md", "Notas/Sessão 2.md", "Notas/Ideias.md", "Wikis/Mundo/Aldren.md", "Wikis/Mundo/Mapa.png", "Campanhas/Ordem/Missões.md", "Livros/Livro/Capítulo 1.md", ".runas/mesas/m1/mesa.json", ".runas/mesas/m1/cenas/c1.json"]

function random(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

async function simulate(seed: number, operations: number, phoneWithoutWorlds = false) {
  const rand = random(seed), pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]
  const network = new Map<DeviceId, MemorySyncVault>()
  let time = Date.UTC(2026, 11, 3, 12)
  const clock = () => (time += 1000)
  const devices = await Promise.all(DEVICES.map(async id => {
    const vault = memoryVault(id, network, clock)
    const engine = await SyncEngine.open(id, directVault(vault), new MemorySyncStore(), { includeWorlds: !(phoneWithoutWorlds && id === DEVICES[2]), now: () => time })
    vault.onChange = () => engine.markDirty()
    return { vault, engine }
  }))
  const written = new Set<string>(), superseded = new Set<string>()
  let counter = 0
  const failures: string[] = []
  const pull = async (x: (typeof devices)[number], y: (typeof devices)[number]) => {
    const result = await x.engine.pull(y.engine.asPeer(), { allowMassDeletion: true })
    if (result.status === "done") failures.push(...result.failed.map(item => `${item.path}: ${item.error}`))
  }

  for (let step = 0; step < operations; step++) {
    const device = pick(devices), files = [...device.vault.files.keys()], roll = rand()
    if (roll < 0.35) {
      const path = files.length && rand() < 0.6 ? pick(files) : pick(POOL)
      const old = device.vault.files.get(path)
      if (old) superseded.add(sha256Hex(old.bytes))
      const content = `conteúdo ${++counter} (${path})`
      written.add(sha256Hex(new TextEncoder().encode(content)))
      device.vault.write(path, content)
    } else if (roll < 0.45 && files.length) {
      const path = pick(files)
      superseded.add(sha256Hex(device.vault.files.get(path)!.bytes))
      device.vault.remove(path)
    } else if (roll < 0.52 && files.length) {
      const from = pick(files), to = pick(POOL)
      if (!from.startsWith(".runas/") && !to.startsWith(".runas/")) device.vault.rename(from, to)
    } else {
      const [x, y] = [pick(devices), pick(devices)]
      if (x === y) continue
      await pull(x, y)
      if (rand() < 0.7) await pull(y, x)
    }
  }

  // Todos se encontram até nada mais mudar.
  for (let pass = 0; pass < 8; pass++) {
    const before = JSON.stringify(devices.map(device => device.vault.snapshot()))
    for (const x of devices) for (const y of devices) if (x !== y) await pull(x, y)
    if (JSON.stringify(devices.map(device => device.vault.snapshot())) === before && new Set(devices.map(device => JSON.stringify(device.vault.snapshot()))).size === 1) break
  }

  const snapshots = devices.map(device => device.vault.snapshot())
  const kept = new Set([...snapshots.flatMap(snapshot => Object.values(snapshot)), ...devices.flatMap(device => device.vault.trashed.map(item => sha256Hex(item.bytes)))])
  const lost = [...written].filter(hash => !superseded.has(hash) && !kept.has(hash))
  return { snapshots, lost, failures }
}

// Durante o desenvolvimento rodaram 4.000 sementes curtas e 300 longas sem nenhuma falha; aqui fica uma amostra.
describe("simulação de três aparelhos", () => {
  it("todos chegam ao mesmo cofre e nenhuma versão some", async () => {
    for (let seed = 1; seed <= 250; seed++) {
      const { snapshots, lost, failures } = await simulate(seed, 60)
      expect(snapshots[1], `semente ${seed}`).toEqual(snapshots[0])
      expect(snapshots[2], `semente ${seed}`).toEqual(snapshots[0])
      expect(lost, `semente ${seed}`).toEqual([])
      expect(failures, `semente ${seed}`).toEqual([])
    }
  })

  it("com o celular sem as mesas do VTT, o resto continua igual nos três", async () => {
    const notWorld = (snapshot: Record<string, string>) => Object.fromEntries(Object.entries(snapshot).filter(([path]) => !path.startsWith(".runas/")))
    for (let seed = 300; seed < 400; seed++) {
      const { snapshots, lost, failures } = await simulate(seed, 60, true)
      expect(snapshots[1], `semente ${seed}`).toEqual(snapshots[0])
      expect(notWorld(snapshots[2]), `semente ${seed}`).toEqual(notWorld(snapshots[0]))
      expect(lost, `semente ${seed}`).toEqual([])
      expect(failures, `semente ${seed}`).toEqual([])
    }
  })

  it("rodadas longas, com muitos conflitos, também convergem", async () => {
    for (let seed = 1000; seed < 1015; seed++) {
      const { snapshots, lost, failures } = await simulate(seed, 400)
      expect(new Set(snapshots.map(snapshot => JSON.stringify(snapshot))).size, `semente ${seed}`).toBe(1)
      expect(lost, `semente ${seed}`).toEqual([])
      expect(failures, `semente ${seed}`).toEqual([])
    }
  })
})
