import { spawn, type ChildProcess } from "node:child_process"
import { access, constants } from "node:fs/promises"
import { join } from "node:path"
import { platform } from "node:process"
import type { PublicAction } from "../../../../app/src/vtt/shared/ipc"
import type { TunnelDetails } from "./cloudflared"

/**
 * Segunda saída do link público no PC: o Tailscale Funnel. Desde 16/12/2026 o Tailscale vem dentro do app
 * (`runas-funnel`, em `desktop/funnel/`, feito com o tsnet): não instala nada no sistema nem pede administrador, e não
 * depende de um Tailscale que a pessoa tenha. A conta e o nó ficam nos dados do app. Na primeira vez o programa pede
 * para entrar na conta Tailscale e, se preciso, para ligar o Funnel na rede; o painel mostra essas páginas e o link sai
 * sozinho quando a pessoa termina. O link (`https://runas-codex.<rede>.ts.net`) é fixo de uma sessão para outra.
 */

export const FUNNEL_MISSING_MESSAGE = "Esta instalação do Runas-Codex veio sem o Tailscale Funnel. Use a Cloudflare como saída do link público, ou instale a versão mais nova do app."

export const FUNNEL_HOSTNAME = "runas-codex"

export function funnelBinaryName(os: NodeJS.Platform = platform): string {
  return os === "win32" ? "runas-funnel.exe" : "runas-funnel"
}

/** Onde o `runas-funnel` fica: nos recursos do app instalado, ou em `desktop/resources/funnel` no desenvolvimento. */
export function funnelBinaryPath(packaged: boolean, resourcesPath: string, appPath: string, os: NodeJS.Platform = platform): string {
  return packaged ? join(resourcesPath, "funnel", funnelBinaryName(os)) : join(appPath, "resources", "funnel", funnelBinaryName(os))
}

/** O `runas-funnel` se ele existe e pode ser executado, ou `null`. */
export async function findFunnel(path: string): Promise<string | null> {
  try { await access(path, platform === "win32" ? constants.F_OK : constants.X_OK); return path } catch { return null }
}

/** Uma linha da saída do `runas-funnel`, já conferida. */
export type FunnelEvent =
  | { event: "login" | "enable-funnel"; url: string }
  | { event: "ready"; url: string }
  | { event: "error"; message: string }

const TAILSCALE_PAGE = /^https:\/\/login\.tailscale\.com\/[\w\-./?=&%~+]*$/i
const FUNNEL_ADDRESS = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net$/i

/** Só aceita páginas do próprio Tailscale e endereços `*.ts.net`: o painel abre esses links no navegador. */
export function parseFunnelLine(line: string): FunnelEvent | null {
  let value: unknown
  try { value = JSON.parse(line) } catch { return null }
  if (!value || typeof value !== "object") return null
  const record = value as Record<string, unknown>
  if ((record.event === "login" || record.event === "enable-funnel") && typeof record.url === "string" && TAILSCALE_PAGE.test(record.url)) return { event: record.event, url: record.url }
  if (record.event === "ready" && typeof record.url === "string" && FUNNEL_ADDRESS.test(record.url)) return { event: "ready", url: record.url }
  if (record.event === "error" && typeof record.message === "string") return { event: "error", message: record.message.slice(0, 500) }
  return null
}

export interface FunnelOptions {
  /** Pasta da conta e do nó do Tailscale (dados do app). */
  stateDir: string
  /** O Tailscale pede algo à pessoa (`null`: não pede mais). */
  onAction?: (action: PublicAction | null) => void
  onExit?: (code: number | null) => void
  /** Prazo sem nada para a pessoa fazer (o Tailscale conectando). */
  timeoutMs?: number
  /** Prazo para a pessoa entrar na conta ou ligar o Funnel no navegador. */
  actionTimeoutMs?: number
  /** Para os testes: como iniciar o processo. */
  spawnProcess?: typeof spawn
}

export const FUNNEL_TIMEOUT_MS = 60_000
export const FUNNEL_ACTION_TIMEOUT_MS = 15 * 60_000
export const FUNNEL_STOPPED_MESSAGE = "O Funnel foi encerrado."

/** Abre o Funnel na porta da sala. A URL sai quando o `runas-funnel` diz que está servindo. */
export function startFunnel(binary: string, port: number, options: FunnelOptions): { process: ChildProcess; url: Promise<string>; details: () => TunnelDetails | null; stop: () => void } {
  const child = (options.spawnProcess ?? spawn)(binary, ["serve", "--dir", options.stateDir, "--hostname", FUNNEL_HOSTNAME, "--target", `http://127.0.0.1:${port}`], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    // Os registros do Tailscale ficam só neste computador.
    env: { ...process.env, TS_NO_LOGS_NO_SUPPORT: "true" },
  })
  let found = false
  let stopped = false
  // Fechar a entrada padrão é o combinado para o `runas-funnel` sair; o sinal garante.
  const stop = () => {
    stopped = true
    child.stdin?.end()
    if (child.exitCode === null) child.kill(platform === "win32" ? undefined : "SIGTERM")
  }
  const url = new Promise<string>((resolveUrl, rejectUrl) => {
    let errors = ""
    let buffer = ""
    let timer: ReturnType<typeof setTimeout> | undefined
    const arm = (ms: number, message: string) => { clearTimeout(timer); timer = setTimeout(() => reject(new Error(message)), ms) }
    function reject(error: Error) {
      clearTimeout(timer)
      options.onAction?.(null)
      rejectUrl(error)
      if (!found) stop()
    }
    const timeout = options.timeoutMs ?? FUNNEL_TIMEOUT_MS
    arm(timeout, `O Tailscale não conectou em ${Math.round(timeout / 1000)} s. Confira a internet deste computador e gere o link de novo.`)
    child.stdout?.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8")
      const lines = buffer.split("\n")
      buffer = (lines.pop() ?? "").slice(-8000)
      for (const line of lines) {
        if (found) return
        const event = parseFunnelLine(line.trim())
        if (!event) continue
        if (event.event === "error") { reject(new Error(event.message)); return }
        if (event.event === "ready") { found = true; clearTimeout(timer); options.onAction?.(null); resolveUrl(event.url); return }
        options.onAction?.({ kind: event.event === "login" ? "tailscale-login" : "tailscale-funnel", url: event.url })
        arm(options.actionTimeoutMs ?? FUNNEL_ACTION_TIMEOUT_MS, event.event === "login"
          ? "A entrada na conta do Tailscale não terminou a tempo. Gere o link de novo quando quiser continuar."
          : "O Funnel não foi ligado na rede Tailscale a tempo. Gere o link de novo quando quiser continuar.")
      }
    })
    child.stderr?.on("data", (chunk: Buffer) => { errors = `${errors}${chunk.toString("utf8")}`.slice(-2000) })
    child.once("error", (error: Error & { code?: string }) => reject(error.code === "ENOENT" ? new Error(FUNNEL_MISSING_MESSAGE) : error))
    child.once("exit", (code) => {
      if (!found) reject(new Error(stopped ? FUNNEL_STOPPED_MESSAGE : `O Tailscale encerrou antes de abrir o Funnel (${code ?? "sem código"}).${errors.trim() ? ` Ele disse: ${errors.trim().slice(-300)}` : ""}`))
      else options.onExit?.(code)
    })
  })
  return { process: child, url, details: () => (found ? { location: null, protocol: null, provider: "tailscale" } : null), stop }
}
