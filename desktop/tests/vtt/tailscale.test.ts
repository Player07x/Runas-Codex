import { EventEmitter } from "node:events"
import { PassThrough } from "node:stream"
import { describe, expect, it } from "vitest"
import { funnelProblem, funnelUrl, startFunnel, tailscaleCandidates, TAILSCALE_MISSING_MESSAGE } from "../../src/main/vtt/tailscale"

/** Um `tailscale` falso: o teste escreve na saída e encerra. */
function fakeProcess() {
  const emitter = new EventEmitter()
  const child = Object.assign(emitter, {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null as number | null,
    signals: [] as (string | undefined)[],
    kill(signal?: string) { child.signals.push(signal); child.exitCode = 0; emitter.emit("exit", 0); return true },
  })
  return child
}

describe("Tailscale Funnel", () => {
  it("lê o endereço do Funnel e ignora o painel de login", () => {
    const output = "Available on the internet:\n\nhttps://pc-do-mestre.tail1234.ts.net/\n|-- / proxy http://127.0.0.1:30000\n\nPress Ctrl+C to exit."
    expect(funnelUrl(output)).toBe("https://pc-do-mestre.tail1234.ts.net")
    expect(funnelUrl("To enable, visit:\n\n https://login.tailscale.com/f/funnel?node=abc")).toBeNull()
  })

  it("explica Funnel desligado, permissão e Tailscale parado", () => {
    expect(funnelProblem("Funnel is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/funnel?node=abc\n")).toContain("https://login.tailscale.com/f/funnel?node=abc")
    expect(funnelProblem("Access denied: serve config denied", "linux")).toContain("sudo tailscale set --operator=$USER")
    expect(funnelProblem("failed to connect to local tailscaled; it doesn't appear to be running")).toContain("desligado")
    expect(funnelProblem("Logged out.\nNeedsLogin")).toContain("conta")
    expect(funnelProblem("Available on the internet:\n\nhttps://pc.tail1234.ts.net/")).toBeNull()
  })

  it("procura o tailscale nos lugares do instalador oficial e no PATH", () => {
    expect(tailscaleCandidates("win32", "C:\\bin")).toContain("C:\\Program Files\\Tailscale\\tailscale.exe")
    expect(tailscaleCandidates("linux", "/opt/x")).toEqual(expect.arrayContaining(["/usr/bin/tailscale", "/opt/x/tailscale"]))
  })

  it("abre em primeiro plano na porta da sala e entrega a URL", async () => {
    const child = fakeProcess()
    let args: readonly string[] = []
    const funnel = startFunnel("/usr/bin/tailscale", 30000, { spawnProcess: ((_bin: string, given: readonly string[]) => { args = given; return child }) as never })
    child.stdout.write("Available on the internet:\n\nhttps://pc.tail1234.ts.net/\n")
    await expect(funnel.url).resolves.toBe("https://pc.tail1234.ts.net")
    expect(args).toEqual(["funnel", "http://127.0.0.1:30000"])
    expect(funnel.details()).toEqual({ location: null, protocol: null, provider: "tailscale" })
  })

  it("encerra e explica quando o Funnel está desligado na rede", async () => {
    const child = fakeProcess()
    const funnel = startFunnel("/usr/bin/tailscale", 30000, { spawnProcess: (() => child) as never })
    child.stderr.write("Funnel is not enabled on your tailnet.\nTo enable, visit:\n\n https://login.tailscale.com/f/funnel?node=abc\n")
    await expect(funnel.url).rejects.toThrow("O Funnel está desligado")
    expect(child.signals.length).toBe(1)
  })

  it("diz para instalar quando o tailscale não existe", async () => {
    const child = fakeProcess()
    const funnel = startFunnel("/nao/existe/tailscale", 30000, { spawnProcess: (() => child) as never })
    child.emit("error", Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }))
    await expect(funnel.url).rejects.toThrow(TAILSCALE_MISSING_MESSAGE)
  })
})
