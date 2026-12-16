import type { LinkTestResult } from "../../../../app/src/vtt/shared/ipc"
import type { TunnelDetails } from "./cloudflared"
import { authoritativeLookup, fetchHealth, isCertificateError, publicLookup, waitForName, type HealthResult, type NameLookup } from "./public-dns"

/**
 * Só mostrar um link público que abre (15/12/2026). O túnel da Cloudflare se registra na borda, mas o nome
 * `*.trycloudflare.com` só passa a existir no DNS dela minutos depois: desde 15/12, de 2 a 20 minutos
 * (cloudflare/cloudflared#1835), quando antes era na hora. Por isso a sala fica com o mesmo túnel e espera o nome,
 * avisando o painel (`onPending`); trocar de túnel recomeçaria a espera. Só troca de túnel quando o nome existe e a
 * página não responde (530), até `QUICK_TUNNEL_ATTEMPTS` vezes. O Funnel do Tailscale passa pela mesma conferência.
 */

export const QUICK_TUNNEL_ATTEMPTS = 3
/** Quanto esperar a Cloudflare publicar o nome de um túnel já registrado. */
export const NAME_TIMEOUT_MS = 25 * 60_000
/** De quanto em quanto tempo perguntar o nome durante a espera. */
export const NAME_INTERVAL_MS = 5000
/** Quanto esperar a página responder depois de o nome existir (a borda pode dar 530 nos primeiros segundos). */
export const HEALTH_TIMEOUT_MS = 12_000
/** O Funnel pode levar mais: o certificado do `ts.net` é emitido no primeiro acesso. */
export const FUNNEL_HEALTH_TIMEOUT_MS = 60_000

export const CLOUDFLARE_NOT_PUBLISHING_MESSAGE = `A Cloudflare não publicou o endereço do túnel em ${NAME_TIMEOUT_MS / 60_000} minutos: o túnel conectou, mas o endereço dele não passou a existir. Não é a sua rede. Gere o link de novo, ou use o Tailscale Funnel como saída do link público. A transmissão na rede local continua funcionando.`

export const CLOUDFLARE_NOT_RESPONDING_MESSAGE = `A Cloudflare publicou o endereço, mas ${QUICK_TUNNEL_ATTEMPTS} túneis seguidos não responderam por ele (erro 530). Não é a sua rede. Gere o link de novo mais tarde, ou use o Tailscale Funnel como saída do link público. A transmissão na rede local continua funcionando.`

export const FUNNEL_UNREACHABLE_MESSAGE = "O Tailscale Funnel abriu, mas o link não respondeu pela internet. Confira no painel do Tailscale se o Funnel está ligado para este computador e se o HTTPS está ativado na rede (Settings › Features). Na primeira vez, o certificado pode levar um minuto: gere o link de novo."

/** Um túnel em andamento: a URL quando estiver pronto, como encerrar e por onde saiu. */
export interface StartedTunnel {
  url: Promise<string>
  stop: () => void
  details: () => TunnelDetails | null
}

export interface TunnelDeps {
  start: () => StartedTunnel
  /** Ao abrir: o túnel em uso passa a ser este (ou nenhum). */
  adopt: (tunnel: StartedTunnel | null) => void
  /** O túnel ainda é o da sala (não foi trocado nem fechado). */
  current: (tunnel: StartedTunnel) => boolean
  lookup?: NameLookup
  health?: (url: string, address?: string) => Promise<HealthResult>
  sleep?: (ms: number) => Promise<void>
  nameTimeoutMs?: number
  nameIntervalMs?: number
  healthTimeoutMs?: number
  /** O túnel abriu e o nome dele ainda não existe (`host`), ou a espera acabou (`null`). */
  onPending?: (host: string | null) => void
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

class RetryTunnel extends Error {}

export const REPLACED_MESSAGE = "O túnel público foi substituído."

/** Pede `/healthz` até responder ou o prazo acabar; devolve o último resultado. */
export async function waitForHealth(url: string, address: string | undefined, timeoutMs: number, health = fetchHealth, sleep = wait, stillWanted: () => boolean = () => true): Promise<HealthResult> {
  const interval = 2000
  let result: HealthResult = { ok: false, ms: 0, error: "sem resposta" }
  for (let spent = 0; ; spent += interval) {
    if (!stillWanted()) return result
    result = await health(url, address)
    if (result.ok || spent + interval > timeoutMs) return result
    await sleep(interval)
  }
}

/**
 * Confere um túnel aberto: o nome existe no DNS do próprio domínio e a página responde no endereço dele. Se a consulta
 * de DNS nem chega (porta 53 bloqueada), confere só a página pelo DNS do sistema.
 */
async function verify(tunnel: StartedTunnel, url: string, deps: TunnelDeps, lookup: NameLookup, healthTimeoutMs: number): Promise<"ok" | "sem-nome" | "sem-resposta"> {
  const sleep = deps.sleep ?? wait
  const host = new URL(url).hostname
  let addresses: string[] | null | undefined
  try {
    addresses = await waitForName(host, { timeoutMs: deps.nameTimeoutMs ?? NAME_TIMEOUT_MS, intervalMs: deps.nameIntervalMs ?? NAME_INTERVAL_MS, lookup, sleep, cancelled: () => !deps.current(tunnel), onMissing: () => deps.onPending?.(host) })
  } catch { addresses = undefined } finally { deps.onPending?.(null) }
  if (!deps.current(tunnel)) throw new Error(REPLACED_MESSAGE)
  if (addresses === null) return "sem-nome"
  const health = await waitForHealth(url, addresses?.[0], healthTimeoutMs, deps.health ?? fetchHealth, sleep, () => deps.current(tunnel))
  if (!deps.current(tunnel)) throw new Error(REPLACED_MESSAGE)
  return health.ok ? "ok" : "sem-resposta"
}

/** Abre túneis rápidos da Cloudflare até um ter o nome publicado e responder. */
export async function openVerifiedQuickTunnel(deps: TunnelDeps, attempts = QUICK_TUNNEL_ATTEMPTS): Promise<{ url: string; details: TunnelDetails | null }> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const tunnel = deps.start()
    deps.adopt(tunnel)
    try {
      const url = await tunnel.url
      if (!deps.current(tunnel)) throw new Error(REPLACED_MESSAGE)
      const verdict = await verify(tunnel, url, deps, deps.lookup ?? authoritativeLookup, deps.healthTimeoutMs ?? HEALTH_TIMEOUT_MS)
      if (verdict === "sem-nome") throw new Error(CLOUDFLARE_NOT_PUBLISHING_MESSAGE)
      if (verdict !== "ok") throw new RetryTunnel(verdict)
      return { url, details: tunnel.details() }
    } catch (error) {
      if (deps.current(tunnel)) deps.adopt(null)
      tunnel.stop()
      if (!(error instanceof RetryTunnel)) throw error
    }
  }
  throw new Error(CLOUDFLARE_NOT_RESPONDING_MESSAGE)
}

/** Abre o Funnel do Tailscale e confere que ele responde pela internet (DNS público e o endereço dele). */
export async function openVerifiedFunnel(deps: TunnelDeps): Promise<{ url: string; details: TunnelDetails | null }> {
  const tunnel = deps.start()
  deps.adopt(tunnel)
  try {
    const url = await tunnel.url
    if (!deps.current(tunnel)) throw new Error(REPLACED_MESSAGE)
    const verdict = await verify(tunnel, url, deps, deps.lookup ?? publicLookup, deps.healthTimeoutMs ?? FUNNEL_HEALTH_TIMEOUT_MS)
    if (verdict !== "ok") throw new Error(FUNNEL_UNREACHABLE_MESSAGE)
    return { url, details: tunnel.details() }
  } catch (error) {
    if (deps.current(tunnel)) deps.adopt(null)
    tunnel.stop()
    throw error
  }
}

/**
 * “Testar link”: pede a página pelo DNS do sistema, como um jogador faria; se falhar, descobre por quê perguntando o nome
 * direto ao DNS do domínio e pedindo a página no endereço dele.
 */
export async function testPublicLink(publicUrl: string, deps: { health?: (url: string, address?: string) => Promise<HealthResult>; lookup?: NameLookup } = {}): Promise<LinkTestResult> {
  const health = deps.health ?? fetchHealth
  const system = await health(publicUrl)
  if (system.ok) return { ok: true, ms: system.ms, status: system.status }
  const error = system.code ? `${(system.error ?? "erro").replace(/\.$/, "")} (${system.code})` : system.error
  const host = new URL(publicUrl).hostname
  const lookup = deps.lookup ?? (host.endsWith(".trycloudflare.com") ? authoritativeLookup : publicLookup)
  let cause: LinkTestResult["cause"]
  try {
    const answer = await lookup(host)
    if (!answer.exists) cause = "nome-inexistente"
    else if ((await health(publicUrl, answer.addresses[0])).ok) cause = "dns-local"
  } catch { /* sem DNS direto: fica só o erro do sistema */ }
  if (!cause && isCertificateError(system.code)) cause = "certificado"
  return { ok: false, ms: system.ms, status: system.status, error, ...(cause ? { cause } : {}) }
}
