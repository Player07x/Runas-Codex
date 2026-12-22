import { describe, expect, it } from "vitest"
import { trayOnPairing, trayStatus } from "./background"
import type { PeerStatus, SyncStatus } from "./service"
import type { DeviceId } from "./types"

const NOW = new Date(2026, 11, 21, 14, 32).getTime()
const MINUTE = 60_000

function peer(name: string, extra: Partial<PeerStatus> = {}): PeerStatus {
  return { device: `id-${name}` as DeviceId, name, platform: "android", addresses: [], pairedAt: 0, lastSync: NOW - 5 * MINUTE, online: true, address: null, syncing: false, error: null, paused: null, last: null, ...extra }
}

function status(peers: PeerStatus[]): SyncStatus {
  return { identity: { device: "id-aqui" as DeviceId, name: "PC", platform: "linux" }, folder: "pasta", auto: true, listening: true, peers, discovered: [], pairing: null, problems: [] }
}

describe("estado da sincronização na bandeja", () => {
  it("diz o mesmo que a linha de estado e oferece “Sincronizar agora”", () => {
    expect(trayStatus(status([peer("Celular")]), NOW, { readOnly: false })).toEqual({ title: "Sincronizado", detail: "há 5 min · Celular", syncNow: true })
  })

  it("com o outro aparelho desligado, diz que não há ninguém por perto", () => {
    expect(trayStatus(status([peer("Celular", { online: false })]), NOW, { readOnly: false })?.title).toBe("Nenhum aparelho por perto")
  })

  it("sem par, a bandeja não fala da sincronização", () => {
    expect(trayStatus(status([]), NOW, { readOnly: false })).toBeNull()
    expect(trayStatus(null, NOW, { readOnly: false })).toBeNull()
  })

  it("sem a primeira rodada, ou com o cofre só para leitura, não oferece “Sincronizar agora”", () => {
    expect(trayStatus(status([peer("Celular", { lastSync: null })]), NOW, { readOnly: false })).toMatchObject({ title: "Falta a primeira rodada", syncNow: false })
    expect(trayStatus(status([peer("Celular")]), NOW, { readOnly: true })?.syncNow).toBe(false)
  })
})

describe("a bandeja liga ao parear o primeiro aparelho", () => {
  const off = { trayOn: false, done: false }

  it("liga quando o primeiro par aparece nesta sessão", () => {
    expect(trayOnPairing(0, 1, off)).toBe("enable")
  })

  it("com a bandeja já ligada, só guarda que a decisão foi tomada", () => {
    expect(trayOnPairing(0, 1, { trayOn: true, done: false })).toBe("mark")
  })

  it("quem já tinha par ao abrir o app não tem a bandeja ligada sozinha", () => {
    expect(trayOnPairing(null, 2, off)).toBe("mark")
  })

  it("liga uma vez só: depois respeita o que a pessoa escolher", () => {
    expect(trayOnPairing(0, 1, { trayOn: false, done: true })).toBeNull()
  })

  it("sem par, ou com um segundo par, não muda nada", () => {
    expect(trayOnPairing(null, 0, off)).toBeNull()
    expect(trayOnPairing(0, 0, off)).toBeNull()
    expect(trayOnPairing(1, 2, off)).toBeNull()
  })
})
