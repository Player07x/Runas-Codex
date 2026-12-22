import { afterEach, describe, expect, it } from "vitest"
import { MemorySyncNetwork, MemorySyncShell, MemorySyncVault } from "./memory"
import { commitmentOf, newNonce, parsePairingLink } from "./pairing"
import { errorCode, syncRequests, SYNC_PROTOCOL, type IncomingRequest, type SyncPlatformKind, type SyncReply, type SyncRequest } from "./protocol"
import { SyncService, type Timers } from "./service"
import type { DeviceId } from "./types"

const NOTEBOOK = "1".repeat(64), DESKTOP = "2".repeat(64), PHONE = "3".repeat(64), STRANGER = "9".repeat(64)

/** Esperas curtas (juntar avisos) viram imediatas; as longas (10 min) ficam como são e o `close` as cancela. */
const fast: Timers = { set: (callback, ms) => setTimeout(callback, ms >= 60_000 ? ms : 0), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }

const opened: SyncService[] = []
afterEach(async () => { await Promise.all(opened.splice(0).map(service => service.close())) })

function world() {
  const network = new MemorySyncNetwork()
  let time = Date.UTC(2026, 11, 3, 12)
  const clock = () => (time += 1000)
  const advance = (ms: number) => { time += ms }
  async function device(id: DeviceId, name: string, platform: SyncPlatformKind, host: string, options: { auto?: boolean; includeWorlds?: boolean } = {}) {
    const vault = new MemorySyncVault(id, clock, MemorySyncShell.fetcher(network, { device: id, host }))
    const shell = network.shell({ device: id, name, platform }, host, vault)
    const service = await SyncService.open(shell, { app: "1.10.0", includeWorlds: options.includeWorlds ?? true, auto: options.auto ?? true, vpn: false, timers: fast, pollMs: 1, now: () => time })
    vault.onChange = () => service.vaultChanged()
    opened.push(service)
    return { id, name, host, vault, shell, service }
  }
  return { network, device, advance, clock }
}
type Device = Awaited<ReturnType<ReturnType<typeof world>["device"]>>

async function settle(...devices: Device[]) {
  for (let i = 0; i < 20; i++) {
    await Promise.all(devices.map(device => device.service.idle()))
    await new Promise(resolve => setTimeout(resolve, 2))
  }
}

/** Pareia pelo QR: o convidado lê o link do anfitrião; os dois conferem o código e confirmam. */
async function pair(host: Device, guest: Device, order: "host-first" | "guest-first" = "host-first") {
  await host.service.openPairing()
  const open = host.service.status().pairing
  if (open?.stage !== "open") throw new Error("pareamento não abriu")
  const link = parsePairingLink(open.link, { vpn: false })!
  await guest.service.pair({ device: link.device, address: link.addresses[0]!, token: link.token, name: link.name })
  const a = host.service.status().pairing, b = guest.service.status().pairing
  if (a?.stage !== "comparing" || b?.stage !== "comparing") throw new Error(`não chegou ao código: ${JSON.stringify([a, b])}`)
  expect(a.code).toBe(b.code)
  if (order === "host-first") {
    await host.service.answerPairing(true)
    await guest.service.answerPairing(true)
  } else {
    const waiting = guest.service.answerPairing(true)
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(guest.service.status().pairing).toMatchObject({ stage: "comparing", mine: true })
    await host.service.answerPairing(true)
    await waiting
  }
  expect(host.service.status().pairing?.stage).toBe("paired")
  expect(guest.service.status().pairing?.stage).toBe("paired")
  await host.service.closePairing()
  await guest.service.closePairing()
}

const peerOf = (device: Device, id: DeviceId) => device.service.status().peers.find(peer => peer.device === id)

describe("pareamento entre aparelhos", () => {
  it("pelo QR: as duas telas mostram o mesmo código e cada lado guarda o outro na mesma pasta", async () => {
    const { device } = world()
    const notebook = await device(NOTEBOOK, "Notebook", "linux", "192.168.0.11"), phone = await device(PHONE, "Celular", "android", "192.168.0.40")
    expect(notebook.service.status().listening).toBe(false) // sem pares, nada escuta a rede
    await pair(notebook, phone)
    expect(peerOf(notebook, PHONE)).toMatchObject({ name: "Celular", platform: "android", addresses: ["192.168.0.40:30210"], lastSync: null })
    expect(peerOf(phone, NOTEBOOK)).toMatchObject({ name: "Notebook", platform: "linux", addresses: ["192.168.0.11:30210"], lastSync: null })
    expect(notebook.service.status().folder).toMatch(/^[0-9a-f]{32}$/)
    expect(phone.service.status().folder).toBe(notebook.service.status().folder)
    expect(notebook.shell.stored("device", "aparelhos")).toContain(PHONE)
    expect(notebook.shell.stored("vault", "pasta")).toContain(notebook.service.status().folder!)
  })

  it("o convidado confirma antes: espera o anfitrião e termina quando ele confirma", async () => {
    const { device } = world()
    const desktop = await device(DESKTOP, "Desktop", "windows", "192.168.0.12"), phone = await device(PHONE, "Celular", "android", "192.168.0.40")
    await pair(desktop, phone, "guest-first")
    expect(peerOf(phone, DESKTOP)).toBeDefined()
  })

  it("recusar em qualquer um dos lados não guarda ninguém", async () => {
    const { device } = world()
    const notebook = await device(NOTEBOOK, "Notebook", "linux", "192.168.0.11"), phone = await device(PHONE, "Celular", "android", "192.168.0.40")
    await notebook.service.openPairing()
    await phone.service.pair({ device: NOTEBOOK, address: "192.168.0.11:30210" })
    await phone.service.answerPairing(false)
    expect(phone.service.status().pairing).toMatchObject({ stage: "failed", error: expect.stringMatching(/recusou/) })
    expect(notebook.service.status().pairing).toMatchObject({ stage: "failed", error: expect.stringMatching(/Celular recusou/) })
    // Com o pedido recusado, outro pedido pode começar; desta vez quem recusa é o anfitrião.
    await phone.service.pair({ device: NOTEBOOK, address: "192.168.0.11:30210" })
    await notebook.service.answerPairing(false)
    await phone.service.answerPairing(true)
    expect(phone.service.status().pairing).toMatchObject({ stage: "failed", error: expect.stringMatching(/recusou/) })
    expect(notebook.service.status().peers).toEqual([])
    expect(phone.service.status().peers).toEqual([])
  })

  it("sem “Adicionar aparelho” aberto o pedido é recusado; o QR vale uma vez só", async () => {
    const { device } = world()
    const notebook = await device(NOTEBOOK, "Notebook", "linux", "192.168.0.11"), phone = await device(PHONE, "Celular", "android", "192.168.0.40"), desktop = await device(DESKTOP, "Desktop", "windows", "192.168.0.12")
    await desktop.service.openPairing()
    await notebook.service.openPairing()
    await notebook.service.closePairing()
    await phone.service.pair({ device: NOTEBOOK, address: "192.168.0.11:30210", name: "Notebook" })
    // O notebook fechou e parou de escutar: ninguém responde no endereço.
    expect(phone.service.status().pairing).toMatchObject({ stage: "failed", error: expect.stringMatching(/Ninguém respondeu/) })
    await desktop.service.closePairing()

    await pair(notebook, phone)
    const used = parsePairingLink((await (async () => { await notebook.service.openPairing(); return notebook.service.status().pairing as { link: string } })()).link, { vpn: false })!
    await notebook.service.closePairing()
    await notebook.service.openPairing() // QR novo: o token anterior não vale mais
    await desktop.service.pair({ device: NOTEBOOK, address: used.addresses[0]!, token: used.token, name: "Notebook" })
    expect(desktop.service.status().pairing).toMatchObject({ stage: "failed", error: expect.stringMatching(/QR já foi usado/) })
  })

  it("pela lista da rede: o farol mostra quem está com “Adicionar aparelho” aberto", async () => {
    const { device, network } = world()
    const notebook = await device(NOTEBOOK, "Notebook", "linux", "192.168.0.11"), phone = await device(PHONE, "Celular", "android", "192.168.0.40")
    expect(phone.service.status().discovered).toEqual([])
    await notebook.service.openPairing()
    expect(phone.service.status().discovered).toEqual([{ device: NOTEBOOK, name: "Notebook", platform: "linux", address: "192.168.0.11:30210" }])
    const found = phone.service.status().discovered[0]!
    await phone.service.pair(found)
    await notebook.service.answerPairing(true)
    await phone.service.answerPairing(true)
    expect(peerOf(phone, NOTEBOOK)).toBeDefined()
    // Depois de pareado, o farol do notebook não anuncia mais o nome para a rede.
    await notebook.service.closePairing()
    network.beat()
    const desktop = await device(DESKTOP, "Desktop", "windows", "192.168.0.12")
    await new Promise(resolve => setTimeout(resolve, 1))
    expect(desktop.service.status().discovered).toEqual([])
  })

  it("quem está no meio não consegue escolher o número depois de ver o do anfitrião", async () => {
    const { device } = world()
    const notebook = await device(NOTEBOOK, "Notebook", "linux", "192.168.0.11")
    await notebook.service.openPairing()
    const request = (body: unknown, path: "start" | "reveal"): Promise<SyncReply> => notebook.service.handle({ ...(path === "start" ? syncRequests.pairStart(body) : syncRequests.pairReveal(body as string)), peer: STRANGER, address: "192.168.0.66" } as IncomingRequest)
    const promised = newNonce()
    const started = await request({ device: STRANGER, name: "Intruso", platform: "linux", protocol: SYNC_PROTOCOL, app: "1.10.0", port: 30210, folder: null, commitment: commitmentOf(promised) }, "start")
    expect(started.status).toBe(200)
    const reveal = await request(newNonce(), "reveal") // outro número, escolhido depois
    expect(reveal.status).toBe(403)
    expect(notebook.service.status().pairing).toMatchObject({ stage: "failed", error: expect.stringMatching(/não conferiu/) })
    expect(notebook.service.status().peers).toEqual([])
  })
})

describe("rodadas pela rede", () => {
  async function trio(options: { phoneAuto?: boolean } = {}) {
    const w = world()
    const notebook = await w.device(NOTEBOOK, "Notebook", "linux", "192.168.0.11")
    const desktop = await w.device(DESKTOP, "Desktop", "windows", "192.168.0.12")
    const phone = await w.device(PHONE, "Celular", "android", "192.168.0.40", { auto: options.phoneAuto ?? true })
    return { ...w, notebook, desktop, phone }
  }

  it("a primeira rodada só roda quando a pessoa manda; depois, as mudanças chegam sozinhas", async () => {
    const { notebook, phone } = await trio()
    notebook.vault.write("Notas/Sessão 1.md", "do notebook")
    phone.vault.write("Notas/Ideias.md", "do celular")
    await pair(notebook, phone)
    await settle(notebook, phone)
    expect(phone.vault.text("Notas/Sessão 1.md")).toBeUndefined() // nada entrou sem a prévia
    await phone.service.firstSync(NOTEBOOK)
    await settle(notebook, phone)
    expect(phone.vault.text("Notas/Sessão 1.md")).toBe("do notebook")
    // O celular avisou que mudou, mas o notebook ainda não fez a primeira rodada dele: não puxa sozinho.
    expect(notebook.vault.text("Notas/Ideias.md")).toBeUndefined()
    await notebook.service.firstSync(PHONE)
    await settle(notebook, phone)
    expect(phone.vault.text("Notas/Sessão 1.md")).toBe("do notebook")
    expect(notebook.vault.text("Notas/Ideias.md")).toBe("do celular")

    notebook.vault.write("Notas/Sessão 1.md", "editada no notebook")
    await settle(notebook, phone)
    expect(phone.vault.text("Notas/Sessão 1.md")).toBe("editada no notebook")
    phone.vault.remove("Notas/Ideias.md")
    await settle(notebook, phone)
    expect(notebook.vault.text("Notas/Ideias.md")).toBeUndefined()
    expect(notebook.vault.trashed.map(item => item.path)).toEqual(["Notas/Ideias.md"])
    expect(peerOf(phone, NOTEBOOK)).toMatchObject({ online: true, error: null, syncing: false, lastSync: expect.any(Number) })
  })

  it("três aparelhos pareados em cadeia chegam ao mesmo cofre", async () => {
    const { notebook, desktop, phone, clock } = await trio()
    notebook.vault.write("Notas/Sessão 1.md", "notebook")
    desktop.vault.write("Wikis/Mundo/Aldren.md", "desktop")
    phone.vault.write("Notas/Ideias.md", "celular")
    phone.vault.write(".obsidian/app.json", "{}") // configuração do Obsidian não viaja
    await pair(notebook, desktop)
    await pair(phone, desktop) // o desktop já tem pasta: o celular entra nela
    expect(phone.service.status().folder).toBe(notebook.service.status().folder)
    await pair(notebook, phone)
    for (const [x, y] of [[notebook, desktop], [desktop, notebook], [desktop, phone], [phone, desktop], [notebook, phone], [phone, notebook]] as const) await x.service.firstSync(y.id)
    await settle(notebook, desktop, phone)
    for (let i = 0; i < 30; i++) {
      const target = [notebook, desktop, phone][i % 3]!
      target.vault.write(`Notas/Nota ${i % 7}.md`, `versão ${i} (${clock()})`)
      if (i % 5 === 0) await settle(notebook, desktop, phone)
    }
    await settle(notebook, desktop, phone)
    await Promise.all([notebook, desktop, phone].map(device => device.service.syncNow()))
    await settle(notebook, desktop, phone)
    const strip = (snapshot: Record<string, string>) => Object.fromEntries(Object.entries(snapshot).filter(([path]) => !path.startsWith(".obsidian/")))
    expect(strip(desktop.vault.snapshot())).toEqual(strip(notebook.vault.snapshot()))
    expect(strip(phone.vault.snapshot())).toEqual(strip(notebook.vault.snapshot()))
    expect(notebook.vault.text(".obsidian/app.json")).toBeUndefined()
  })

  it("aparelho não pareado não lê nada; pasta diferente e arquivo que mudou são recusados", async () => {
    const { notebook, phone } = await trio()
    notebook.vault.write("Notas/Sessão 1.md", "conteúdo")
    notebook.vault.write(".obsidian/workspace.json", "{}")
    await pair(notebook, phone)
    const folder = notebook.service.status().folder!
    const ask = (peer: DeviceId, request: SyncRequest, address = "192.168.0.40") => notebook.service.handle({ ...request, peer, address })
    const codeOf = (reply: SyncReply) => ("file" in reply ? null : errorCode(reply))
    const hashOf = (path: string) => notebook.vault.snapshot()[path]!
    expect(codeOf(await ask(STRANGER, syncRequests.records(folder, 0, null)))).toBe("not-paired")
    expect(codeOf(await ask(PHONE, syncRequests.records("f".repeat(32), 0, null)))).toBe("folder")
    // O pareado pede os registros (o notebook varre o cofre) e depois o arquivo.
    const batch = await ask(PHONE, syncRequests.records(folder, 0, null))
    expect(batch).toMatchObject({ status: 200, body: { more: false, records: [expect.objectContaining({ path: "Notas/Sessão 1.md" })] } })
    expect(codeOf(await ask(STRANGER, syncRequests.file(folder, hashOf("Notas/Sessão 1.md"), "Notas/Sessão 1.md")))).toBe("not-paired")
    expect(await ask(PHONE, syncRequests.file(folder, hashOf("Notas/Sessão 1.md"), "Notas/Sessão 1.md"))).toMatchObject({ status: 200, file: { path: "Notas/Sessão 1.md" } })
    expect(codeOf(await ask(PHONE, syncRequests.file(folder, hashOf(".obsidian/workspace.json"), ".obsidian/workspace.json")))).toBe("not-found")
    expect(codeOf(await ask(PHONE, syncRequests.file(folder, "e".repeat(64), "Notas/Sessão 1.md")))).toBe("changed")
    expect(codeOf(await ask(PHONE, { method: "GET", path: "/sync/v1/file/x", query: {} }))).toBe("not-found")
    // De fora da rede local, nem o pareado é atendido.
    expect(codeOf(await ask(PHONE, syncRequests.records(folder, 0, null), "203.0.113.9"))).toBe("not-paired")
  })

  it("com outro cofre aberto do outro lado, a rodada não troca nada e diz por quê", async () => {
    const { notebook, phone, network, clock } = await trio()
    notebook.vault.write("Notas/Sessão 1.md", "cofre da mesa")
    await pair(notebook, phone)
    await phone.service.firstSync(NOTEBOOK)
    // O notebook abre outro cofre: outra pasta (nenhuma), outro índice, mesmo aparelho.
    await notebook.service.close()
    const other = new MemorySyncVault(NOTEBOOK, clock, MemorySyncShell.fetcher(network, { device: NOTEBOOK, host: "192.168.0.11" }))
    other.write("Teste/Rascunho.md", "outro cofre")
    const shell = network.shell({ device: NOTEBOOK, name: "Notebook", platform: "linux" }, "192.168.0.11", other)
    await shell.saveState("device", "aparelhos", notebook.shell.stored("device", "aparelhos")!)
    const reopened = await SyncService.open(shell, { app: "1.10.0", includeWorlds: true, auto: true, vpn: false, timers: fast, now: Date.now })
    opened.push(reopened)
    const before = network.log.length
    await phone.service.syncNow()
    // Para no `hello`: nem pede os registros do outro cofre.
    expect(network.log.slice(before).map(item => item.path)).toEqual(["/sync/v1/hello"])
    expect(peerOf(phone, NOTEBOOK)?.error).toBe("Notebook está com outro cofre aberto.")
    expect(phone.vault.text("Teste/Rascunho.md")).toBeUndefined()
    expect(other.text("Notas/Sessão 1.md")).toBeUndefined()
  })

  it("fora da rede: a rodada avisa e põe em dia sozinha quando o farol volta", async () => {
    const { notebook, phone, network } = await trio()
    await pair(notebook, phone)
    await phone.service.firstSync(NOTEBOOK)
    await notebook.service.firstSync(PHONE)
    network.setOffline("192.168.0.40", true)
    notebook.vault.write("Notas/Sessão 2.md", "escrita com o celular longe")
    await settle(notebook, phone)
    // Rodada automática: o notebook só está longe, sem aviso vermelho (21/12).
    await phone.service.syncNow()
    expect(peerOf(phone, NOTEBOOK)?.error).toBeNull()
    expect(peerOf(phone, NOTEBOOK)?.online).toBe(false)
    // “Sincronizar agora”, pedido pela pessoa: aí o motivo aparece.
    await phone.service.syncNow({ manual: true })
    expect(peerOf(phone, NOTEBOOK)?.error).toMatch(/não respondeu/)
    network.setOffline("192.168.0.40", false) // o celular volta e ouve o farol do notebook
    await settle(notebook, phone)
    expect(phone.vault.text("Notas/Sessão 2.md")).toBe("escrita com o celular longe")
    expect(peerOf(phone, NOTEBOOK)?.error).toBeNull()
  })

  it("“Sincronizar sozinho” desligado: só a pessoa manda a rodada", async () => {
    const { notebook, phone } = await trio({ phoneAuto: false })
    await pair(notebook, phone)
    await phone.service.firstSync(NOTEBOOK)
    await notebook.service.firstSync(PHONE)
    notebook.vault.write("Notas/Sessão 3.md", "nova")
    await settle(notebook, phone)
    expect(phone.vault.text("Notas/Sessão 3.md")).toBeUndefined()
    await phone.service.syncNow()
    expect(phone.vault.text("Notas/Sessão 3.md")).toBe("nova")
  })

  it("exclusão em massa vinda do par para e só segue quando a pessoa permite", async () => {
    const { notebook, phone } = await trio()
    for (let i = 0; i < 60; i++) notebook.vault.write(`Notas/Nota ${i}.md`, `nota ${i}`)
    await pair(notebook, phone)
    await phone.service.firstSync(NOTEBOOK)
    await notebook.service.firstSync(PHONE)
    await settle(notebook, phone)
    for (let i = 0; i < 60; i++) notebook.vault.remove(`Notas/Nota ${i}.md`)
    await settle(notebook, phone)
    expect(peerOf(phone, NOTEBOOK)?.paused).toHaveLength(60)
    expect(phone.vault.files.size).toBe(60)
    await phone.service.allowDeletions(NOTEBOOK)
    expect(phone.vault.files.size).toBe(0)
    expect(peerOf(phone, NOTEBOOK)?.paused).toBeNull()
  })

  it("“Mandar para a lixeira” durante uma rodada automática espera a rodada que leva a permissão (1.11.1)", async () => {
    const { notebook, phone } = await trio()
    for (let i = 0; i < 60; i++) notebook.vault.write(`Notas/Nota ${i}.md`, `nota ${i}`)
    await pair(notebook, phone)
    await phone.service.firstSync(NOTEBOOK)
    await notebook.service.firstSync(PHONE)
    await settle(notebook, phone)
    for (let i = 0; i < 60; i++) notebook.vault.remove(`Notas/Nota ${i}.md`)
    await settle(notebook, phone)
    expect(peerOf(phone, NOTEBOOK)?.paused).toHaveLength(60)
    const automatic = phone.service.syncNow() // uma rodada sem permissão já andando
    expect(peerOf(phone, NOTEBOOK)?.syncing).toBe(true)
    await phone.service.allowDeletions(NOTEBOOK)
    expect(peerOf(phone, NOTEBOOK)?.paused).toBeNull()
    expect(phone.vault.files.size).toBe(0)
    await automatic
  })

  it("se a rodada com a permissão falha, a lista fica e o erro aparece (1.11.1)", async () => {
    const { network, notebook, phone } = await trio()
    for (let i = 0; i < 60; i++) notebook.vault.write(`Notas/Nota ${i}.md`, `nota ${i}`)
    await pair(notebook, phone)
    await phone.service.firstSync(NOTEBOOK)
    await notebook.service.firstSync(PHONE)
    await settle(notebook, phone)
    for (let i = 0; i < 60; i++) notebook.vault.remove(`Notas/Nota ${i}.md`)
    await settle(notebook, phone)
    network.setOffline(notebook.host, true)
    await phone.service.allowDeletions(NOTEBOOK)
    const peer = peerOf(phone, NOTEBOOK)
    expect(peer?.paused).toHaveLength(60)
    expect(peer?.error).toBeTruthy()
    expect(phone.vault.files.size).toBe(60)
    network.setOffline(notebook.host, false)
    await phone.service.allowDeletions(NOTEBOOK)
    expect(peerOf(phone, NOTEBOOK)).toMatchObject({ paused: null, error: null })
    expect(phone.vault.files.size).toBe(0)
  })

  it("o caso do João (1.11.1): pausa com edições dos dois lados; tudo menos as exclusões chega, e no fim os cofres ficam idênticos", async () => {
    const { notebook, phone } = await trio()
    for (let i = 0; i < 77; i++) notebook.vault.write(`Wikis/Cronos/Personagens/P${i}.sync-conflict-20261101-225522-93E6BCF.md`, `cópia ${i}`)
    notebook.vault.write("Agenda/TCC.md", "- [ ] ler artigos")
    notebook.vault.write("Wikis/Cronos/Cronos.md", "# Cronos")
    await pair(notebook, phone)
    await phone.service.firstSync(NOTEBOOK)
    await notebook.service.firstSync(PHONE)
    await settle(notebook, phone)
    expect(phone.vault.snapshot()).toEqual(notebook.vault.snapshot())
    // No notebook: resolve as cópias em lote (77 para a lixeira), marca a tarefa e escreve 40 notas novas.
    for (let i = 0; i < 77; i++) notebook.vault.remove(`Wikis/Cronos/Personagens/P${i}.sync-conflict-20261101-225522-93E6BCF.md`)
    notebook.vault.write("Agenda/TCC.md", "- [x] ler artigos ✅ 2026-11-10")
    for (let i = 0; i < 40; i++) notebook.vault.write(`Wikis/Cronos/Locais/L${i}.md`, `local ${i}`)
    // No celular, ao mesmo tempo: uma nota nova e a mesma nota editada (conflito de verdade).
    phone.vault.write("Notas/ideia no ônibus.md", "do celular")
    phone.vault.write("Wikis/Cronos/Cronos.md", "# Cronos\n\nescrito no celular")
    notebook.vault.write("Wikis/Cronos/Cronos.md", "# Cronos\n\nescrito no notebook")
    await settle(notebook, phone)
    const paused = peerOf(phone, NOTEBOOK)?.paused
    expect(paused).toHaveLength(77)
    // Enquanto a pausa espera, o resto já chegou ao celular e a nota do celular já está no notebook.
    expect(phone.vault.text("Agenda/TCC.md")).toBe("- [x] ler artigos ✅ 2026-11-10")
    expect(phone.vault.text("Wikis/Cronos/Locais/L39.md")).toBe("local 39")
    expect(notebook.vault.text("Notas/ideia no ônibus.md")).toBe("do celular")
    // A pessoa manda para a lixeira; depois de umas voltas, os dois cofres ficam idênticos (o conflito vira uma cópia nos dois).
    await phone.service.allowDeletions(NOTEBOOK)
    await phone.service.syncNow()
    await notebook.service.syncNow()
    await settle(notebook, phone)
    expect(peerOf(phone, NOTEBOOK)?.paused).toBeNull()
    expect(phone.vault.trashed).toHaveLength(77)
    expect(phone.vault.snapshot()).toEqual(notebook.vault.snapshot())
    const cronos = Object.keys(phone.vault.snapshot()).filter(path => path.startsWith("Wikis/Cronos/Cronos"))
    expect(cronos).toHaveLength(2)
    expect(cronos.map(path => phone.vault.text(path)).sort()).toEqual(["# Cronos\n\nescrito no celular", "# Cronos\n\nescrito no notebook"])
  })

  it("“Manter os arquivos”: nada vai para a lixeira aqui e, na rodada seguinte, os arquivos voltam para o par", async () => {
    const { notebook, phone } = await trio()
    for (let i = 0; i < 60; i++) notebook.vault.write(`Wikis/Reinos/Reino ${i}.md`, `reino ${i}`)
    await pair(notebook, phone)
    await phone.service.firstSync(NOTEBOOK)
    await notebook.service.firstSync(PHONE)
    await settle(notebook, phone)
    for (let i = 0; i < 60; i++) notebook.vault.remove(`Wikis/Reinos/Reino ${i}.md`)
    await settle(notebook, phone)
    expect(peerOf(phone, NOTEBOOK)?.paused).toHaveLength(60)
    await phone.service.keepFiles(NOTEBOOK)
    expect(peerOf(phone, NOTEBOOK)?.paused).toBeNull()
    expect(phone.vault.trashed).toHaveLength(0)
    await settle(notebook, phone)
    expect(notebook.vault.text("Wikis/Reinos/Reino 7.md")).toBe("reino 7")
    expect(notebook.vault.snapshot()).toEqual(phone.vault.snapshot())
    expect(peerOf(notebook, PHONE)?.paused).toBeNull()
  })

  it("mesa aberta: o par diz o que ficou para depois, e ao fechar a próxima rodada traz", async () => {
    const { notebook, phone } = await trio()
    let open = true
    phone.service.setOptions({ busy: path => open && path.startsWith(".runas/mesas/ruinas-de-kael-1a2b3c4d/") })
    await pair(notebook, phone)
    await phone.service.firstSync(NOTEBOOK)
    await notebook.service.firstSync(PHONE)
    const cena = ".runas/mesas/ruinas-de-kael-1a2b3c4d/cenas/c1.json"
    notebook.vault.write(cena, "{}")
    notebook.vault.write("Notas/Sessão 4.md", "chega já")
    await settle(notebook, phone)
    expect(phone.vault.text("Notas/Sessão 4.md")).toBe("chega já")
    expect(phone.vault.files.has(cena)).toBe(false)
    expect(peerOf(phone, NOTEBOOK)?.last?.postponed).toEqual([cena])
    open = false
    await phone.service.syncNow()
    expect(phone.vault.text(cena)).toBe("{}")
    expect(peerOf(phone, NOTEBOOK)?.last?.postponed).toEqual([])
  })

  it("esquecer um par: ele deixa de ser atendido e, sem pares, o app para de escutar", async () => {
    const { notebook, phone } = await trio()
    await pair(notebook, phone)
    await phone.service.firstSync(NOTEBOOK)
    await notebook.service.forget(PHONE)
    expect(notebook.service.status()).toMatchObject({ peers: [], listening: false })
    await phone.service.syncNow({ manual: true })
    expect(peerOf(phone, NOTEBOOK)?.error).toMatch(/não respondeu/)
  })
})

describe("prévia da primeira rodada (U128)", () => {
  it("conta pela rede sem baixar nada, avisa do Syncthing, e a primeira rodada faz o que a prévia disse", async () => {
    const w = world()
    const notebook = await w.device(NOTEBOOK, "Notebook", "linux", "192.168.0.11")
    const phone = await w.device(PHONE, "Celular", "android", "192.168.0.40")
    notebook.vault.write("Notas/Sessão 1.md", "do notebook")
    notebook.vault.write("Notas/Igual.md", "mesmo texto")
    notebook.vault.write("Notas/Briga.md", "versão do notebook")
    phone.vault.write("Notas/Ideias.md", "do celular")
    phone.vault.write("Notas/Igual.md", "mesmo texto")
    phone.vault.write("Notas/Briga.md", "versão do celular")
    phone.vault.write(".stfolder/syncthing-folder-1a2b.txt", "")
    await pair(notebook, phone)
    await settle(notebook, phone)
    const before = phone.vault.snapshot()

    const preview = await phone.service.preview(NOTEBOOK)
    expect(preview).toMatchObject({
      receive: { files: 1, bytes: new TextEncoder().encode("do notebook").length },
      send: { files: 1, bytes: new TextEncoder().encode("do celular").length },
      equal: 1,
      conflicts: [{ path: "Notas/Briga.md", newer: "here" }],
      trash: 0,
      otherSync: "Syncthing",
    })
    expect(phone.vault.snapshot()).toEqual(before)
    expect(peerOf(phone, NOTEBOOK)?.lastSync).toBeNull()
    await expect(phone.service.preview(STRANGER)).rejects.toThrow(/não está pareado/)

    await phone.service.firstSync(NOTEBOOK)
    await settle(notebook, phone)
    expect(phone.vault.text("Notas/Sessão 1.md")).toBe("do notebook")
    expect(phone.vault.text("Notas/Briga.md")).toBe("versão do celular")
    expect(Object.keys(phone.vault.snapshot()).filter(path => path.includes(".sync-conflict-"))).toHaveLength(1)
  })
})

describe("sincronização mais leve (1.11, D2)", () => {
  it("digitar numa nota só varre a nota: nenhuma lista do cofre inteiro, e o outro recebe o texto", async () => {
    const { device } = world()
    const notebook = await device(NOTEBOOK, "Notebook", "linux", "192.168.0.11"), phone = await device(PHONE, "Celular", "android", "192.168.0.40")
    for (let i = 0; i < 30; i++) notebook.vault.write(`Notas/Nota ${i}.md`, `nota ${i}`)
    await pair(notebook, phone)
    await phone.service.firstSync(NOTEBOOK)
    await notebook.service.firstSync(PHONE)
    await settle(notebook, phone)
    // A partir daqui o app diz o que gravou (o VaultProvider), como no aparelho de verdade.
    notebook.vault.onChange = () => undefined
    phone.vault.onChange = () => undefined
    const lists = { notebook: notebook.vault.listings.full, phone: phone.vault.listings.full }
    for (const text of ["S", "Se", "Ses", "Sessão"]) {
      notebook.vault.write("Notas/Nota 3.md", text)
      notebook.service.vaultChanged(["Notas/Nota 3.md"])
    }
    await settle(notebook, phone)
    expect(phone.vault.text("Notas/Nota 3.md")).toBe("Sessão")
    expect(notebook.vault.listings.full).toBe(lists.notebook)
    expect(phone.vault.listings.full).toBe(lists.phone)
    expect(notebook.service.metrics().pathScans).toBeGreaterThan(0)
  })
})

describe("menos redesenhos (1.11, D3)", () => {
  it("avisa a tela no máximo 4 vezes por segundo: a primeira mudança na hora, as outras juntas", async () => {
    const { device } = world()
    const notebook = await device(NOTEBOOK, "Notebook", "linux", "192.168.0.11")
    let calls = 0
    notebook.service.subscribe(() => { calls++ })
    await new Promise(resolve => setTimeout(resolve, 300))
    calls = 0
    for (let i = 0; i < 20; i++) notebook.service.setOptions({ vpn: i % 2 === 0 })
    expect(calls).toBe(1)
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(calls).toBe(2)
  })

  it("diz quando o estado muda só com o tempo (par fora da rede), e nada quando não há par", async () => {
    const { device } = world()
    const notebook = await device(NOTEBOOK, "Notebook", "linux", "192.168.0.11"), phone = await device(PHONE, "Celular", "android", "192.168.0.40")
    expect(notebook.service.statusChangesIn()).toBeNull()
    await pair(notebook, phone)
    const wait = notebook.service.statusChangesIn()
    expect(wait).toBeGreaterThan(0)
    expect(wait).toBeLessThanOrEqual(3 * 60_000)
  })
})
