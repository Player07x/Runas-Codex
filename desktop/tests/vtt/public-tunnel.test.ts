import { describe, expect, it, vi } from "vitest"
import { CLOUDFLARE_NOT_PUBLISHING_MESSAGE, CLOUDFLARE_NOT_RESPONDING_MESSAGE, FUNNEL_UNREACHABLE_MESSAGE, NAME_TIMEOUT_MS, openVerifiedFunnel, openVerifiedQuickTunnel, testPublicLink, type StartedTunnel } from "../../src/main/vtt/public-tunnel"
import { isCertificateError, waitForName, zoneOf, type HealthResult, type NameAnswer } from "../../src/main/vtt/public-dns"

const noSleep = async () => {}

/** Túneis falsos: cada `start` devolve o próximo endereço da lista. */
function fakeTunnels(urls: string[]) {
  const started: (StartedTunnel & { stopped: boolean })[] = []
  let current: StartedTunnel | null = null
  return {
    started,
    deps: {
      start: () => {
        const tunnel = { url: Promise.resolve(urls[started.length]!), stopped: false, stop() { this.stopped = true }, details: () => ({ location: "gru21", protocol: "http2" }) }
        started.push(tunnel)
        return tunnel
      },
      adopt: (tunnel: StartedTunnel | null) => { current = tunnel },
      current: (tunnel: StartedTunnel) => current === tunnel,
      sleep: noSleep,
      nameTimeoutMs: 6000,
      healthTimeoutMs: 4000,
    },
    get current() { return current },
  }
}

describe("link público só aparece quando abre", () => {
  it("não mostra o link enquanto a Cloudflare não publica o nome e desiste do túnel no fim do prazo, sem abrir outro", async () => {
    const tunnels = fakeTunnels(["https://a-a.trycloudflare.com", "https://b-b.trycloudflare.com"])
    const lookup = vi.fn(async (): Promise<NameAnswer> => ({ exists: false, addresses: [] }))
    const health = vi.fn(async (): Promise<HealthResult> => ({ ok: true, ms: 1 }))
    const pending: (string | null)[] = []
    await expect(openVerifiedQuickTunnel({ ...tunnels.deps, lookup, health, onPending: (host) => pending.push(host) })).rejects.toThrow(CLOUDFLARE_NOT_PUBLISHING_MESSAGE)
    expect(tunnels.started).toHaveLength(1)
    expect(tunnels.started[0]!.stopped).toBe(true)
    expect(tunnels.current).toBeNull()
    expect(health).not.toHaveBeenCalled()
    // O painel soube da espera e do fim dela.
    expect(pending).toEqual(["a-a.trycloudflare.com", null])
  })

  it("espera o nome do mesmo túnel aparecer, como a Cloudflare faz desde 15/12, e fica com ele", async () => {
    const tunnels = fakeTunnels(["https://a-a.trycloudflare.com"])
    let asked = 0
    const lookup = async (): Promise<NameAnswer> => (++asked < 40 ? { exists: false, addresses: [] } : { exists: true, addresses: ["104.16.0.1"] })
    const health = vi.fn(async (): Promise<HealthResult> => ({ ok: true, ms: 1, status: 200 }))
    const pending: (string | null)[] = []
    const opened = await openVerifiedQuickTunnel({ ...tunnels.deps, nameTimeoutMs: NAME_TIMEOUT_MS, lookup, health, onPending: (host) => pending.push(host) })
    expect(opened.url).toBe("https://a-a.trycloudflare.com")
    expect(asked).toBe(40)
    expect(tunnels.started).toHaveLength(1)
    expect(tunnels.started[0]!.stopped).toBe(false)
    expect(tunnels.current).toBe(tunnels.started[0])
    expect(pending).toEqual(["a-a.trycloudflare.com", null])
    // A página é pedida no endereço que a Cloudflare deu, não pelo DNS do sistema.
    expect(health).toHaveBeenCalledWith("https://a-a.trycloudflare.com", "104.16.0.1")
  })

  it("não avisa espera quando o nome já existe na primeira pergunta", async () => {
    const tunnels = fakeTunnels(["https://a-a.trycloudflare.com"])
    const pending: (string | null)[] = []
    await openVerifiedQuickTunnel({ ...tunnels.deps, lookup: async () => ({ exists: true, addresses: ["104.16.0.1"] }), health: async () => ({ ok: true, ms: 1 }), onPending: (host) => pending.push(host) })
    expect(pending).toEqual([null])
  })

  it("explica quando a Cloudflare publica o nome mas 3 túneis seguidos respondem 530", async () => {
    const tunnels = fakeTunnels(["https://a-a.trycloudflare.com", "https://b-b.trycloudflare.com", "https://c-c.trycloudflare.com"])
    const lookup = async (): Promise<NameAnswer> => ({ exists: true, addresses: ["104.16.0.1"] })
    await expect(openVerifiedQuickTunnel({ ...tunnels.deps, lookup, health: async () => ({ ok: false, ms: 1, status: 530 }) })).rejects.toThrow(CLOUDFLARE_NOT_RESPONDING_MESSAGE)
    expect(tunnels.started).toHaveLength(3)
    expect(tunnels.started.every((tunnel) => tunnel.stopped)).toBe(true)
  })

  it("troca de túnel quando a borda responde 530 mesmo com o nome publicado", async () => {
    const tunnels = fakeTunnels(["https://a-a.trycloudflare.com", "https://b-b.trycloudflare.com"])
    const lookup = async (): Promise<NameAnswer> => ({ exists: true, addresses: ["104.16.0.1"] })
    const health = async (url: string): Promise<HealthResult> => (url.includes("a-a") ? { ok: false, ms: 1, status: 530, error: "O túnel respondeu 530." } : { ok: true, ms: 1, status: 200 })
    expect((await openVerifiedQuickTunnel({ ...tunnels.deps, lookup, health })).url).toBe("https://b-b.trycloudflare.com")
  })

  it("sem como perguntar ao DNS da Cloudflare, confere só a página pelo DNS do sistema", async () => {
    const tunnels = fakeTunnels(["https://a-a.trycloudflare.com"])
    const lookup = async (): Promise<NameAnswer> => { throw Object.assign(new Error("udp bloqueado"), { code: "ETIMEOUT" }) }
    const health = vi.fn(async (): Promise<HealthResult> => ({ ok: true, ms: 1 }))
    expect((await openVerifiedQuickTunnel({ ...tunnels.deps, lookup, health })).url).toBe("https://a-a.trycloudflare.com")
    expect(health).toHaveBeenCalledWith("https://a-a.trycloudflare.com", undefined)
  })

  it("para de conferir quando o túnel é trocado no meio", async () => {
    const tunnels = fakeTunnels(["https://a-a.trycloudflare.com"])
    const lookup = async (): Promise<NameAnswer> => { tunnels.deps.adopt(null); return { exists: false, addresses: [] } }
    await expect(openVerifiedQuickTunnel({ ...tunnels.deps, lookup })).rejects.toThrow("substituído")
    expect(tunnels.started).toHaveLength(1)
  })

  it("o Funnel que não responde pela internet não aparece e é encerrado", async () => {
    const tunnels = fakeTunnels(["https://pc.tail1234.ts.net"])
    const lookup = async (): Promise<NameAnswer> => ({ exists: true, addresses: ["209.177.145.1"] })
    const health = async (): Promise<HealthResult> => ({ ok: false, ms: 1, error: "timeout", code: "ETIMEDOUT" })
    await expect(openVerifiedFunnel({ ...tunnels.deps, lookup, health })).rejects.toThrow(FUNNEL_UNREACHABLE_MESSAGE)
    expect(tunnels.started[0]!.stopped).toBe(true)
  })

  it("o Funnel que responde fica no ar", async () => {
    const tunnels = fakeTunnels(["https://pc.tail1234.ts.net"])
    const opened = await openVerifiedFunnel({ ...tunnels.deps, lookup: async () => ({ exists: true, addresses: ["209.177.145.1"] }), health: async () => ({ ok: true, ms: 1 }) })
    expect(opened.url).toBe("https://pc.tail1234.ts.net")
    expect(tunnels.started[0]!.stopped).toBe(false)
  })
})

describe("Testar link", () => {
  const certificateFailure: HealthResult = { ok: false, ms: 30, error: "unable to verify the first certificate", code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" }

  it("diz que o nome não existe quando o DNS da Cloudflare responde assim (o caso de 15/12)", async () => {
    const result = await testPublicLink("https://a-a.trycloudflare.com/?k=1", { health: async () => certificateFailure, lookup: async () => ({ exists: false, addresses: [] }) })
    expect(result).toMatchObject({ ok: false, cause: "nome-inexistente", error: "unable to verify the first certificate (UNABLE_TO_VERIFY_LEAF_SIGNATURE)" })
  })

  it("aponta o certificado do provedor quando o nome existe mas a página no endereço certo também falha", async () => {
    const result = await testPublicLink("https://a-a.trycloudflare.com/?k=1", { health: async () => certificateFailure, lookup: async () => ({ exists: true, addresses: ["104.16.0.1"] }) })
    expect(result.cause).toBe("certificado")
  })

  it("diz que o link funciona quando só o DNS deste computador está atrasado", async () => {
    const health = async (_url: string, address?: string): Promise<HealthResult> => (address ? { ok: true, ms: 5 } : { ok: false, ms: 5, error: "getaddrinfo ENOTFOUND", code: "ENOTFOUND" })
    const result = await testPublicLink("https://a-a.trycloudflare.com/?k=1", { health, lookup: async () => ({ exists: true, addresses: ["104.16.0.1"] }) })
    expect(result.cause).toBe("dns-local")
  })

  it("passa direto quando o link responde", async () => {
    expect(await testPublicLink("https://a-a.trycloudflare.com/?k=1", { health: async () => ({ ok: true, ms: 80, status: 200 }) })).toEqual({ ok: true, ms: 80, status: 200 })
  })
})

describe("DNS direto", () => {
  it("espera o nome aparecer e devolve os endereços", async () => {
    let calls = 0
    const lookup = async (): Promise<NameAnswer> => (++calls < 3 ? { exists: false, addresses: [] } : { exists: true, addresses: ["1.2.3.4"] })
    expect(await waitForName("a.trycloudflare.com", { timeoutMs: 10_000, intervalMs: 2000, lookup, sleep: noSleep })).toEqual(["1.2.3.4"])
    expect(calls).toBe(3)
  })

  it("desiste no prazo com null e sobe o erro quando nenhuma consulta respondeu", async () => {
    expect(await waitForName("a.trycloudflare.com", { timeoutMs: 4000, intervalMs: 2000, lookup: async () => ({ exists: false, addresses: [] }), sleep: noSleep })).toBeNull()
    await expect(waitForName("a.trycloudflare.com", { timeoutMs: 4000, intervalMs: 2000, lookup: async () => { throw new Error("sem rede") }, sleep: noSleep })).rejects.toThrow("sem rede")
  })

  it("acha o domínio e reconhece erros de certificado", () => {
    expect(zoneOf("a-b-c.trycloudflare.com.")).toBe("trycloudflare.com")
    expect(isCertificateError("UNABLE_TO_VERIFY_LEAF_SIGNATURE")).toBe(true)
    expect(isCertificateError("ERR_TLS_CERT_ALTNAME_INVALID")).toBe(true)
    expect(isCertificateError("ENOTFOUND")).toBe(false)
  })
})
