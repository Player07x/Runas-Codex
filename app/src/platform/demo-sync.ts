import { MemorySyncNetwork, MemorySyncShell, MemorySyncVault, sha256Hex, type FetchFile, type MemoryFiles } from "../core/sync/memory"
import { worldFolder } from "../core/sync/paths"
import { SyncService } from "../core/sync/service"
import type { RemoteFile, ShellVault, SyncShell } from "../core/sync/shell"
import type { FileStat, SyncFile } from "../core/sync/types"

/**
 * Sincronização no app do navegador (U125): o cofre de exemplo da plataforma em memória, numa rede em memória onde
 * também está um “Desktop de exemplo” com “Adicionar aparelho” aberto. Ele confere o código e confirma sozinho, para
 * as telas da 1.10 serem conferidas sem dois aparelhos. Nada sai do navegador.
 */

/** O cofre de exemplo, como `memory-platform.ts` o entrega à sincronização. */
export interface BrowserVaultFiles {
  list(): SyncFile[]
  read(path: string): Promise<Uint8Array | null>
  stat(path: string): FileStat | null
  /** Grava e avisa a interface, como uma mudança feita fora do app. */
  put(path: string, bytes: Uint8Array): FileStat
  /** Para a `.trash` e avisa a interface. */
  toTrash(path: string): void
  /** Bytes direto na `.trash` (versão que perdeu um conflito nos dados das mesas). */
  keepInTrash(name: string, bytes: Uint8Array): void
  readOnly(): boolean
}

const sameStat = (a: FileStat | null, b: FileStat | null) => (a === null || b === null ? a === b : a.size === b.size && a.mtime === b.mtime)

class BrowserSyncVault implements ShellVault, MemoryFiles {
  constructor(private readonly files: BrowserVaultFiles, private readonly fetchFile: FetchFile) {}

  private check(path: string, expected: FileStat | null): void {
    if (this.files.readOnly()) throw new Error("Cofre em somente leitura. Libere a gravação em Configurações › Cofre.")
    if (!sameStat(this.files.stat(path), expected)) throw new Error(`${path} mudou neste aparelho.`)
  }

  private async fetchChecked(file: RemoteFile): Promise<Uint8Array> {
    const bytes = await this.fetchFile(file)
    if (bytes.length !== file.size || sha256Hex(bytes) !== file.hash) throw new Error(`${file.path} mudou no outro aparelho durante a rodada.`)
    return bytes
  }

  async list() { return this.files.list() }

  async read(path: string) {
    const stat = this.files.stat(path), bytes = await this.files.read(path)
    return stat && bytes ? { bytes, ...stat } : null
  }

  async hash(paths: string[]) {
    const result: Record<string, string> = {}
    for (const path of paths) { const bytes = await this.files.read(path); if (bytes) result[path] = sha256Hex(bytes) }
    return result
  }

  async download(file: RemoteFile, target: string, expected: FileStat | null) {
    const bytes = await this.fetchChecked(file)
    this.check(target, expected)
    return this.files.put(target, bytes)
  }

  async copy(from: string, to: string, hash: string, expectedFrom: FileStat, expected: FileStat | null) {
    if (!sameStat(this.files.stat(from), expectedFrom)) throw new Error(`${from} mudou neste aparelho.`)
    const bytes = await this.files.read(from)
    if (!bytes || sha256Hex(bytes) !== hash) throw new Error(`${from} mudou neste aparelho.`)
    this.check(to, expected)
    return this.files.put(to, bytes)
  }

  async trash(path: string, expected: FileStat) {
    this.check(path, expected)
    this.files.toTrash(path)
  }

  async keep(file: RemoteFile) {
    const bytes = await this.fetchChecked(file)
    if (this.files.readOnly()) throw new Error("Cofre em somente leitura. Libere a gravação em Configurações › Cofre.")
    this.files.keepInTrash(file.path.slice(file.path.lastIndexOf("/") + 1), bytes)
  }
}

const idOf = (label: string) => sha256Hex(new TextEncoder().encode(`runas-codex/exemplo/${label}`))

export async function createBrowserSyncShell(files: BrowserVaultFiles): Promise<SyncShell> {
  const network = new MemorySyncNetwork()
  const node = { device: idOf("navegador"), host: "192.168.0.20" }
  const shell = network.shell({ ...node, name: "Este navegador", platform: "navegador" }, node.host, new BrowserSyncVault(files, MemorySyncShell.fetcher(network, node)))
  await startDemoDesktop(network)
  // U130: para conferir “Pelo endereço” e o endereço digitado pelo nome. Um IP sem ninguém (192.168.0.77) não responde.
  network.setName("desktop-exemplo.local", ["192.168.0.31"])
  return shell
}

async function startDemoDesktop(network: MemorySyncNetwork): Promise<void> {
  let time = Date.parse("2026-12-03T10:00:00")
  const node = { device: idOf("desktop"), host: "192.168.0.31" }
  const vault = new MemorySyncVault(node.device, () => (time += 1000), MemorySyncShell.fetcher(network, node))
  vault.write("Notas/Do desktop de exemplo.md", "# Do desktop de exemplo\n\nEsta nota chegou do “Desktop de exemplo” pela sincronização. No navegador, nada sai desta aba.\n")
  const scenario = demoScenario()
  if (scenario) {
    // Uma versão mais antiga de uma nota que o navegador também tem: a primeira rodada guarda a daqui como cópia.
    const now = time
    time = Date.parse("2026-10-01T12:00:00Z")
    vault.write("Notas/Caderno.md", "# Caderno\n\nVersão escrita no “Desktop de exemplo” antes de parear.\n")
    time = now
    for (let n = 1; n <= 60; n++) vault.write(`Wikis/Reinos/Reino ${n}.md`, `# Reino ${n}\n`)
    for (let n = 1; n <= 3; n++) vault.write(`Notas/Rascunhos/Rascunho ${n}.md`, `# Rascunho ${n}\n`)
  }
  const shell = network.shell({ ...node, name: "Desktop de exemplo", platform: "windows" }, node.host, vault)
  if (scenario) {
    const listen = shell.listen.bind(shell)
    let deleted = false
    shell.listen = (handler) => listen(async (request) => {
      const reply = await handler(request)
      // O navegador avisa depois da primeira rodada dele: o “desktop” apaga uma pasta inteira (exclusão em massa).
      if (!deleted && request.path.endsWith("/changed")) {
        deleted = true
        setTimeout(() => {
          for (let n = 1; n <= 60; n++) vault.remove(`Wikis/Reinos/Reino ${n}.md`)
          for (let n = 1; n <= 3; n++) vault.remove(`Notas/Rascunhos/Rascunho ${n}.md`)
        }, 1500)
      }
      return reply
    })
  }
  const service = await SyncService.open(shell, { app: "1.10.0", includeWorlds: true, auto: true, vpn: false })
  vault.onChange = () => service.vaultChanged()
  if (scenario) void touchOpenWorlds(vault)
  // A pessoa “no desktop” confere o código e confirma; depois, manda a primeira rodada e deixa a tela aberta de novo.
  service.subscribe(() => {
    const status = service.status(), pairing = status.pairing
    if (pairing?.stage === "comparing" && !pairing.mine) void service.answerPairing(true)
    else if (pairing?.stage === "paired") {
      const other = pairing.other.device
      void service.closePairing()
      setTimeout(() => void service.firstSync(other), 300)
    } else if (!pairing && !status.peers.length) void service.openPairing()
  })
  await service.openPairing()
}

/**
 * `?sincronizacao-exemplo` (U129): o “Desktop de exemplo” traz uma versão diferente de “Notas/Caderno.md” (vira cópia
 * de conflito), apaga 63 notas depois da primeira rodada do navegador (exclusão em massa) e muda uma cena de cada mesa
 * criada no VTT do navegador (a mesa aberta recebe ao fechar). Só para conferir as telas; nada sai da aba.
 */
function demoScenario(): boolean {
  return typeof location !== "undefined" && new URLSearchParams(location.search).has("sincronizacao-exemplo")
}

async function touchOpenWorlds(vault: MemorySyncVault): Promise<void> {
  const { vtt } = await import("../vtt/api")
  const seen = new Set<string>()
  setInterval(() => {
    void vtt.listWorlds().then((worlds) => {
      for (const world of worlds) {
        const folder = worldFolder(world.path)
        if (!folder || seen.has(world.id)) continue
        seen.add(world.id)
        vault.write(`${folder}cenas/do-desktop.json`, `${JSON.stringify([{ id: "do-desktop", exemplo: "cena mudada no Desktop de exemplo" }])}\n`)
      }
    }, () => undefined)
  }, 3000)
}
