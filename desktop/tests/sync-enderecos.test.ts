import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { createServer, type Server, type Socket } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { SyncReply } from "../../app/src/core/sync/protocol"
import { SyncService, type Timers } from "../../app/src/core/sync/service"
import type { SyncShell } from "../../app/src/core/sync/shell"
import { SyncHost } from "../src/main/sync/host"
import { loadOrCreateCredentials } from "../src/main/sync/identity"
import { probeFailure, SyncClient, SyncServer } from "../src/main/sync/transport"

/**
 * U130 no desktop: a sonda TLS (ler o certificado de quem está no endereço sem mandar pedido), o nome digitado e dois
 * `SyncService` de verdade pareando pelo endereço e testando a conexão no loopback.
 */

const fast: Timers = { set: (callback, ms) => setTimeout(callback, ms >= 60_000 ? ms : 0), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }

let base: string
const cleanup: (() => Promise<unknown> | unknown)[] = []
beforeEach(async () => { base = await mkdtemp(join(tmpdir(), "runas-sync-enderecos-")) })
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step()
  await rm(base, { recursive: true, force: true })
})

const listening = (server: Server) => new Promise<number>(resolve => server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port)))

/** Um servidor TCP qualquer (outro programa na porta), fechado com as conexões no fim do teste. */
function tcp(onSocket: (socket: Socket) => void): Server {
  const sockets = new Set<Socket>()
  const server = createServer(socket => { sockets.add(socket); socket.on("error", () => undefined); onSocket(socket) })
  cleanup.push(() => { for (const socket of sockets) socket.destroy(); return new Promise(resolve => server.close(resolve)) })
  return server
}

describe("sonda TLS (U130)", () => {
  it("lê a impressão digital de quem está no endereço sem mandar nenhum pedido", async () => {
    const host = await loadOrCreateCredentials(join(base, "anfitriao")), guest = await loadOrCreateCredentials(join(base, "convidado"))
    const seen: unknown[] = []
    const server = await SyncServer.start({ credentials: host, handle: async (request): Promise<SyncReply> => { seen.push(request); return { status: 200, body: {} } }, locate: async path => path, host: "127.0.0.1", ports: [0] })
    cleanup.push(() => server.close())
    const client = new SyncClient(guest, { connect: 2000, message: 5000, stalled: 5000 })
    cleanup.push(() => client.close())
    expect(await client.probe(`127.0.0.1:${server.port}`)).toEqual({ ok: true, device: host.device })
    expect(seen).toEqual([])
  })

  it("diz por que não conectou: recusou, outro programa na porta, fora das faixas", async () => {
    const guest = await loadOrCreateCredentials(join(base, "convidado"))
    const client = new SyncClient(guest, { connect: 800, message: 5000, stalled: 5000 })
    cleanup.push(() => client.close())
    // Nada escuta na porta.
    const closed = createServer()
    const port = await listening(closed)
    await new Promise(resolve => closed.close(resolve))
    expect(await client.probe(`127.0.0.1:${port}`)).toEqual({ ok: false, failure: "refused" })
    // Um programa que responde texto em vez de TLS.
    const text = tcp(socket => socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"))
    expect(await client.probe(`127.0.0.1:${await listening(text)}`)).toMatchObject({ ok: false, failure: expect.stringMatching(/^(tls|closed)$/) })
    // Um programa que aceita a conexão e fica mudo: não é a sincronização.
    const mute = tcp(() => undefined)
    expect(await client.probe(`127.0.0.1:${await listening(mute)}`)).toEqual({ ok: false, failure: "tls" })
    expect(await client.probe("8.8.8.8:30210")).toEqual({ ok: false, failure: "address" })
    expect(await client.probe("notebook.local:30210")).toEqual({ ok: false, failure: "address" })
  })

  it("traduz os erros do sistema para os motivos que o núcleo explica", () => {
    const error = (code: string) => Object.assign(new Error(code), { code })
    expect(probeFailure(error("ECONNREFUSED"), false)).toEqual({ failure: "refused" })
    expect(probeFailure(error("ETIMEDOUT"), false)).toEqual({ failure: "timeout" })
    expect(probeFailure(error("EHOSTUNREACH"), false)).toEqual({ failure: "unreachable" })
    expect(probeFailure(error("ENETUNREACH"), false)).toEqual({ failure: "unreachable" })
    expect(probeFailure(error("ERR_SSL_WRONG_VERSION_NUMBER"), true)).toEqual({ failure: "tls" })
    expect(probeFailure(error("ECONNRESET"), true)).toEqual({ failure: "closed" })
    expect(probeFailure(error("EACCES"), false)).toEqual({ failure: "network", detail: "EACCES" })
  })

  it("procura o nome pelo resolvedor do sistema e recusa o que não é nome", async () => {
    const host = new SyncHost({ folder: join(base, "perfil"), root: () => null, write: async (_root, _path, task) => task(), host: "127.0.0.1", ports: [0] })
    cleanup.push(() => host.stop())
    expect(await host.resolve("localhost")).toEqual(expect.arrayContaining([expect.stringMatching(/^(127\.0\.0\.1|::1)$/)]))
    expect(await host.resolve("192.168.0.1")).toEqual([])
    expect(await host.resolve("não é nome")).toEqual([])
  })
})

/** A casca da janela sem o IPC, como em `sync-e2e.test.ts`, com a sonda e o nome. */
function shellOf(host: SyncHost): SyncShell {
  const make = (session: number): SyncShell => ({
    identity: () => host.identity(),
    loadState: (scope, name) => host.loadState(session, scope, name),
    saveState: (scope, name, text) => host.saveState(session, scope, name, text),
    vault: {
      list: () => host.list(session),
      hash: paths => host.hash(session, paths),
      download: (file, target, expected) => host.download(session, file, target, expected),
      copy: (from, to, hash, expectedFrom, expected) => host.copy(session, from, to, hash, expectedFrom, expected),
      trash: (path, expected) => host.trash(session, path, expected),
      keep: file => host.keep(session, file),
    },
    listen: handler => host.listen(session, handler),
    close: () => host.close(session),
    announce: message => host.announce(message),
    onBeacon: () => () => undefined,
    request: (target, request) => host.request(target, request),
    addresses: async () => ["127.0.0.1"],
    probe: address => host.probe(address),
    resolve: name => host.resolve(name),
    ...(session === 0 ? { forVault: async () => make(host.forVault()) } : {}),
  })
  return make(0)
}

async function device(name: string, files: Record<string, string> = {}) {
  const root = join(base, name, "cofre")
  await mkdir(root, { recursive: true })
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true })
    await writeFile(join(root, path), text)
  }
  const host = new SyncHost({
    folder: join(base, name, "perfil", "sincronizacao"),
    root: () => root,
    write: async (current, _path, task) => { if (current !== root) throw new Error("O cofre mudou durante a sincronização."); return task() },
    host: "127.0.0.1",
    ports: [0],
  })
  cleanup.push(() => host.stop())
  const service = await SyncService.open(shellOf(host), { app: "1.10.0", includeWorlds: true, auto: false, vpn: false, timers: fast, pollMs: 1 })
  cleanup.push(() => service.close())
  return { name, root, host, service }
}

describe("parear digitando o endereço e testar a conexão, com TLS de verdade", () => {
  it("o convidado digita o endereço do anfitrião, os dois veem o mesmo código e “Testar conexão” confere o certificado", async () => {
    const notebook = await device("notebook", { "Notas/Aldren.md": "# Aldren\n" }), desktop = await device("desktop")
    await notebook.service.openPairing()
    const open = notebook.service.status().pairing
    if (open?.stage !== "open") throw new Error("pareamento não abriu")
    const address = open.addresses[0]!
    expect(address).toMatch(/^127\.0\.0\.1:\d+$/)
    await desktop.service.pairAddress(address)
    const a = notebook.service.status().pairing, b = desktop.service.status().pairing
    if (a?.stage !== "comparing" || b?.stage !== "comparing") throw new Error(`não chegou ao código: ${JSON.stringify([a, b])}`)
    expect(b.code).toBe(a.code)
    expect(b.other.device).toBe(notebook.service.identity.device)
    await notebook.service.answerPairing(true)
    await desktop.service.answerPairing(true)
    expect(desktop.service.status().pairing?.stage).toBe("paired")
    await notebook.service.closePairing()
    await desktop.service.closePairing()

    const id = notebook.service.identity.device
    expect(await desktop.service.testConnection(id, address)).toMatchObject({ ok: true, problem: null })
    // O endereço do próprio desktop no lugar do do par.
    await desktop.service.openPairing()
    const mine = (desktop.service.status().pairing as { addresses: string[] }).addresses[0]!
    await desktop.service.closePairing()
    expect(await desktop.service.testConnection(id, mine)).toMatchObject({ ok: false, problem: "self" })
    // O notebook fecha o app: a porta recusa.
    await notebook.service.close()
    await notebook.host.stop()
    expect(await desktop.service.testConnection(id, address)).toMatchObject({ ok: false, problem: "refused" })
  })

  it("quem responde no endereço é outro aparelho: o teste diz que o certificado não é o do par", async () => {
    const notebook = await device("notebook"), desktop = await device("desktop"), phone = await device("celular")
    await notebook.service.openPairing()
    const open = notebook.service.status().pairing as { addresses: string[] }
    await desktop.service.pairAddress(open.addresses[0]!)
    await notebook.service.answerPairing(true)
    await desktop.service.answerPairing(true)
    await phone.service.openPairing()
    const other = (phone.service.status().pairing as { addresses: string[] }).addresses[0]!
    const test = await desktop.service.testConnection(notebook.service.identity.device, other)
    expect(test).toMatchObject({ ok: false, problem: "certificate" })
    expect(test.message).toContain("o certificado é de outro aparelho")
  })
})
