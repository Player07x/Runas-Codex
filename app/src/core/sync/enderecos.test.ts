import { afterEach, describe, expect, it } from "vitest"
import { addressKind, hostAllowed, isHostName, isStoredTypedAddress, parseTypedAddress, typedText } from "./addresses"
import { addTypedAddress, MAX_MANUAL_ADDRESSES, parseDevices, rememberAddress, removeTypedAddress, serializeDevices, type PairedDevice } from "./devices"
import { MemorySyncNetwork, MemorySyncShell, MemorySyncVault } from "./memory"
import { commitmentOf, newNonce, parsePairStart } from "./pairing"
import { routeOf, SYNC_PROTOCOL, syncRequests, type SyncPlatformKind, type SyncReply } from "./protocol"
import { SyncService, type Timers } from "./service"
import type { DeviceId } from "./types"

/** U130: endereços digitados, a faixa da VPN pessoal, “Testar conexão” e parear digitando o endereço. */

const NOTEBOOK = "1".repeat(64), DESKTOP = "2".repeat(64), PHONE = "3".repeat(64), STRANGER = "9".repeat(64)
const fast: Timers = { set: (callback, ms) => setTimeout(callback, ms >= 60_000 ? ms : 0), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }

const opened: SyncService[] = []
afterEach(async () => { await Promise.all(opened.splice(0).map(service => service.close())) })

function world() {
  const network = new MemorySyncNetwork()
  let time = Date.UTC(2026, 11, 4, 12)
  const clock = () => (time += 1000)
  async function device(id: DeviceId, name: string, platform: SyncPlatformKind, host: string, options: { vpn?: boolean } = {}) {
    const vault = new MemorySyncVault(id, clock, MemorySyncShell.fetcher(network, { device: id, host }))
    const shell = network.shell({ device: id, name, platform }, host, vault)
    const service = await SyncService.open(shell, { app: "1.10.0", includeWorlds: true, auto: false, vpn: options.vpn ?? false, timers: fast, pollMs: 1, now: () => time })
    vault.onChange = () => service.vaultChanged()
    opened.push(service)
    return { id, name, host, vault, shell, service }
  }
  return { network, device, clock }
}
type Device = Awaited<ReturnType<ReturnType<typeof world>["device"]>>

/** Pareia digitando o endereço do anfitrião no convidado; os dois conferem o código e confirmam. */
async function pairByAddress(host: Device, guest: Device, typed: string) {
  await host.service.openPairing()
  await guest.service.pairAddress(typed)
  const a = host.service.status().pairing, b = guest.service.status().pairing
  if (a?.stage !== "comparing" || b?.stage !== "comparing") throw new Error(`não chegou ao código: ${JSON.stringify([a, b])}`)
  expect(a.code).toBe(b.code)
  await host.service.answerPairing(true)
  await guest.service.answerPairing(true)
  expect(guest.service.status().pairing?.stage).toBe("paired")
  await host.service.closePairing()
  await guest.service.closePairing()
}

const peerOf = (device: Device, id: DeviceId) => device.service.status().peers.find(peer => peer.device === id)

describe("faixas aceitas (U130)", () => {
  it("a VPN pessoal do Tailscale, nos dois IPs, só vale com a opção ligada; ZeroTier e WireGuard são rede local", () => {
    const vpn = { vpn: true }, off = { vpn: false }
    // Tailscale: 100.64.0.0/10 e fd7a:115c:a1e0::/48.
    expect(["100.64.0.1", "100.101.102.103", "100.127.255.254", "fd7a:115c:a1e0::1", "fd7a:115c:a1e0:ab12:4843:cd96:6258:b240"].map(addressKind)).toEqual(["vpn", "vpn", "vpn", "vpn", "vpn"])
    expect(["100.101.102.103", "fd7a:115c:a1e0::1"].map(host => [hostAllowed(host, vpn), hostAllowed(host, off)])).toEqual([[true, false], [true, false]])
    // Fora da faixa: 100.63 e 100.128 são públicos.
    expect(["100.63.255.255", "100.128.0.1"].map(addressKind)).toEqual([null, null])
    // ZeroTier (10.147.17.x, 172.22–172.30, 192.168.191–196, fc/fd do 6PLANE e do RFC 4193) e WireGuard (10/8, fd00::/8).
    expect(["10.147.17.5", "172.24.0.9", "192.168.193.4", "fc9c:6b89:ee00::1", "fd80:56c2:e21c::1", "fd00:10::2", "fd7a:115c:a1e1::1"].map(addressKind)).toEqual(["lan", "lan", "lan", "lan", "lan", "lan", "lan"])
    expect(["192.168.193.4", "fd00:10::2"].map(host => hostAllowed(host, off))).toEqual([true, true])
    // Público nunca, nem com a VPN.
    expect(["8.8.8.8", "2001:db8::1", "200.160.2.3", "169.254.1.1", "fe80::1"].map(host => hostAllowed(host, vpn))).toEqual([false, false, false, false, false])
  })
})

describe("endereço digitado", () => {
  it("lê IP ou nome, com a porta opcional (30210 se faltar)", () => {
    const read = (text: string) => parseTypedAddress(text, 30210)
    expect(read("192.168.0.12")).toEqual({ host: "192.168.0.12", port: 30210, name: false })
    expect(read("  192.168.0.12:30211 ")).toEqual({ host: "192.168.0.12", port: 30211, name: false })
    expect(read("100.101.102.103")).toEqual({ host: "100.101.102.103", port: 30210, name: false })
    expect(read("fd7a:115c:a1e0::5")).toEqual({ host: "fd7a:115c:a1e0::5", port: 30210, name: false })
    expect(read("[FD7A:115C:A1E0::5]:30212")).toEqual({ host: "fd7a:115c:a1e0::5", port: 30212, name: false })
    expect(read("Notebook.local")).toEqual({ host: "notebook.local", port: 30210, name: true })
    expect(read("desktop.tail1234.ts.net.:30211")).toEqual({ host: "desktop.tail1234.ts.net", port: 30211, name: true })
    expect(read("celular")).toEqual({ host: "celular", port: 30210, name: true })
    for (const bad of ["", "192.168.0", "192.168.0.256", "300.1.1.1", "192.168.0.12:0", "192.168.0.12:70000", "192.168.0.12:porta", "https://notebook.local", "note book", "notebook_casa.local", "-notebook", "[notebook]:30210", "[192.168.0.1]:30210", "cão.local", "1.2.3.4.5"]) expect([bad, read(bad)]).toEqual([bad, null])
    expect(isHostName("notebook.local")).toBe(true)
    expect(isHostName("10.0.0")).toBe(false)
  })

  it("fica guardado sempre com a porta e na forma normalizada", () => {
    expect(typedText(parseTypedAddress("Notebook.Local", 30210)!)).toBe("notebook.local:30210")
    expect(typedText(parseTypedAddress("fd00::1", 30210)!)).toBe("[fd00::1]:30210")
    expect(["notebook.local:30210", "192.168.0.12:30210", "[fd00::1]:30210", "100.101.102.103:30210"].map(isStoredTypedAddress)).toEqual([true, true, true, true])
    expect(["notebook.local", "Notebook.local:30210", "8.8.8.8:30210", "192.168.0.12", 42].map(isStoredTypedAddress)).toEqual([false, false, false, false, false])
  })

  it("os digitados ficam à parte, até o limite, e o endereço lembrado não os empurra para fora", () => {
    let device: PairedDevice = { device: DESKTOP, name: "Desktop", platform: "windows", addresses: ["192.168.0.12:30210"], manual: [], pairedAt: 1, lastSync: null }
    for (let n = 1; n <= MAX_MANUAL_ADDRESSES; n++) device = addTypedAddress(device, `10.0.0.${n}:30210`)!
    expect(addTypedAddress(device, "10.0.0.99:30210")).toBeNull()
    expect(addTypedAddress(device, "10.0.0.1:30210")).toBe(device) // repetido: nada muda
    for (let n = 1; n <= 6; n++) device = rememberAddress(device, `192.168.1.${n}:30210`)
    expect(device.addresses).toHaveLength(4)
    expect(device.manual).toEqual(["10.0.0.1:30210", "10.0.0.2:30210", "10.0.0.3:30210", "10.0.0.4:30210"])
    device = removeTypedAddress(device, "10.0.0.2:30210")
    expect(device.manual).toEqual(["10.0.0.1:30210", "10.0.0.3:30210", "10.0.0.4:30210"])
    // Guardar e ler de novo; um digitado estragado sai sozinho, e a lista antiga (sem `manual`) continua valendo.
    const text = serializeDevices([{ ...device, manual: [...device.manual!, "8.8.8.8:30210", "nome sem porta"] }])
    expect(parseDevices(text).get(DESKTOP)?.manual).toEqual(["10.0.0.1:30210", "10.0.0.3:30210", "10.0.0.4:30210"])
    const old = JSON.stringify({ format: 1, devices: [{ device: DESKTOP, name: "Desktop", platform: "windows", addresses: [], pairedAt: 1, lastSync: null }] })
    expect(parseDevices(old).get(DESKTOP)?.manual).toBeUndefined()
  })
})

/** Notebook e desktop pareados pela rede local (o farol) e com a primeira rodada feita. */
async function paired(options: { vpn?: boolean; notebookHost?: string; desktopHost?: string } = {}) {
  const w = world()
  const notebook = await w.device(NOTEBOOK, "Notebook", "linux", options.notebookHost ?? "192.168.0.11", { vpn: options.vpn })
  const desktop = await w.device(DESKTOP, "Desktop", "windows", options.desktopHost ?? "192.168.0.12", { vpn: options.vpn })
  await pairByAddress(desktop, notebook, (options.desktopHost ?? "192.168.0.12"))
  await notebook.service.firstSync(DESKTOP)
  await desktop.service.firstSync(NOTEBOOK)
  return { ...w, notebook, desktop }
}

describe("endereços extras de um par", () => {
  it("acrescenta IP ou nome que vale agora, confere a VPN e recusa endereço público", async () => {
    const { notebook, network } = await paired()
    // O IP digitado no pareamento ficou como digitado; sai para a lista começar vazia.
    expect(peerOf(notebook, DESKTOP)?.manual).toEqual(["192.168.0.12:30210"])
    await notebook.service.removeAddress(DESKTOP, "192.168.0.12:30210")
    expect(await notebook.service.addAddress(DESKTOP, "10.147.17.12")).toBe("10.147.17.12:30210")
    expect(peerOf(notebook, DESKTOP)?.manual).toEqual(["10.147.17.12:30210"])
    expect(notebook.shell.stored("device", "aparelhos")).toContain("10.147.17.12:30210")
    await expect(notebook.service.addAddress(DESKTOP, "100.101.102.103")).rejects.toThrow("Ligue “Aceitar a VPN pessoal”")
    notebook.service.setOptions({ vpn: true })
    expect(await notebook.service.addAddress(DESKTOP, "100.101.102.103:30211")).toBe("100.101.102.103:30211")
    await expect(notebook.service.addAddress(DESKTOP, "8.8.8.8")).rejects.toThrow("não é da rede local nem da VPN pessoal")
    await expect(notebook.service.addAddress(DESKTOP, "notebook do joão")).rejects.toThrow("Digite o IP ou o nome")
    // Nome: vale se aponta para a rede local ou a VPN; nome de fora ou que não existe, não.
    network.setName("desktop.local", ["192.168.0.12"])
    network.setName("site.exemplo", ["203.0.113.7"])
    expect(await notebook.service.addAddress(DESKTOP, "Desktop.local")).toBe("desktop.local:30210")
    await expect(notebook.service.addAddress(DESKTOP, "site.exemplo")).rejects.toThrow("aponta para 203.0.113.7, fora da rede local")
    await expect(notebook.service.addAddress(DESKTOP, "sumiu.local")).rejects.toThrow("Não achei “sumiu.local”")
    expect(await notebook.service.addAddress(DESKTOP, "192.168.50.1")).toBe("192.168.50.1:30210")
    await expect(notebook.service.addAddress(DESKTOP, "192.168.50.2")).rejects.toThrow(`até ${MAX_MANUAL_ADDRESSES} endereços`)
    await notebook.service.removeAddress(DESKTOP, "10.147.17.12:30210")
    expect(peerOf(notebook, DESKTOP)?.manual).toEqual(["100.101.102.103:30211", "desktop.local:30210", "192.168.50.1:30210"])
  })

  it("pela VPN, sem farol: a rodada tenta o nome digitado quando o lembrado não responde, e o IP dele fica lembrado", async () => {
    const { notebook, desktop, network } = await paired({ vpn: true })
    desktop.vault.write("Notas/Nova.md", "pelo nome")
    // O desktop saiu de casa e só é alcançado pela VPN, que não leva o farol: o endereço lembrado não responde mais.
    await desktop.service.close()
    const shell = network.shell({ device: DESKTOP, name: "Desktop", platform: "windows" }, "100.101.102.103", desktop.vault)
    for (const [scope, name] of [["device", "aparelhos"], ["vault", "pasta"], ["vault", "indice"]] as const) await shell.saveState(scope, name, desktop.shell.stored(scope, name)!)
    opened.push(await SyncService.open(shell, { app: "1.10.0", includeWorlds: true, auto: false, vpn: true, timers: fast }))
    await notebook.service.syncNow({ manual: true })
    expect(peerOf(notebook, DESKTOP)?.error).toMatch(/não respondeu/)
    network.setName("desktop.tail1234.ts.net", ["100.101.102.103"])
    await notebook.service.addAddress(DESKTOP, "desktop.tail1234.ts.net")
    await notebook.service.syncNow()
    expect(peerOf(notebook, DESKTOP)?.error).toBeNull()
    expect(notebook.vault.text("Notas/Nova.md")).toBe("pelo nome")
    // O IP que respondeu vai para a frente dos lembrados; o nome continua na lista dos digitados.
    expect(peerOf(notebook, DESKTOP)).toMatchObject({ addresses: ["100.101.102.103:30210", "192.168.0.12:30210"], manual: ["192.168.0.12:30210", "desktop.tail1234.ts.net:30210"] })
    // Com a opção da VPN desligada, o nome que aponta para ela não é tentado.
    notebook.service.setOptions({ vpn: false })
    await notebook.service.syncNow({ manual: true })
    expect(peerOf(notebook, DESKTOP)?.error).toMatch(/não foi achado|não respondeu/)
  })
})

describe("“Testar conexão”", () => {
  it("conectou: o certificado é o do par e o cofre é o mesmo (um nome diz o IP usado)", async () => {
    const { notebook, network } = await paired()
    expect(await notebook.service.testConnection(DESKTOP, "192.168.0.12:30210")).toEqual({ address: "192.168.0.12:30210", ok: true, problem: null, message: "Conectou com Desktop: o certificado confere e o cofre é o mesmo." })
    network.setName("desktop.local", ["fe80::12", "192.168.0.12"])
    expect(await notebook.service.testConnection(DESKTOP, "desktop.local:30210")).toMatchObject({ ok: true, via: "192.168.0.12:30210" })
  })

  it("recusou: o aparelho está lá, mas nada escuta na porta", async () => {
    const { notebook } = await paired()
    const test = await notebook.service.testConnection(DESKTOP, "192.168.0.12:30299")
    expect(test).toMatchObject({ ok: false, problem: "refused" })
    expect(test.message).toBe("192.168.0.12:30299 recusou a conexão: nada escuta nessa porta. Confira se Desktop está com o Runas-Codex aberto e se a porta é a que ele mostra.")
  })

  it("não respondeu: um firewall descarta a conexão (ou o aparelho está desligado)", async () => {
    const { notebook, network } = await paired()
    network.setFirewall("192.168.0.12", true)
    const test = await notebook.service.testConnection(DESKTOP, "192.168.0.12:30210")
    expect(test).toMatchObject({ ok: false, problem: "timeout" })
    expect(test.message).toBe("192.168.0.12:30210 não respondeu. Pode ser um firewall bloqueando a porta 30210 em Desktop ou na rede, ou o aparelho desligado.")
    expect((await notebook.service.testConnection(DESKTOP, "192.168.0.250:30210")).problem).toBe("timeout")
  })

  it("o certificado não é o do par: outro aparelho responde nesse endereço", async () => {
    const { notebook, device } = await paired()
    await (await device(PHONE, "Celular", "android", "192.168.0.40")).service.openPairing() // o celular escuta em .40
    const test = await notebook.service.testConnection(DESKTOP, "192.168.0.40:30210")
    expect(test).toMatchObject({ ok: false, problem: "certificate" })
    expect(test.message).toMatch(/^Quem respondeu em 192\.168\.0\.40:30210 não é Desktop: o certificado é de outro aparelho/)
    expect(await notebook.service.testConnection(DESKTOP, "192.168.0.11:30210")).toMatchObject({ ok: false, problem: "self" })
  })

  it("o par não reconhece este aparelho (ele esqueceu este)", async () => {
    const { notebook, desktop } = await paired()
    await desktop.service.forget(NOTEBOOK)
    await desktop.service.openPairing() // escutando, mas sem o notebook na lista
    expect(await notebook.service.testConnection(DESKTOP, "192.168.0.12:30210")).toMatchObject({ ok: false, problem: "not-paired", message: "Desktop não reconhece este aparelho. Pareie de novo." })
  })

  it("outro cofre aberto do outro lado", async () => {
    const { notebook, desktop, network, clock } = await paired()
    await desktop.service.close()
    const other = new MemorySyncVault(DESKTOP, clock, MemorySyncShell.fetcher(network, { device: DESKTOP, host: "192.168.0.12" }))
    const shell = network.shell({ device: DESKTOP, name: "Desktop", platform: "windows" }, "192.168.0.12", other)
    await shell.saveState("device", "aparelhos", desktop.shell.stored("device", "aparelhos")!)
    opened.push(await SyncService.open(shell, { app: "1.10.0", includeWorlds: true, auto: false, vpn: false, timers: fast }))
    expect(await notebook.service.testConnection(DESKTOP, "192.168.0.12:30210")).toMatchObject({ ok: false, problem: "folder", message: "Desktop está com outro cofre aberto. Abra lá o cofre que vocês sincronizam." })
  })

  it("versão do protocolo diferente: diz qual dos dois atualizar", async () => {
    const { notebook, network, clock } = await paired()
    // O desktop atualizado, num endereço digitado: responde ao `hello` com o protocolo seguinte.
    const newer = network.shell({ device: DESKTOP, name: "Desktop", platform: "windows" }, "192.168.0.13", new MemorySyncVault(DESKTOP, clock, async () => new Uint8Array()))
    await newer.listen(async () => ({ status: 200, body: { device: DESKTOP, name: "Desktop", platform: "windows", protocol: SYNC_PROTOCOL + 1, app: "1.11.0", port: 30210, folder: notebook.service.status().folder, index: "outro" } }))
    expect(await notebook.service.testConnection(DESKTOP, "192.168.0.13:30210")).toMatchObject({ ok: false, problem: "protocol", message: "Desktop tem uma versão mais nova do Runas-Codex. Atualize este aparelho para sincronizar." })
  })

  it("pela VPN: com a opção desligada aqui não tenta; desligada lá, o par diz para ligar", async () => {
    const { notebook, desktop } = await paired({ vpn: true, notebookHost: "100.70.1.11", desktopHost: "100.101.102.103" })
    expect(await notebook.service.testConnection(DESKTOP, "100.101.102.103:30210")).toMatchObject({ ok: true })
    desktop.service.setOptions({ vpn: false })
    expect(await notebook.service.testConnection(DESKTOP, "100.101.102.103:30210")).toMatchObject({ ok: false, problem: "their-address", message: "Desktop não aceita o endereço deste aparelho. Se for pela VPN pessoal, ligue “Aceitar a VPN pessoal” em Desktop." })
    notebook.service.setOptions({ vpn: false })
    expect(await notebook.service.testConnection(DESKTOP, "100.101.102.103:30210")).toMatchObject({ ok: false, problem: "vpn" })
    expect(await notebook.service.testConnection(DESKTOP, "8.8.8.8:30210")).toMatchObject({ ok: false, problem: "public" })
  })
})

describe("parear digitando o endereço", () => {
  it("pela VPN, sem farol: lê o certificado de quem está no endereço e segue com o código de 6 dígitos", async () => {
    const { device, network } = world()
    const desktop = await device(DESKTOP, "Desktop", "windows", "100.101.102.103", { vpn: true })
    const phone = await device(PHONE, "Celular", "android", "100.70.1.40", { vpn: true })
    await desktop.service.openPairing()
    expect(desktop.service.status().pairing).toMatchObject({ stage: "open", addresses: ["100.101.102.103:30210"] })
    const before = network.log.length
    await phone.service.pairAddress("100.101.102.103")
    // A sonda não manda nenhum pedido: o primeiro que passa pela rede já é o do pareamento, fixado no certificado lido.
    expect(network.log.slice(before).map(item => item.path)).toEqual(["/sync/v1/pair/start", "/sync/v1/pair/reveal"])
    expect(phone.service.status().pairing).toMatchObject({ role: "guest", stage: "comparing", other: { device: DESKTOP, name: "Desktop" } })
    // Nada guardado antes de os dois confirmarem: o celular confirma e espera o desktop.
    const waiting = phone.service.answerPairing(true)
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(phone.service.status().pairing).toMatchObject({ stage: "comparing", mine: true })
    expect(desktop.shell.stored("device", "aparelhos")).toBeNull()
    expect(phone.shell.stored("device", "aparelhos")).toBeNull()
    await desktop.service.answerPairing(true)
    await waiting
    // O digitado fica no par como digitado (a pessoa vê e pode remover); o anfitrião só lembra de onde veio o pedido.
    expect(peerOf(phone, DESKTOP)).toMatchObject({ addresses: ["100.101.102.103:30210"], manual: ["100.101.102.103:30210"], lastSync: null })
    expect(peerOf(desktop, PHONE)).toMatchObject({ addresses: ["100.70.1.40:30210"] })
    expect(peerOf(desktop, PHONE)?.manual).toBeUndefined()
  })

  it("pelo nome: o nome digitado fica no par, para a rodada procurá-lo de novo se o IP mudar", async () => {
    const { device, network } = world()
    const desktop = await device(DESKTOP, "Desktop", "windows", "192.168.0.12")
    const phone = await device(PHONE, "Celular", "android", "192.168.0.40")
    network.setName("desktop.local", ["192.168.0.12"])
    await pairByAddress(desktop, phone, "Desktop.local.")
    expect(peerOf(phone, DESKTOP)).toMatchObject({ addresses: ["192.168.0.12:30210"], manual: ["desktop.local:30210"] })
  })

  it("recusa o que não dá para tentar antes de abrir o pareamento; quem não responde vira o motivo na tela", async () => {
    const { device, network } = world()
    const phone = await device(PHONE, "Celular", "android", "192.168.0.40")
    await expect(phone.service.pairAddress("100.101.102.103")).rejects.toThrow("Ligue “Aceitar a VPN pessoal”")
    await expect(phone.service.pairAddress("8.8.8.8")).rejects.toThrow("não é da rede local")
    await expect(phone.service.pairAddress("não é endereço")).rejects.toThrow("Digite o IP ou o nome")
    expect(phone.service.status().pairing).toBeNull()
    await phone.service.pairAddress("192.168.0.99")
    expect(phone.service.status().pairing).toMatchObject({ stage: "failed", error: "192.168.0.99:30210 não respondeu. Pode ser um firewall bloqueando a porta 30210 no outro aparelho ou na rede, ou o aparelho desligado." })
    // O aparelho está lá, sem “Adicionar aparelho” aberto.
    const desktop = await device(DESKTOP, "Desktop", "windows", "192.168.0.12")
    await desktop.service.openPairing()
    await desktop.service.closePairing()
    await phone.service.pairAddress("192.168.0.12")
    expect(phone.service.status().pairing).toMatchObject({ stage: "failed", error: expect.stringMatching(/recusou a conexão/) })
    // Pelo nome, com “Adicionar aparelho” aberto lá.
    network.setName("desktop.local", ["192.168.0.12"])
    await desktop.service.openPairing()
    await phone.service.pairAddress("desktop.local")
    expect(phone.service.status().pairing).toMatchObject({ stage: "comparing", other: { device: DESKTOP } })
  })

  it("com alguém no meio, as duas telas mostram códigos diferentes e nada é guardado", async () => {
    const { device, network, clock } = world()
    const desktop = await device(DESKTOP, "Desktop", "windows", "192.168.0.12")
    const phone = await device(PHONE, "Celular", "android", "192.168.0.40")
    // O intermediário responde no endereço que a pessoa digitou (192.168.0.66) e repassa ao desktop. Ele não tem a chave
    // do desktop: só pode mostrar o próprio certificado ao celular, e o próprio ao desktop.
    const mitm = network.shell({ device: STRANGER, name: "Desktop", platform: "windows" }, "192.168.0.66", new MemorySyncVault(STRANGER, clock, async () => new Uint8Array()))
    const mine = newNonce()
    const forward = (request: Parameters<typeof mitm.request>[1]) => mitm.request({ device: DESKTOP, address: "192.168.0.12:30210" }, request)
    await mitm.listen(async (request): Promise<SyncReply> => {
      const route = routeOf(request)
      if (route?.kind === "pair-start") {
        const start = parsePairStart(request.body)!
        // Para o desktop, ele é o convidado e se compromete com o próprio número; para o celular, finge ser o desktop.
        const reply = await forward(syncRequests.pairStart({ ...start, device: STRANGER, commitment: commitmentOf(mine) }))
        return { status: reply.status, body: { ...(reply.body as object), device: STRANGER } }
      }
      if (route?.kind === "pair-reveal") return forward(syncRequests.pairReveal(mine))
      if (route?.kind === "pair-confirm" || route?.kind === "pair-status") return forward(request)
      return { status: 404, body: {} }
    })
    await desktop.service.openPairing()
    await phone.service.pairAddress("192.168.0.66")
    const there = desktop.service.status().pairing, here = phone.service.status().pairing
    if (there?.stage !== "comparing" || here?.stage !== "comparing") throw new Error(`não chegou ao código: ${JSON.stringify([there, here])}`)
    expect(here.code).not.toBe(there.code)
    // As pessoas veem números diferentes e recusam: ninguém guarda ninguém.
    await phone.service.answerPairing(false)
    await desktop.service.answerPairing(false)
    expect(phone.service.status().pairing?.stage).toBe("failed")
    expect(desktop.service.status().pairing?.stage).toBe("failed")
    expect(phone.shell.stored("device", "aparelhos")).toBeNull()
    expect(desktop.shell.stored("device", "aparelhos")).toBeNull()
    expect(phone.service.status().peers).toEqual([])
    expect(desktop.service.status().peers).toEqual([])
  })
})
