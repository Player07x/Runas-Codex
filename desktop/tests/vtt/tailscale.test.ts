import { EventEmitter } from "node:events"
import { PassThrough } from "node:stream"
import { describe, expect, it } from "vitest"
import type { PublicAction } from "../../../app/src/vtt/shared/ipc"
import { FUNNEL_MISSING_MESSAGE, FUNNEL_STOPPED_MESSAGE, funnelBinaryPath, parseFunnelLine, startFunnel } from "../../src/main/vtt/tailscale"

/** Um `runas-funnel` falso: o teste escreve na saída e encerra. */
function fakeProcess() {
  const emitter = new EventEmitter()
  const child = Object.assign(emitter, {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null as number | null,
    signals: [] as (string | undefined)[],
    kill(signal?: string) { child.signals.push(signal); child.exitCode = 0; emitter.emit("exit", 0); return true },
  })
  return child
}

const line = (value: object) => `${JSON.stringify(value)}\n`

describe("Tailscale Funnel embutido", () => {
  it("só aceita páginas do Tailscale e endereços ts.net", () => {
    expect(parseFunnelLine('{"event":"login","url":"https://login.tailscale.com/a/abc123"}')).toEqual({ event: "login", url: "https://login.tailscale.com/a/abc123" })
    expect(parseFunnelLine('{"event":"enable-funnel","url":"https://login.tailscale.com/f/funnel?node=n3it"}')).toEqual({ event: "enable-funnel", url: "https://login.tailscale.com/f/funnel?node=n3it" })
    expect(parseFunnelLine('{"event":"login","url":"https://login.tailscale.com.evil.example/a/x"}')).toBeNull()
    expect(parseFunnelLine('{"event":"enable-funnel","url":"javascript:alert(1)"}')).toBeNull()
    expect(parseFunnelLine('{"event":"ready","url":"https://runas-codex.tail1234.ts.net"}')).toEqual({ event: "ready", url: "https://runas-codex.tail1234.ts.net" })
    expect(parseFunnelLine('{"event":"ready","url":"https://exemplo.com"}')).toBeNull()
    expect(parseFunnelLine("tsnet: starting")).toBeNull()
  })

  it("acha o programa nos recursos do app instalado e em resources/ no desenvolvimento", () => {
    expect(funnelBinaryPath(true, "/opt/Runas-Codex/resources", "/x", "linux")).toBe("/opt/Runas-Codex/resources/funnel/runas-funnel")
    expect(funnelBinaryPath(false, "/r", "/repo/desktop", "win32")).toMatch(/resources[\\/]funnel[\\/]runas-funnel\.exe$/)
  })

  it("serve a porta da sala com o estado nos dados do app e entrega a URL", async () => {
    const child = fakeProcess()
    let args: readonly string[] = []
    let env: NodeJS.ProcessEnv = {}
    const funnel = startFunnel("/app/funnel/runas-funnel", 30000, { stateDir: "/dados/tailscale", spawnProcess: ((_bin: string, given: readonly string[], options: { env: NodeJS.ProcessEnv }) => { args = given; env = options.env; return child }) as never })
    child.stdout.write(line({ event: "ready", url: "https://runas-codex.tail1234.ts.net" }))
    await expect(funnel.url).resolves.toBe("https://runas-codex.tail1234.ts.net")
    expect(args).toEqual(["serve", "--dir", "/dados/tailscale", "--hostname", "runas-codex", "--target", "http://127.0.0.1:30000"])
    expect(env.TS_NO_LOGS_NO_SUPPORT).toBe("true")
    expect(funnel.details()).toEqual({ location: null, protocol: null, provider: "tailscale" })
  })

  it("mostra o login e depois o Funnel ao painel, e limpa quando o link sai", async () => {
    const child = fakeProcess()
    const actions: (PublicAction | null)[] = []
    const funnel = startFunnel("/f", 30000, { stateDir: "/d", timeoutMs: 50, onAction: (action) => actions.push(action), spawnProcess: (() => child) as never })
    child.stdout.write(line({ event: "login", url: "https://login.tailscale.com/a/abc" }))
    // Esperando a pessoa no navegador, o prazo curto não vale.
    await new Promise((resolve) => setTimeout(resolve, 120))
    const enable = line({ event: "enable-funnel", url: "https://login.tailscale.com/f/funnel?node=n1" })
    child.stdout.write(enable.slice(0, 20))
    child.stdout.write(enable.slice(20))
    child.stdout.write(line({ event: "ready", url: "https://runas-codex.tail1234.ts.net" }))
    await expect(funnel.url).resolves.toBe("https://runas-codex.tail1234.ts.net")
    expect(actions).toEqual([
      { kind: "tailscale-login", url: "https://login.tailscale.com/a/abc" },
      { kind: "tailscale-funnel", url: "https://login.tailscale.com/f/funnel?node=n1" },
      null,
    ])
  })

  it("repassa o erro do programa e encerra", async () => {
    const child = fakeProcess()
    const funnel = startFunnel("/f", 30000, { stateDir: "/d", spawnProcess: (() => child) as never })
    child.stdout.write(line({ event: "error", message: "O Funnel não pode ser ligado nesta rede Tailscale: x" }))
    await expect(funnel.url).rejects.toThrow("O Funnel não pode ser ligado")
    expect(child.signals.length).toBe(1)
  })

  it("desiste se o Tailscale não conecta no prazo", async () => {
    const child = fakeProcess()
    const funnel = startFunnel("/f", 30000, { stateDir: "/d", timeoutMs: 20, spawnProcess: (() => child) as never })
    await expect(funnel.url).rejects.toThrow("não conectou")
  })

  it("encerrado pelo app não vira erro de conexão", async () => {
    const child = fakeProcess()
    const funnel = startFunnel("/f", 30000, { stateDir: "/d", spawnProcess: (() => child) as never })
    funnel.stop()
    await expect(funnel.url).rejects.toThrow(FUNNEL_STOPPED_MESSAGE)
  })

  it("explica quando a instalação veio sem o programa", async () => {
    const child = fakeProcess()
    const funnel = startFunnel("/nao/existe", 30000, { stateDir: "/d", spawnProcess: (() => child) as never })
    child.emit("error", Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }))
    await expect(funnel.url).rejects.toThrow(FUNNEL_MISSING_MESSAGE)
  })
})
