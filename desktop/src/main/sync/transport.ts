import { Agent, request as httpRequest, type ClientRequest, type ClientRequestArgs, type IncomingMessage, type ServerResponse } from "node:http"
import { createServer, type Server } from "node:https"
import { open } from "node:fs/promises"
import type { Socket } from "node:net"
import { pipeline } from "node:stream/promises"
import { connect, type TLSSocket } from "node:tls"
import type { Duplex } from "node:stream"
import { addressKind, normalizeHost, parseAddress } from "../../../../app/src/core/sync/addresses"
import { errorReply, parseByteRange, SYNC_PORT, type ServeFile, type SyncReply, type SyncRequest, type SyncResponse } from "../../../../app/src/core/sync/protocol"
import type { ConnectFailure, ProbeResult } from "../../../../app/src/core/sync/shell"
import { sameVersion } from "../vault"
import { fingerprint } from "./identity"

/**
 * O transporte da sincronização no desktop (U126, ADR 0040): HTTPS com TLS 1.3 mútuo entre os aparelhos. O servidor
 * aceita qualquer certificado e diz ao núcleo de quem é (a impressão digital); o cliente só fala com o certificado
 * fixado no pareamento e confere isso antes de mandar qualquer byte do pedido. Mensagens em JSON; arquivos em bytes,
 * com `Range` para retomar.
 */

export interface TlsCredentials { key: string; cert: string }

/** Pedido que chegou de um par, já com quem é (certificado) e de onde veio. */
export interface IncomingSyncRequest extends SyncRequest {
  query: Record<string, string>
  peer: string
  address: string
}

/** Só loopback, rede local e a faixa da VPN pessoal; o núcleo confere de novo com a opção da VPN. */
export const privateHost = (host: string): boolean => addressKind(normalizeHost(host)) !== null

const MAX_REQUEST_BODY = 1024 * 1024
const MAX_RESPONSE_BODY = 64 * 1024 * 1024
/** Conexões ociosas fecham em 30 s no servidor; o cliente larga as suas antes. */
const SERVER_IDLE = 30_000
const CLIENT_IDLE = 15_000

export interface TransportTimeouts {
  connect: number
  /** Uma resposta de mensagem pode esperar a primeira varredura de um cofre grande. */
  message: number
  /** Arquivo parado (sem bytes chegando). */
  stalled: number
}
export const DEFAULT_TIMEOUTS: TransportTimeouts = { connect: 5_000, message: 5 * 60_000, stalled: 60_000 }

function sendJson(response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const bytes = Buffer.from(JSON.stringify(body ?? null))
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": String(bytes.length), ...headers })
  response.end(bytes)
}

async function readBody(request: IncomingMessage, limit: number): Promise<Buffer | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).length
    if (size > limit) return null
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

export interface SyncServerOptions {
  credentials: TlsCredentials
  /** Atende um pedido (o núcleo, na janela). */
  handle(request: IncomingSyncRequest): Promise<SyncReply>
  /** Caminho no disco de um arquivo que o núcleo mandou servir. */
  locate(path: string): Promise<string>
  /** Onde escutar: `::` (pilha dupla) fora dos testes. */
  host?: string
  /** Portas a tentar, em ordem: a `SYNC_PORT` e as 19 seguintes. */
  ports?: number[]
}

/** O servidor HTTPS de um aparelho. */
export class SyncServer {
  /** Conexões TLS aceitas (os testes conferem o keep-alive). */
  handshakes = 0

  private constructor(private readonly server: Server, readonly port: number) {
    server.on("secureConnection", () => { this.handshakes++ })
  }

  static async start(options: SyncServerOptions): Promise<SyncServer> {
    const server = createServer({ key: options.credentials.key, cert: options.credentials.cert, requestCert: true, rejectUnauthorized: false, minVersion: "TLSv1.3", maxVersion: "TLSv1.3" })
    server.keepAliveTimeout = SERVER_IDLE
    server.headersTimeout = 20_000
    server.requestTimeout = 60_000
    // Fora da rede local, a conexão nem chega ao TLS.
    server.on("connection", (socket: Socket) => { if (!privateHost(socket.remoteAddress ?? "")) socket.destroy() })
    server.on("tlsClientError", () => undefined)
    server.on("request", (request: IncomingMessage, response: ServerResponse) => {
      void serve(options, request, response).catch(() => { if (!response.headersSent) sendJson(response, 500, errorReply(500, "bad-request").body); else response.destroy() })
    })
    const ports = options.ports ?? Array.from({ length: 20 }, (_, i) => SYNC_PORT + i)
    for (const [at, port] of ports.entries()) {
      try {
        await listen(server, port, options.host ?? "::")
        const address = server.address()
        return new SyncServer(server, typeof address === "object" && address ? address.port : port)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        // Sem IPv6 neste sistema: escuta só no IPv4.
        if ((code === "EAFNOSUPPORT" || code === "EADDRNOTAVAIL") && (options.host ?? "::") === "::") {
          try {
            await listen(server, port, "0.0.0.0")
            const address = server.address()
            return new SyncServer(server, typeof address === "object" && address ? address.port : port)
          } catch (fallback) {
            if ((fallback as NodeJS.ErrnoException).code !== "EADDRINUSE" || at === ports.length - 1) throw fallback
            continue
          }
        }
        if (code !== "EADDRINUSE" || at === ports.length - 1) throw error
      }
    }
    throw new Error("Nenhuma porta livre para a sincronização.")
  }

  close(): Promise<void> {
    return new Promise(resolve => {
      this.server.close(() => resolve())
      this.server.closeAllConnections()
    })
  }
}

function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const failed = (error: Error) => { server.off("listening", done); reject(error) }
    const done = () => { server.off("error", failed); resolve() }
    server.once("error", failed)
    server.once("listening", done)
    server.listen(port, host)
  })
}

async function serve(options: SyncServerOptions, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const socket = request.socket as TLSSocket
  const certificate = socket.getPeerCertificate(true)
  if (!certificate?.raw?.length) return sendJson(response, 403, errorReply(403, "not-paired").body)
  const url = new URL(request.url ?? "/", "https://runas.invalid")
  const method = request.method
  if ((method !== "GET" && method !== "POST") || !url.pathname.startsWith("/sync/v1/")) return sendJson(response, 404, errorReply(404, "not-found").body)
  const query: Record<string, string> = {}
  for (const [key, value] of url.searchParams) if (!(key in query)) query[key] = value
  let body: unknown
  if (method === "POST") {
    const bytes = await readBody(request, MAX_REQUEST_BODY)
    if (!bytes) return sendJson(response, 413, errorReply(413, "bad-request").body, { Connection: "close" })
    try { body = bytes.length ? JSON.parse(bytes.toString("utf8")) : undefined } catch { return sendJson(response, 400, errorReply(400, "bad-request").body) }
  }
  const reply = await options.handle({ method, path: url.pathname, query, ...(body === undefined ? {} : { body }), peer: fingerprint(certificate.raw), address: normalizeHost(socket.remoteAddress ?? "") })
  if ("file" in reply) return serveFile(options, request, response, reply.file)
  sendJson(response, reply.status, reply.body)
}

/** Manda o arquivo se o disco ainda está como o índice diz; atende `Range` (retomar um download). */
async function serveFile(options: SyncServerOptions, request: IncomingMessage, response: ServerResponse, file: ServeFile): Promise<void> {
  let handle
  try { handle = await open(await options.locate(file.path), "r") } catch { return sendJson(response, 404, errorReply(404, "not-found").body) }
  try {
    const info = await handle.stat()
    if (!info.isFile() || !sameVersion({ size: info.size, mtime: info.mtimeMs }, file)) return sendJson(response, 409, errorReply(409, "changed").body)
    const range = parseByteRange(request.headers.range, info.size)
    if (range === "invalid") return sendJson(response, 416, errorReply(416, "bad-request").body, { "Content-Range": `bytes */${info.size}` })
    const start = range?.start ?? 0, end = range?.end ?? info.size - 1
    response.writeHead(range ? 206 : 200, {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(Math.max(0, end - start + 1)),
      "Accept-Ranges": "bytes",
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${info.size}` } : {}),
    })
    if (end < start) { response.end(); return }
    // Se o arquivo mudar no meio do envio, quem baixa percebe pelo SHA-256.
    await pipeline(handle.createReadStream({ start, end, autoClose: false }), response).catch(() => response.destroy())
  } finally {
    await handle.close()
  }
}

// ── Cliente ────────────────────────────────────────────────────────────────────────────────────────────────────────

export class PinError extends Error {}

/** Conexões com um aparelho: só fecham se o certificado do outro lado for o fixado. Reaproveitadas (keep-alive). */
class PinnedAgent extends Agent {
  constructor(private readonly device: string, private readonly credentials: TlsCredentials, private readonly connectTimeout: number) {
    super({ keepAlive: true, maxSockets: 4, timeout: CLIENT_IDLE })
  }

  override createConnection(options: ClientRequestArgs, callback?: (error: Error | null, stream: Duplex) => void): Duplex | null | undefined {
    const done = (error: Error | null, socket?: TLSSocket) => callback?.(error, socket as Duplex)
    const socket = connect({ host: options.host ?? undefined, port: Number(options.port), key: this.credentials.key, cert: this.credentials.cert, minVersion: "TLSv1.3", maxVersion: "TLSv1.3", rejectUnauthorized: false })
    const timer = setTimeout(() => socket.destroy(new Error("timeout")), this.connectTimeout)
    const failed = (error: Error) => { clearTimeout(timer); done(error) }
    socket.once("error", failed)
    socket.once("secureConnect", () => {
      clearTimeout(timer)
      socket.removeListener("error", failed)
      const raw = socket.getPeerCertificate(true)?.raw
      if (!raw?.length || fingerprint(raw) !== this.device) {
        const error = new PinError("O certificado do outro aparelho não confere com o pareado.")
        socket.on("error", () => undefined)
        socket.destroy()
        done(error)
        return
      }
      done(null, socket)
    })
    return undefined
  }
}

export interface SyncTarget { device: string; address: string }

/** Erro de rede em português, com o endereço. */
function networkError(error: unknown, address: string): Error {
  if (error instanceof PinError) return error
  const code = (error as NodeJS.ErrnoException)?.code
  if (code === "ECONNREFUSED") return new Error(`Ninguém respondeu em ${address}.`)
  if (code === "EHOSTUNREACH" || code === "ENETUNREACH") return new Error(`${address} está fora do alcance desta rede.`)
  if ((error as Error)?.message === "timeout" || code === "ETIMEDOUT") return new Error(`${address} não respondeu a tempo.`)
  return new Error(`Falha de rede com ${address}${code ? ` (${code})` : ""}.`)
}

const retryable = (error: unknown) => ["ECONNRESET", "EPIPE"].includes((error as NodeJS.ErrnoException)?.code ?? "")

/** U130: o erro de uma sonda como o núcleo entende. `connected` = o TCP abriu (o problema foi no TLS). */
export function probeFailure(error: unknown, connected: boolean): { failure: ConnectFailure; detail?: string } {
  const code = (error as NodeJS.ErrnoException)?.code ?? ""
  if (code === "ECONNREFUSED") return { failure: "refused" }
  if (code === "ETIMEDOUT") return { failure: "timeout" }
  if (["EHOSTUNREACH", "ENETUNREACH", "ENETDOWN", "EHOSTDOWN", "EADDRNOTAVAIL"].includes(code)) return { failure: "unreachable" }
  if (code === "EPROTO" || code.startsWith("ERR_SSL_") || code.startsWith("ERR_TLS_")) return { failure: "tls" }
  if (["ECONNRESET", "EPIPE"].includes(code)) return { failure: connected ? "closed" : "refused" }
  return { failure: "network", ...(code ? { detail: code } : {}) }
}

/** O cliente HTTPS deste aparelho, com um conjunto de conexões por par. */
export class SyncClient {
  private readonly agents = new Map<string, PinnedAgent>()

  constructor(private readonly credentials: TlsCredentials, private readonly timeouts: TransportTimeouts = DEFAULT_TIMEOUTS) {}

  private agent(device: string): PinnedAgent {
    let agent = this.agents.get(device)
    if (!agent) this.agents.set(device, (agent = new PinnedAgent(device, this.credentials, this.timeouts.connect)))
    return agent
  }

  private target(target: SyncTarget): { host: string; port: number } {
    const address = parseAddress(target.address)
    if (!address || !privateHost(address.host)) throw new Error("Esse endereço não é da rede local nem da VPN pessoal.")
    return address
  }

  /**
   * Abre o pedido e devolve a resposta (corpo ainda por ler). Uma conexão reaproveitada que o outro lado fechou no
   * mesmo instante falha com ECONNRESET: tenta uma vez mais numa conexão nova.
   */
  private open(target: SyncTarget, request: SyncRequest, headers: Record<string, string>, idle: number): Promise<{ response: IncomingMessage; request: ClientRequest }> {
    const { host, port } = this.target(target)
    const query = request.query && Object.keys(request.query).length ? `?${new URLSearchParams(request.query).toString()}` : ""
    const body = request.method === "POST" ? Buffer.from(JSON.stringify(request.body ?? {})) : null
    const attempt = (retry: boolean): Promise<{ response: IncomingMessage; request: ClientRequest }> => new Promise((resolve, reject) => {
      const outgoing = httpRequest({
        agent: this.agent(target.device),
        host,
        port,
        method: request.method,
        path: request.path + query,
        headers: { Accept: "application/json", ...headers, ...(body ? { "Content-Type": "application/json", "Content-Length": String(body.length) } : {}) },
      })
      outgoing.setTimeout(idle, () => outgoing.destroy(new Error("timeout")))
      outgoing.once("response", response => resolve({ response, request: outgoing }))
      outgoing.once("error", error => {
        if (retry && outgoing.reusedSocket && retryable(error)) resolve(attempt(false))
        else reject(networkError(error, target.address))
      })
      outgoing.end(body ?? undefined)
    })
    return attempt(true)
  }

  /** Uma mensagem JSON a outro aparelho. */
  async request(target: SyncTarget, request: SyncRequest): Promise<SyncResponse> {
    const { response, request: outgoing } = await this.open(target, request, {}, this.timeouts.message)
    let bytes: Buffer | null
    try { bytes = await readBody(response, MAX_RESPONSE_BODY) } catch (error) { throw networkError(error, target.address) }
    if (!bytes) { outgoing.destroy(); throw new Error(`${target.address} mandou uma resposta grande demais.`) }
    let body: unknown = null
    // Corpo fora do JSON: o núcleo trata como resposta fora do formato.
    try { body = bytes.length ? JSON.parse(bytes.toString("utf8")) : null } catch { body = null }
    return { status: response.statusCode ?? 0, body }
  }

  /**
   * Pede um arquivo a partir de `offset` (`Range: bytes=offset-`). Devolve a resposta para quem baixa ler os bytes; uma
   * resposta de erro vem com o corpo JSON já lido.
   */
  async file(target: SyncTarget, request: SyncRequest, offset: number): Promise<{ status: number; body: AsyncIterable<Buffer> | null; error: SyncResponse | null; abort(): void }> {
    const { response, request: outgoing } = await this.open(target, request, offset > 0 ? { Range: `bytes=${offset}-`, Accept: "application/octet-stream" } : { Accept: "application/octet-stream" }, this.timeouts.stalled)
    const status = response.statusCode ?? 0
    if (status === 200 || status === 206) return { status, body: response as AsyncIterable<Buffer>, error: null, abort: () => outgoing.destroy() }
    const bytes = await readBody(response, MAX_REQUEST_BODY).catch(() => null)
    let body: unknown = null
    try { body = bytes?.length ? JSON.parse(bytes.toString("utf8")) : null } catch { body = null }
    return { status, body: null, error: { status, body }, abort: () => outgoing.destroy() }
  }

  /**
   * U130: abre a conexão TLS 1.3 com `address` só para ler a impressão digital do certificado do outro lado e fecha,
   * sem mandar nenhum byte de pedido. Não fixa nada (o núcleo compara, ou autentica pelo código de 6 dígitos). O tempo
   * de conectar vale para o TCP e o TLS juntos. Nunca lança.
   */
  probe(address: string): Promise<ProbeResult> {
    const parsed = parseAddress(address)
    if (!parsed || !privateHost(parsed.host)) return Promise.resolve({ ok: false, failure: "address" })
    return new Promise(resolve => {
      let connected = false, settled = false
      const socket = connect({ host: parsed.host, port: parsed.port, key: this.credentials.key, cert: this.credentials.cert, minVersion: "TLSv1.3", maxVersion: "TLSv1.3", rejectUnauthorized: false })
      const finish = (result: ProbeResult) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        socket.on("error", () => undefined)
        socket.destroy()
        resolve(result)
      }
      // TCP aberto e TLS mudo: outro programa na porta, que não fala TLS.
      const timer = setTimeout(() => finish({ ok: false, failure: connected ? "tls" : "timeout" }), this.timeouts.connect)
      socket.once("connect", () => { connected = true })
      socket.once("secureConnect", () => {
        const raw = socket.getPeerCertificate(true)?.raw
        finish(raw?.length ? { ok: true, device: fingerprint(raw) } : { ok: false, failure: "tls" })
      })
      socket.once("error", error => finish({ ok: false, ...probeFailure(error, connected) }))
      socket.once("close", () => finish({ ok: false, failure: connected ? "closed" : "refused" }))
    })
  }

  close(): void {
    for (const agent of this.agents.values()) agent.destroy()
    this.agents.clear()
  }
}
