import { Resolver } from "node:dns/promises"
import { request } from "node:https"
import type { LookupFunction } from "node:net"

/**
 * Conferência do link público sem passar pelo DNS do sistema (15/12/2026). Quando a Cloudflare não publica o nome de um
 * Quick Tunnel, o DNS dela responde que o nome não existe; o do sistema pode completar o nome com o domínio de busca do
 * provedor (`search` do resolv.conf) e devolver um servidor dele, com outro certificado. Por isso o nome é perguntado
 * direto aos servidores de nome da própria Cloudflare (sem cache negativo de resolvedor no meio), e a página é pedida
 * no endereço que eles deram.
 */

/** Resolvedores públicos usados só para achar os servidores de nome de um domínio. */
const PUBLIC_RESOLVERS = ["1.1.1.1", "1.0.0.1", "8.8.8.8"]

export interface NameAnswer {
  /** `true`: o nome existe e tem endereço; `false`: o servidor respondeu que não existe (ou sem endereço). */
  exists: boolean
  addresses: string[]
}

export interface NameLookup { (host: string): Promise<NameAnswer> }

const NOT_FOUND = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN"])

function isNotFound(error: unknown): boolean {
  return NOT_FOUND.has(String((error as { code?: unknown } | null)?.code ?? ""))
}

/** O domínio registrável de um nome (`a-b.trycloudflare.com` → `trycloudflare.com`). */
export function zoneOf(host: string): string {
  return host.toLowerCase().replace(/\.$/, "").split(".").slice(-2).join(".")
}

const zoneServers = new Map<string, Promise<string[]>>()

/** Endereços IPv4 dos servidores de nome do domínio, guardados enquanto o app estiver aberto. */
async function authoritativeServers(zone: string): Promise<string[]> {
  let found = zoneServers.get(zone)
  if (!found) {
    found = (async () => {
      const resolver = new Resolver({ timeout: 3000, tries: 2 })
      resolver.setServers(PUBLIC_RESOLVERS)
      const names = await resolver.resolveNs(zone)
      const addresses = (await Promise.all(names.map((name) => resolver.resolve4(name).catch(() => [] as string[])))).flat()
      if (!addresses.length) throw new Error(`Os servidores de nome de ${zone} não responderam.`)
      return addresses
    })()
    zoneServers.set(zone, found)
    found.catch(() => zoneServers.delete(zone))
  }
  return found
}

/** Pergunta o nome aos servidores de nome do próprio domínio. Erro de rede sobe; "não existe" vira `exists: false`. */
export async function authoritativeLookup(host: string): Promise<NameAnswer> {
  const resolver = new Resolver({ timeout: 3000, tries: 2 })
  resolver.setServers(await authoritativeServers(zoneOf(host)))
  try {
    const addresses = await resolver.resolve4(host)
    return { exists: addresses.length > 0, addresses }
  } catch (error) {
    if (isNotFound(error)) return { exists: false, addresses: [] }
    throw error
  }
}

/** Pergunta o nome a um resolvedor público (para domínios cujo servidor de nome não responde direto, como o `ts.net`). */
export async function publicLookup(host: string): Promise<NameAnswer> {
  const resolver = new Resolver({ timeout: 3000, tries: 2 })
  resolver.setServers(PUBLIC_RESOLVERS)
  try {
    const addresses = await resolver.resolve4(host)
    return { exists: addresses.length > 0, addresses }
  } catch (error) {
    if (isNotFound(error)) return { exists: false, addresses: [] }
    throw error
  }
}

export interface WaitOptions {
  timeoutMs: number
  intervalMs?: number
  lookup?: NameLookup
  /** Para de esperar (o túnel foi substituído ou caiu). */
  cancelled?: () => boolean
  /** Chamado uma vez, na primeira resposta de que o nome ainda não existe. */
  onMissing?: () => void
  sleep?: (ms: number) => Promise<void>
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Espera o nome aparecer. Devolve os endereços, ou `null` se o prazo acabou sem ele existir. Erros de rede na consulta
 * contam como "ainda não" até o prazo; se nenhuma consulta chegou a responder, o último erro sobe.
 */
export async function waitForName(host: string, options: WaitOptions): Promise<string[] | null> {
  const lookup = options.lookup ?? authoritativeLookup
  const sleep = options.sleep ?? wait
  const interval = options.intervalMs ?? 2000
  let answered = false
  let lastError: unknown = null
  for (let spent = 0; ; spent += interval) {
    if (options.cancelled?.()) return null
    try {
      const answer = await lookup(host)
      if (answer.exists) return answer.addresses
      if (!answered) options.onMissing?.()
      answered = true
    } catch (error) { lastError = error }
    if (spent + interval > options.timeoutMs) break
    await sleep(interval)
  }
  if (!answered && lastError) throw lastError
  return null
}

export interface HealthResult { ok: boolean; status?: number; ms: number; error?: string; code?: string }

/** Erros de certificado do Node: quem respondeu não é o servidor do nome pedido. */
const CERT_ERRORS = /^(UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT(_LOCALLY)?|SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|CERT_[A-Z_]+|ERR_TLS_CERT_ALTNAME_INVALID|ERR_SSL_[A-Z_]+)$/

export function isCertificateError(code: string | undefined): boolean {
  return code !== undefined && CERT_ERRORS.test(code)
}

/**
 * Pede `/healthz` pelo HTTPS. Com `address`, conecta nesse IP sem consultar o DNS do sistema, mas confere o
 * certificado pelo nome do link (SNI e verificação continuam pelo nome).
 */
export function fetchHealth(publicUrl: string, address?: string, timeoutMs = 10_000): Promise<HealthResult> {
  const url = new URL("/healthz", publicUrl)
  const started = Date.now()
  const lookup: LookupFunction | undefined = address
    ? ((_hostname, options, callback) => {
      if (typeof options === "object" && options?.all) (callback as unknown as (error: null, list: { address: string; family: number }[]) => void)(null, [{ address, family: 4 }])
      else callback(null, address, 4)
    }) as LookupFunction
    : undefined
  return new Promise((resolve) => {
    const req = request(url, { method: "GET", lookup, timeout: timeoutMs, headers: { "Cache-Control": "no-store", "User-Agent": "RunasCodex" } }, (response) => {
      let body = ""
      response.setEncoding("utf8")
      response.on("data", (chunk: string) => { if (body.length < 64) body += chunk })
      response.on("end", () => {
        const ms = Date.now() - started
        const status = response.statusCode ?? 0
        resolve(status === 200 && body === "ok" ? { ok: true, status, ms } : { ok: false, status, ms, error: `O túnel respondeu ${status}.` })
      })
    })
    req.on("timeout", () => req.destroy(Object.assign(new Error("O link não respondeu a tempo."), { code: "ETIMEDOUT" })))
    req.on("error", (error: Error & { code?: string }) => resolve({ ok: false, ms: Date.now() - started, error: error.message, code: error.code }))
    req.end()
  })
}
