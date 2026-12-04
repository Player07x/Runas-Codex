import { describe, expect, it } from "vitest"
import type { IncomingRequest, SyncReply } from "../core/sync/protocol"
import type { SyncBridge } from "./bridge"
import { createElectronSyncShell } from "./electron-sync"

/** Ponte de mentira: registra as chamadas e deixa o teste disparar relógios, faróis e pedidos de fora. */
function fakeBridge() {
  const calls: unknown[][] = []
  let timer: ((id: number) => void) | null = null
  let serve: ((session: number, request: IncomingRequest) => Promise<SyncReply | undefined>) | null = null
  const beacons = new Set<(message: string, host: string) => void>()
  let nextSession = 0
  const record = (name: string) => async (...args: unknown[]) => { calls.push([name, ...args]) }
  const bridge = {
    identity: async () => ({ device: "a".repeat(64), name: "Notebook", platform: "linux" }),
    forVault: async () => ++nextSession,
    loadState: async (...args: unknown[]) => { calls.push(["loadState", ...args]); return null },
    saveState: record("saveState"),
    list: async (...args: unknown[]) => { calls.push(["list", ...args]); return [] },
    hash: async () => ({}),
    download: async () => ({ size: 1, mtime: 1 }),
    copy: async () => ({ size: 1, mtime: 1 }),
    trash: record("trash"),
    keep: record("keep"),
    listen: async (...args: unknown[]) => { calls.push(["listen", ...args]); return { port: 30210 } },
    close: record("close"),
    announce: record("announce"),
    onBeacon: (listener: (message: string, host: string) => void) => {
      calls.push(["hear", true])
      beacons.add(listener)
      return () => { calls.push(["hear", false]); beacons.delete(listener) }
    },
    serve: (handler: typeof serve) => { serve = handler; return () => { serve = null } },
    request: async () => ({ status: 200, body: {} }),
    addresses: async () => ["192.168.0.11"],
    setTimer: record("setTimer"),
    clearTimer: record("clearTimer"),
    onTimer: (listener: (id: number) => void) => { timer = listener; return () => { timer = null } },
  } as unknown as SyncBridge
  return { bridge, calls, fire: (id: number) => timer?.(id), incoming: (session: number, request: IncomingRequest) => serve!(session, request), beacon: (message: string, host: string) => { for (const listener of beacons) listener(message, host) } }
}

const request: IncomingRequest = { method: "GET", path: "/sync/v1/pair/status", peer: "b".repeat(64), address: "192.168.0.12" }

describe("casca da sincronização no desktop, vista da janela", () => {
  it("prende cada serviço a uma sessão do cofre e manda a sessão em cada pedido do cofre", async () => {
    const { bridge, calls } = fakeBridge()
    const shell = createElectronSyncShell(bridge)
    const bound = await shell.forVault!()
    expect(bound.forVault).toBeUndefined()
    await bound.vault.list()
    await bound.loadState("vault", "indice")
    await bound.saveState("device", "aparelhos", "{}")
    expect(calls).toEqual([["list", 1], ["loadState", 1, "vault", "indice"], ["saveState", 1, "device", "aparelhos", "{}"]])
    expect(createElectronSyncShell(bridge)).toBe(shell)
  })

  it("usa o relógio do processo principal, que segue andando com a janela na bandeja", async () => {
    const { bridge, calls, fire } = fakeBridge()
    const timers = createElectronSyncShell(bridge).timers!
    const fired: string[] = []
    const first = timers.set(() => fired.push("primeiro"), 300)
    timers.set(() => fired.push("segundo"), 600_000)
    timers.clear(first)
    expect(calls).toEqual([["setTimer", 1, 300], ["setTimer", 2, 600_000], ["clearTimer", 1]])
    fire(1)
    fire(2)
    fire(2)
    expect(fired).toEqual(["segundo"])
  })

  it("entrega o pedido de um par ao serviço da sessão que ligou o servidor e deixa as outras sessões para o dono", async () => {
    const { bridge, calls, incoming } = fakeBridge()
    const shell = createElectronSyncShell(bridge)
    const old = await shell.forVault!(), current = await shell.forVault!()
    await old.listen(async () => ({ status: 200, body: { quem: "antigo" } }))
    await current.listen(async () => ({ status: 200, body: { quem: "atual" } }))
    await old.close()
    expect(await incoming(2, request)).toEqual({ status: 200, body: { quem: "atual" } })
    // A sessão fechada não é mais desta casca: ela não responde, e outro ouvinte (o `--smoke`) ou o tempo do processo
    // principal (503) fecham o pedido. Responder 503 aqui atropelava o dono de verdade.
    expect(await incoming(1, request)).toBeUndefined()
    expect(await incoming(7, request)).toBeUndefined()
    expect(calls.filter(call => call[0] === "listen" || call[0] === "close")).toEqual([["listen", 1], ["listen", 2], ["close", 1]])
  })

  it("liga um ouvido só para o farol e o desliga quando o último serviço sai", async () => {
    const { bridge, calls, beacon } = fakeBridge()
    const shell = createElectronSyncShell(bridge)
    const heard: string[] = []
    const stopA = shell.onBeacon(message => heard.push(`a:${message}`))
    const stopB = shell.onBeacon(message => heard.push(`b:${message}`))
    beacon("oi", "192.168.0.12")
    stopA()
    beacon("de novo", "192.168.0.12")
    stopB()
    expect(heard).toEqual(["a:oi", "b:oi", "b:de novo"])
    expect(calls.filter(call => call[0] === "hear")).toEqual([["hear", true], ["hear", false]])
  })
})
