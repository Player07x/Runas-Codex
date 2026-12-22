import { homedir } from "node:os"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { app } from "electron"
import type { AutostartStatus } from "../../../app/src/platform/platform"

/**
 * “Abrir com o sistema, já na bandeja”: o app abre no login com `--bandeja`, sem janela, para sincronizar e lembrar.
 * Linux: um `.desktop` em `~/.config/autostart` (o padrão do XDG, que GNOME, KDE e os outros leem), com a marca do app:
 * só esse arquivo ele troca ou apaga. Windows: a entrada “Executar” do usuário, pelo próprio Electron.
 */

export const AUTOSTART_ARG = "--bandeja"
/** Marca do `.desktop` escrito pelo app. Um arquivo com o mesmo nome e sem ela é da pessoa e fica como está. */
export const AUTOSTART_MARK = "X-Runas-Codex-Autostart=true"
const FILE_NAME = "runas-codex.desktop"

/** `~/.config/autostart/runas-codex.desktop`, ou dentro de `$XDG_CONFIG_HOME` se a pessoa mudou a pasta. */
export function autostartFile(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  const config = env.XDG_CONFIG_HOME?.startsWith("/") ? env.XDG_CONFIG_HOME : join(home, ".config")
  return join(config, "autostart", FILE_NAME)
}

/**
 * Como chamar o app na linha `Exec`: o AppImage pelo caminho dele (não fica no PATH; o app atualiza o arquivo no mesmo
 * lugar), o `.deb` pelo `runas-codex` de /usr/bin. Caminho com espaço ou símbolo vai entre aspas, com as regras do
 * `.desktop`: dentro das aspas, `"`, `` ` ``, `$` e `\` levam `\`; depois a barra dobra de novo (o valor é texto) e `%`
 * vira `%%` (senão seria um código de campo).
 */
export function autostartCommand(env: NodeJS.ProcessEnv = process.env): string {
  const path = env.APPIMAGE
  if (!path) return "runas-codex"
  if (/[\r\n]/.test(path)) throw new Error("O caminho do AppImage tem uma quebra de linha; mova o arquivo para outra pasta.")
  const quoted = /^[\w./+-]+$/.test(path) ? path : `"${path.replace(/(["`$\\])/g, "\\$1")}"`
  return quoted.replace(/\\/g, "\\\\").replace(/%/g, "%%")
}

export function autostartEntry(command: string): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Runas-Codex",
    "Comment=Abre o Runas-Codex na bandeja, para sincronizar e lembrar",
    `Exec=${command} ${AUTOSTART_ARG}`,
    "Icon=runas-codex",
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    // Uns segundos depois do login, para o ícone da bandeja achar o painel já pronto.
    "X-GNOME-Autostart-Delay=10",
    AUTOSTART_MARK,
    "",
  ].join("\n")
}

const readText = (path: string) => readFile(path, "utf8").catch(() => null)

/** O `.desktop` do login no Linux. `file` e `command` vêm de fora para os testes usarem uma pasta temporária. */
export class LinuxAutostart {
  constructor(private readonly file: string, private readonly command: string) {}

  async status(): Promise<AutostartStatus> {
    const text = await readText(this.file)
    if (text === null) return { supported: true, enabled: false }
    if (!text.includes(AUTOSTART_MARK)) return { supported: true, enabled: false, reason: this.foreign() }
    return { supported: true, enabled: true }
  }

  async set(enabled: boolean): Promise<AutostartStatus> {
    const text = await readText(this.file)
    if (text !== null && !text.includes(AUTOSTART_MARK)) {
      if (enabled) throw new Error(this.foreign())
      return { supported: true, enabled: false, reason: this.foreign() }
    }
    if (!enabled) {
      await rm(this.file, { force: true })
      return { supported: true, enabled: false }
    }
    await mkdir(dirname(this.file), { recursive: true })
    // Troca de uma vez: o sistema nunca lê um arquivo pela metade.
    await writeFile(`${this.file}.novo`, autostartEntry(this.command), { mode: 0o644 })
    await rename(`${this.file}.novo`, this.file)
    return { supported: true, enabled: true }
  }

  /** Ao abrir: se o AppImage mudou de lugar, o arquivo passa a apontar para o novo (só o arquivo do app). */
  async refresh(): Promise<void> {
    const text = await readText(this.file)
    if (text !== null && text.includes(AUTOSTART_MARK) && text !== autostartEntry(this.command)) await this.set(true)
  }

  private foreign(): string {
    return `Já existe um ${FILE_NAME} na pasta de início automático, criado fora do app. Apague-o em ${dirname(this.file)} para o app cuidar disso.`
  }
}

const UNSUPPORTED: AutostartStatus = { supported: false, enabled: false, reason: "Disponível no app instalado, no Windows e no Linux." }

function linux(): LinuxAutostart {
  return new LinuxAutostart(autostartFile(), autostartCommand())
}

/** Em desenvolvimento, o registro apontaria para o Electron de `node_modules`: só o app instalado se registra. */
const available = () => app.isPackaged && (process.platform === "linux" || process.platform === "win32")

export async function autostartStatus(): Promise<AutostartStatus> {
  if (!available()) return UNSUPPORTED
  if (process.platform === "win32") return { supported: true, enabled: app.getLoginItemSettings({ args: [AUTOSTART_ARG] }).openAtLogin }
  return linux().status()
}

export async function setAutostart(enabled: boolean): Promise<AutostartStatus> {
  if (!available()) throw new Error(UNSUPPORTED.reason)
  if (process.platform === "win32") {
    app.setLoginItemSettings({ openAtLogin: enabled, args: [AUTOSTART_ARG] })
    return autostartStatus()
  }
  return linux().set(enabled)
}

/** Ao abrir o app instalado no Linux: mantém o caminho do AppImage em dia. Erros aqui não atrapalham a abertura. */
export function refreshAutostart(): void {
  if (available() && process.platform === "linux") void Promise.resolve().then(() => linux().refresh()).catch(() => undefined)
}
