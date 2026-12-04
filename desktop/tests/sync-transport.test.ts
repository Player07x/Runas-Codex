import { request as httpsRequest } from "node:https"
import { mkdtemp, rm, stat, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { connect } from "node:tls"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import type { SyncReply } from "../../app/src/core/sync/protocol"
import { loadOrCreateCredentials, type DeviceCredentials } from "../src/main/sync/identity"
import { privateHost, SyncClient, SyncServer, type IncomingSyncRequest } from "../src/main/sync/transport"

let folder: string
let host: DeviceCredentials, guest: DeviceCredentials
let server: SyncServer | null = null
const clients: SyncClient[] = []

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "runas-sync-tls-"))
  host = await loadOrCreateCredentials(join(folder, "anfitriao"))
  guest = await loadOrCreateCredentials(join(folder, "convidado"))
})
afterAll(async () => { await rm(folder, { recursive: true, force: true }) })
afterEach(async () => {
  for (const client of clients.splice(0)) client.close()
  await server?.close()
  server = null
})

const client = (credentials: DeviceCredentials) => {
  const made = new SyncClient(credentials, { connect: 2000, message: 5000, stalled: 5000 })
  clients.push(made)
  return made
}

async function start(handle: (request: IncomingSyncRequest) => Promise<SyncReply>, locate = async (path: string) => join(folder, path)) {
  server = await SyncServer.start({ credentials: host, handle, locate, host: "127.0.0.1", ports: [0] })
  return { device: host.device, address: `127.0.0.1:${server.port}` }
}

async function readAll(body: AsyncIterable<Buffer> | null): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of body ?? []) chunks.push(chunk)
  return Buffer.concat(chunks).toString("utf8")
}

describe("TLS 1.3 mútuo com a impressão digital fixada", () => {
  it("leva a mensagem e diz ao núcleo quem é o par (o certificado do cliente) e de onde veio", async () => {
    const seen: IncomingSyncRequest[] = []
    const target = await start(async request => { seen.push(request); return { status: 200, body: { recebido: request.body } } })
    const response = await client(guest).request(target, { method: "POST", path: "/sync/v1/changed", body: { folder: "f".repeat(32), index: "i", seq: 3 } })
    expect(response).toEqual({ status: 200, body: { recebido: { folder: "f".repeat(32), index: "i", seq: 3 } } })
    expect(seen[0]).toMatchObject({ method: "POST", path: "/sync/v1/changed", peer: guest.device, address: "127.0.0.1" })
  })

  it("decodifica a consulta como o URLSearchParams (espaço e acentos no caminho)", async () => {
    const seen: IncomingSyncRequest[] = []
    const target = await start(async request => { seen.push(request); return { status: 404, body: { error: "not-found", protocol: 1 } } })
    const response = await client(guest).request(target, { method: "GET", path: `/sync/v1/file/${"a".repeat(64)}`, query: { folder: "f".repeat(32), path: "Notas/Ação + teste.md" } })
    expect(response.status).toBe(404)
    expect(seen[0]?.query).toEqual({ folder: "f".repeat(32), path: "Notas/Ação + teste.md" })
  })

  it("recusa o servidor cujo certificado não é o fixado, sem mandar o pedido", async () => {
    const seen: IncomingSyncRequest[] = []
    const target = await start(async request => { seen.push(request); return { status: 200, body: {} } })
    await expect(client(guest).request({ ...target, device: guest.device }, { method: "POST", path: "/sync/v1/pair/start", body: { token: "segredo" } })).rejects.toThrow("não confere com o pareado")
    expect(seen).toEqual([])
  })

  it("responde 403 a quem conecta sem certificado, sem chamar o núcleo", async () => {
    const seen: IncomingSyncRequest[] = []
    const target = await start(async request => { seen.push(request); return { status: 200, body: {} } })
    const status = await new Promise<number>((resolve, reject) => {
      const outgoing = httpsRequest({ host: "127.0.0.1", port: Number(target.address.split(":")[1]), path: "/sync/v1/pair/status", rejectUnauthorized: false }, response => { response.resume(); resolve(response.statusCode ?? 0) })
      outgoing.on("error", reject)
      outgoing.end()
    })
    expect(status).toBe(403)
    expect(seen).toEqual([])
  })

  it("só fala TLS 1.3", async () => {
    const target = await start(async () => ({ status: 200, body: {} }))
    const error = await new Promise<string>(resolve => {
      const socket = connect({ host: "127.0.0.1", port: Number(target.address.split(":")[1]), key: guest.key, cert: guest.cert, rejectUnauthorized: false, maxVersion: "TLSv1.2" })
      socket.on("secureConnect", () => { socket.destroy(); resolve("conectou") })
      socket.on("error", reason => resolve(reason.message))
    })
    expect(error).not.toBe("conectou")
  })

  it("reaproveita a conexão entre pedidos ao mesmo aparelho", async () => {
    const target = await start(async () => ({ status: 200, body: {} }))
    const pinned = client(guest)
    for (let i = 0; i < 5; i++) expect((await pinned.request(target, { method: "GET", path: "/sync/v1/pair/status" })).status).toBe(200)
    expect(server!.handshakes).toBe(1)
  })

  it("recusa conectar fora da rede local e da VPN", async () => {
    await expect(client(guest).request({ device: host.device, address: "8.8.8.8:30210" }, { method: "GET", path: "/sync/v1/pair/status" })).rejects.toThrow("rede local")
    expect(privateHost("::ffff:192.168.0.7")).toBe(true)
    expect(privateHost("100.100.1.2")).toBe(true)
    expect(privateHost("200.1.2.3")).toBe(false)
  })

  it("diz em português quando ninguém responde", async () => {
    const target = await start(async () => ({ status: 200, body: {} }))
    await server!.close()
    server = null
    await expect(client(guest).request(target, { method: "GET", path: "/sync/v1/pair/status" })).rejects.toThrow("Ninguém respondeu")
  })
})

describe("servir arquivo por hash com Range", () => {
  const content = "0123456789abcdefghij"
  let file: { path: string; hash: string; size: number; mtime: number }

  beforeAll(async () => {
    await writeFile(join(folder, "nota.md"), content)
    const info = await stat(join(folder, "nota.md"))
    file = { path: "nota.md", hash: "c".repeat(64), size: info.size, mtime: info.mtimeMs }
  })

  const fileRequest = { method: "GET" as const, path: `/sync/v1/file/${"c".repeat(64)}`, query: { folder: "f".repeat(32), path: "nota.md" } }

  it("manda o arquivo inteiro sem Range e o pedaço pedido com Range", async () => {
    const target = await start(async () => ({ status: 200, file }))
    const pinned = client(guest)
    const whole = await pinned.file(target, fileRequest, 0)
    expect(whole.status).toBe(200)
    expect(await readAll(whole.body)).toBe(content)
    const rest = await pinned.file(target, fileRequest, 15)
    expect(rest.status).toBe(206)
    expect(await readAll(rest.body)).toBe("fghij")
  })

  it("responde 416 com o tamanho quando o Range passa do fim", async () => {
    const target = await start(async () => ({ status: 200, file }))
    const response = await client(guest).file(target, fileRequest, 20)
    expect(response.status).toBe(416)
    expect(response.body).toBeNull()
    expect(response.error).toEqual({ status: 416, body: { error: "bad-request", protocol: 1 } })
  })

  it("não manda o arquivo que mudou depois da varredura (409 changed)", async () => {
    const target = await start(async () => ({ status: 200, file }))
    await utimes(join(folder, "nota.md"), new Date(), new Date(Date.now() + 5000))
    const response = await client(guest).file(target, fileRequest, 0)
    expect(response.status).toBe(409)
    expect(response.error?.body).toEqual({ error: "changed", protocol: 1 })
    const info = await stat(join(folder, "nota.md"))
    file = { ...file, mtime: info.mtimeMs }
  })

  it("responde 404 quando o arquivo sumiu do disco", async () => {
    const target = await start(async () => ({ status: 200, file: { ...file, path: "sumiu.md" } }))
    expect((await client(guest).file(target, fileRequest, 0)).status).toBe(404)
  })
})
