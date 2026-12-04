import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { parsePairingLink } from "../../app/src/core/sync/pairing"
import { SyncService, type Timers } from "../../app/src/core/sync/service"
import type { SyncShell } from "../../app/src/core/sync/shell"
import { SyncHost } from "../src/main/sync/host"

/**
 * Dois aparelhos no loopback, cada um com o seu cofre no disco, o seu certificado e o seu servidor TLS: o motor de
 * verdade (`SyncService`) sobre a casca de verdade do desktop (`SyncHost`), sem o Electron no meio.
 */

/** Esperas curtas viram imediatas; a rodada periódica (10 min) fica e o `close` a cancela. */
const fast: Timers = { set: (callback, ms) => setTimeout(callback, ms >= 60_000 ? ms : 0), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }

let base: string
const hosts: SyncHost[] = []
const services: SyncService[] = []
beforeEach(async () => { base = await mkdtemp(join(tmpdir(), "runas-sync-e2e-")) })
afterEach(async () => {
  await Promise.all(services.splice(0).map(service => service.close()))
  await Promise.all(hosts.splice(0).map(host => host.stop()))
  await rm(base, { recursive: true, force: true })
})

/** A casca da janela (electron-sync.ts) sem o IPC: cada método vai direto ao `SyncHost`. */
function shellOf(host: SyncHost): SyncShell {
  const make = (session: number): SyncShell => ({
    identity: () => host.identity(),
    loadState: (scope, name) => host.loadState(session, scope, name),
    saveState: (scope, name, text) => host.saveState(session, scope, name, text),
    vault: {
      list: () => host.list(session),
      hash: paths => host.hash(session, paths),
      download: (file, target, expected) => host.download(session, file, target, expected),
      copy: (from, to, hash, expectedFrom, expected) => host.copy(session, from, to, hash, expectedFrom, expected),
      trash: (path, expected) => host.trash(session, path, expected),
      keep: file => host.keep(session, file),
    },
    listen: handler => host.listen(session, handler),
    close: () => host.close(session),
    announce: message => host.announce(message),
    onBeacon: () => () => undefined,
    request: (target, request) => host.request(target, request),
    addresses: async () => ["127.0.0.1"],
    ...(session === 0 ? { forVault: async () => make(host.forVault()) } : {}),
  })
  return make(0)
}

async function device(name: string, files: Record<string, string> = {}) {
  const vault = { root: join(base, name, "cofre") }
  await mkdir(vault.root, { recursive: true })
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(vault.root, path, ".."), { recursive: true })
    await writeFile(join(vault.root, path), text)
  }
  const host = new SyncHost({
    folder: join(base, name, "perfil", "sincronizacao"),
    root: () => vault.root,
    write: async (root, _path, task) => { if (root !== vault.root) throw new Error("O cofre mudou durante a sincronização."); return task() },
    host: "127.0.0.1",
    ports: [0],
  })
  hosts.push(host)
  const service = await SyncService.open(shellOf(host), { app: "1.10.0", includeWorlds: true, auto: true, vpn: false, timers: fast, pollMs: 1 })
  services.push(service)
  return { name, vault, host, service, read: (path: string) => readFile(join(vault.root, path), "utf8") }
}
type Device = Awaited<ReturnType<typeof device>>

async function settle(...devices: Device[]) {
  for (let i = 0; i < 30; i++) {
    await Promise.all(devices.map(item => item.service.idle()))
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

async function pair(host: Device, guest: Device) {
  await host.service.openPairing()
  const open = host.service.status().pairing
  if (open?.stage !== "open") throw new Error("pareamento não abriu")
  const link = parsePairingLink(open.link, { vpn: false })!
  expect(link.addresses[0]).toMatch(/^127\.0\.0\.1:\d+$/)
  await guest.service.pair({ device: link.device, address: link.addresses[0]!, token: link.token, name: link.name })
  const a = host.service.status().pairing, b = guest.service.status().pairing
  if (a?.stage !== "comparing" || b?.stage !== "comparing") throw new Error(`não chegou ao código: ${JSON.stringify([a, b])}`)
  expect(a.code).toBe(b.code)
  await host.service.answerPairing(true)
  await guest.service.answerPairing(true)
  expect(guest.service.status().pairing?.stage).toBe("paired")
  await host.service.closePairing()
  await guest.service.closePairing()
}

const tree = async (root: string): Promise<string[]> => {
  const out: string[] = []
  const walk = async (dir: string, rel: string) => {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      const path = rel ? `${rel}/${item.name}` : item.name
      if (item.isDirectory()) await walk(join(dir, item.name), path)
      else out.push(path)
    }
  }
  await walk(root, "")
  return out.sort()
}

describe("dois desktops sincronizando pela rede de verdade (TLS no loopback)", () => {
  it("pareiam pelo QR e a primeira rodada traz notas, anexos e mesas para os dois lados", async () => {
    const notebook = await device("notebook", { "Notas/Aldren.md": "# Aldren\n", "Anexos/mapa.png": "\u0089PNG falso", ".runas/mesas/porto/mesa.json": "{\"id\":\"porto\"}", ".obsidian/app.json": "{}" })
    const desktop = await device("desktop", { "Notas/Do desktop.md": "# Do desktop\n" })
    await pair(notebook, desktop)
    await desktop.service.firstSync(notebook.service.identity.device)
    await notebook.service.firstSync(desktop.service.identity.device)
    await settle(notebook, desktop)
    const expected = [".runas/mesas/porto/mesa.json", "Anexos/mapa.png", "Notas/Aldren.md", "Notas/Do desktop.md"]
    expect((await tree(desktop.vault.root)).filter(path => !path.startsWith(".obsidian"))).toEqual(expected)
    expect((await tree(notebook.vault.root)).filter(path => !path.startsWith(".obsidian"))).toEqual(expected)
    expect(await desktop.read("Anexos/mapa.png")).toBe("\u0089PNG falso")
    // As preferências do Obsidian não viajam.
    expect(await tree(desktop.vault.root)).not.toContain(".obsidian/app.json")
    expect(desktop.service.status().peers[0]).toMatchObject({ name: notebook.service.identity.name, error: null, last: { failed: [] } })
  })

  it("uma edição avisa o par, que puxa sozinho; o apagado vai para a lixeira do outro", async () => {
    const notebook = await device("notebook", { "Notas/a.md": "v1" })
    const desktop = await device("desktop")
    await pair(notebook, desktop)
    await desktop.service.firstSync(notebook.service.identity.device)
    await notebook.service.firstSync(desktop.service.identity.device)
    await settle(notebook, desktop)
    expect(await desktop.read("Notas/a.md")).toBe("v1")

    await writeFile(join(notebook.vault.root, "Notas/a.md"), "v2, editada no notebook")
    notebook.service.vaultChanged()
    await settle(notebook, desktop)
    expect(await desktop.read("Notas/a.md")).toBe("v2, editada no notebook")

    await rm(join(notebook.vault.root, "Notas/a.md"))
    notebook.service.vaultChanged()
    await settle(notebook, desktop)
    expect(await tree(desktop.vault.root)).toEqual([".trash/a.md"])
    expect(await desktop.read(".trash/a.md")).toBe("v2, editada no notebook")
  })

  it("editado nos dois ao mesmo tempo: fica um, o outro vira cópia de conflito nos dois aparelhos", async () => {
    const notebook = await device("notebook", { "Notas/a.md": "base" })
    const desktop = await device("desktop")
    await pair(notebook, desktop)
    await desktop.service.firstSync(notebook.service.identity.device)
    await notebook.service.firstSync(desktop.service.identity.device)
    await settle(notebook, desktop)

    notebook.service.setOptions({ auto: false })
    desktop.service.setOptions({ auto: false })
    await writeFile(join(notebook.vault.root, "Notas/a.md"), "do notebook")
    notebook.service.vaultChanged()
    await new Promise(resolve => setTimeout(resolve, 20))
    await writeFile(join(desktop.vault.root, "Notas/a.md"), "do desktop")
    desktop.service.vaultChanged()
    await desktop.service.syncNow()
    await notebook.service.syncNow()
    await settle(notebook, desktop)
    for (const item of [notebook, desktop]) {
      const files = await tree(item.vault.root)
      expect(files).toHaveLength(2)
      expect(files[0]).toBe("Notas/a.md")
      expect(files[1]).toMatch(/^Notas\/a\.sync-conflict-\d{8}-\d{6}-[0-9A-F]{7}\.md$/)
    }
    expect(await notebook.read("Notas/a.md")).toBe(await desktop.read("Notas/a.md"))
    expect(new Set([await notebook.read("Notas/a.md"), await notebook.read((await tree(notebook.vault.root))[1]!)])).toEqual(new Set(["do notebook", "do desktop"]))
  })

  it("trocar de cofre: o que o serviço do cofre anterior pedir depois é recusado", async () => {
    const notebook = await device("notebook", { "Notas/a.md": "a" })
    const shell = shellOf(notebook.host)
    const first = await shell.forVault!()
    expect((await first.vault.list()).map(file => file.path)).toEqual(["Notas/a.md"])
    // Outra sessão (o serviço do cofre novo) invalida a anterior.
    await shell.forVault!()
    await expect(first.vault.list()).rejects.toThrow("O cofre mudou")
    await expect(first.saveState("vault", "indice", "{}")).rejects.toThrow("O cofre mudou")
  })

  it("servidor preso ao loopback (o `--smoke`): o QR leva só esse endereço, não os da rede", async () => {
    const notebook = await device("notebook", { "Notas/a.md": "a" })
    expect(notebook.host.addresses()).toEqual(["127.0.0.1"])
  })
})
