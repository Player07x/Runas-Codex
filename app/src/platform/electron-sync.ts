import type { IncomingRequest, SyncReply } from "../core/sync/protocol"
import type { Timers } from "../core/sync/service"
import type { ShellVault, SyncShell } from "../core/sync/shell"
import type { FileStat } from "../core/sync/types"
import type { SyncBridge } from "./bridge"

/**
 * A casca da sincronização no desktop, vista da janela (U126, ADR 0040): cada método vai ao processo principal pela
 * ponte (`window.runasCodex.sync`), onde ficam a rede, o farol e o disco. O relógio também é o de lá: com a janela
 * escondida na bandeja, o Chromium desacelera os timers dela, e as esperas e a rodada periódica não podem depender
 * disso. `forVault` prende cada serviço ao cofre aberto quando ele começou.
 */

type Handler = (request: IncomingRequest) => Promise<SyncReply>

let shared: { bridge: SyncBridge; shell: SyncShell } | null = null

export function createElectronSyncShell(bridge: SyncBridge): SyncShell {
  // Uma por janela: os ouvintes da ponte (pedidos, faróis, relógios) não se repetem.
  if (shared?.bridge === bridge) return shared.shell

  const callbacks = new Map<number, () => void>()
  let nextTimer = 0
  bridge.onTimer(id => {
    const callback = callbacks.get(id)
    callbacks.delete(id)
    callback?.()
  })
  const timers: Timers = {
    set(callback, ms) {
      const id = ++nextTimer
      callbacks.set(id, callback)
      void bridge.setTimer(id, ms).catch(() => {
        // Sem o processo principal (janela fechando): o relógio da própria janela, que pelo menos dispara.
        if (callbacks.delete(id)) setTimeout(callback, ms)
      })
      return id
    },
    clear(handle) {
      if (typeof handle === "number" && callbacks.delete(handle)) void bridge.clearTimer(handle).catch(() => undefined)
    },
  }

  // Um ouvido só no processo principal, repartido entre os serviços que pedirem.
  const beaconListeners = new Set<(message: string, host: string) => void>()
  let stopHearing: (() => void) | null = null
  const onBeacon = (listener: (message: string, host: string) => void) => {
    beaconListeners.add(listener)
    stopHearing ??= bridge.onBeacon((message, host) => { for (const item of [...beaconListeners]) item(message, host) })
    return () => {
      beaconListeners.delete(listener)
      if (!beaconListeners.size && stopHearing) { stopHearing(); stopHearing = null }
    }
  }

  // O pedido de um par vai ao serviço da sessão que ligou o servidor. Sessão que não é desta casca fica sem resposta
  // daqui: outro ouvinte (o `--smoke`) pode ser o dono, e a primeira resposta que chega é a que vale.
  const handlers = new Map<number, Handler>()
  bridge.serve((session, request) => handlers.get(session)?.(request) ?? Promise.resolve(undefined))

  const make = (session: number): SyncShell => {
    const vault: ShellVault = {
      list: () => bridge.list(session),
      ...(bridge.listPaths ? { listPaths: (paths: string[]) => bridge.listPaths!(session, paths) } : {}),
      hash: paths => bridge.hash(session, paths),
      download: (file, target, expected) => bridge.download(session, file, target, expected),
      copy: (from, to, hash, expectedFrom, expected) => bridge.copy(session, from, to, hash, expectedFrom, expected),
      trash: (path, expected) => bridge.trash(session, path, expected),
      keep: file => bridge.keep(session, file),
      ...(bridge.readTexts ? { readTexts: (paths: string[]) => bridge.readTexts!(session, paths) } : {}),
      ...(bridge.writeText ? { writeText: (path: string, text: string, expected: FileStat) => bridge.writeText!(session, path, text, expected) } : {}),
    }
    return {
      identity: () => bridge.identity(),
      loadState: (scope, name) => bridge.loadState(session, scope, name),
      saveState: (scope, name, text) => bridge.saveState(session, scope, name, text),
      vault,
      async listen(handler) {
        handlers.set(session, handler)
        return bridge.listen(session)
      },
      async close() {
        handlers.delete(session)
        await bridge.close(session)
      },
      announce: message => bridge.announce(message),
      onBeacon,
      request: (target, request) => bridge.request(target, request),
      addresses: () => bridge.addresses(),
      timers,
      ...(bridge.probe ? { probe: (address: string) => bridge.probe!(address) } : {}),
      ...(bridge.resolve ? { resolve: (name: string) => bridge.resolve!(name) } : {}),
      ...(session === 0 ? { forVault: async () => make(await bridge.forVault()) } : {}),
    }
  }

  const shell = make(0)
  shared = { bridge, shell }
  return shell
}
