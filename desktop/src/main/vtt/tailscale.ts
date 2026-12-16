import { spawn, type ChildProcess } from "node:child_process"
import { access, constants } from "node:fs/promises"
import { delimiter, join } from "node:path"
import { platform } from "node:process"
import type { TunnelDetails } from "./cloudflared"

/**
 * Segunda saída do link público no PC (15/12/2026): o Tailscale Funnel. O app não instala nem configura o Tailscale; usa
 * o `tailscale` que a pessoa já tem, com o Funnel ligado na rede dela. O link (`https://<máquina>.<rede>.ts.net`) é fixo
 * de uma sessão para outra. O Funnel roda em primeiro plano, preso ao processo: quando o app o encerra (ou fecha), o
 * Tailscale tira a configuração sozinho, sem mexer no que a pessoa tenha configurado com `tailscale serve`.
 */

export const TAILSCALE_MISSING_MESSAGE = "O Tailscale não está instalado neste computador. Instale pelo site oficial (tailscale.com/download), entre na sua conta, ligue o Funnel na sua rede e tente de novo, ou volte a saída do link público para a Cloudflare."

/** Onde o instalador oficial põe o `tailscale` em cada sistema, além do PATH. */
export function tailscaleCandidates(os: NodeJS.Platform = platform, path = process.env.PATH ?? ""): string[] {
  const name = os === "win32" ? "tailscale.exe" : "tailscale"
  const fixed = os === "win32"
    ? ["C:\\Program Files\\Tailscale\\tailscale.exe"]
    : os === "darwin"
      ? ["/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale"]
      : ["/usr/bin/tailscale", "/usr/local/bin/tailscale", "/usr/sbin/tailscale"]
  const fromPath = path.split(os === "win32" ? ";" : delimiter).filter(Boolean).map((directory) => join(directory, name))
  return [...new Set([...fixed, ...fromPath])]
}

/** O primeiro `tailscale` que existe e pode ser executado, ou `null`. */
export async function findTailscale(candidates = tailscaleCandidates()): Promise<string | null> {
  for (const candidate of candidates) {
    try { await access(candidate, platform === "win32" ? constants.F_OK : constants.X_OK); return candidate } catch { /* próximo */ }
  }
  return null
}

/** Endereço do Funnel na saída do `tailscale funnel` (nunca o do painel de login). */
export function funnelUrl(output: string): string | null {
  const found = output.match(/https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net\/?/i)?.[0]
  return found ? found.replace(/\/$/, "") : null
}

/** Página do painel do Tailscale que liga o Funnel, quando ele está desligado na rede da pessoa. */
export function funnelEnableUrl(output: string): string | null {
  return output.match(/https:\/\/login\.tailscale\.com\/\S+/i)?.[0] ?? null
}

/** O que a saída do `tailscale` diz que impede o Funnel, já explicado; `null` se nada. */
export function funnelProblem(output: string, os: NodeJS.Platform = platform): string | null {
  const enable = funnelEnableUrl(output)
  if (enable) return `O Funnel está desligado na sua rede Tailscale. Abra ${enable} no navegador, ligue o Funnel e gere o link de novo.`
  if (/access denied|permission denied|serve config denied|not allowed/i.test(output)) {
    return os === "linux"
      ? "O Tailscale não deixa este usuário ligar o Funnel. Rode uma vez no terminal: sudo tailscale set --operator=$USER e gere o link de novo."
      : "O Tailscale recusou ligar o Funnel por falta de permissão. Abra o Tailscale como administrador uma vez e gere o link de novo."
  }
  if (/needslogin|not logged in|logged out/i.test(output)) return "O Tailscale deste computador não está conectado a uma conta. Entre no Tailscale e gere o link de novo."
  if (/tailscale is stopped|is tailscaled running|failed to connect to local tailscaled|connection refused/i.test(output)) return "O Tailscale está instalado, mas desligado. Ligue o Tailscale e gere o link de novo."
  if (/funnel[^\n]*not available|nodeAttr/i.test(output)) return "A sua rede Tailscale não permite o Funnel para este computador. No painel do Tailscale, ligue o Funnel (atributo funnel) e gere o link de novo."
  return null
}

export interface FunnelOptions {
  onExit?: (code: number | null) => void
  timeoutMs?: number
  /** Para os testes: como iniciar o processo. */
  spawnProcess?: typeof spawn
}

export const FUNNEL_TIMEOUT_MS = 30_000

/** Abre o Funnel na porta da sala, em primeiro plano. A URL sai quando o `tailscale` diz o endereço. */
export function startFunnel(binary: string, port: number, options: FunnelOptions = {}): { process: ChildProcess; url: Promise<string>; details: () => TunnelDetails | null; stop: () => void } {
  const child = (options.spawnProcess ?? spawn)(binary, ["funnel", `http://127.0.0.1:${port}`], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
  let found = false
  // SIGINT é o Ctrl+C que o próprio `tailscale funnel` espera para limpar a configuração.
  const stop = () => { if (child.exitCode === null) child.kill(platform === "win32" ? undefined : "SIGINT") }
  const url = new Promise<string>((resolveUrl, rejectUrl) => {
    let output = ""
    const timer = setTimeout(() => reject(new Error(funnelProblem(output) ?? `O Tailscale Funnel não ficou pronto em ${Math.round((options.timeoutMs ?? FUNNEL_TIMEOUT_MS) / 1000)} s. Confira se o Tailscale está conectado e com o Funnel ligado.`)), options.timeoutMs ?? FUNNEL_TIMEOUT_MS)
    function reject(error: Error) { clearTimeout(timer); rejectUrl(error); if (!found) stop() }
    const onData = (chunk: Buffer) => {
      if (found) return
      output = `${output}${chunk.toString("utf8")}`.slice(-8000)
      const problem = funnelProblem(output)
      if (problem) { reject(new Error(problem)); return }
      const address = funnelUrl(output)
      if (address) { found = true; clearTimeout(timer); resolveUrl(address) }
    }
    child.stdout?.on("data", onData)
    child.stderr?.on("data", onData)
    child.once("error", (error: Error & { code?: string }) => reject(error.code === "ENOENT" ? new Error(TAILSCALE_MISSING_MESSAGE) : error))
    child.once("exit", (code) => {
      if (!found) reject(new Error(funnelProblem(output) ?? `O tailscale encerrou antes de abrir o Funnel (${code ?? "sem código"}).${output.trim() ? ` Ele disse: ${output.trim().slice(-300)}` : ""}`))
      else options.onExit?.(code)
    })
  })
  return { process: child, url, details: () => (found ? { location: null, protocol: null, provider: "tailscale" } : null), stop }
}
