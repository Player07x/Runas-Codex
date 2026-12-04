import { describe, expect, it } from "vitest"
import { addressKind, normalizeHost, syncAddress } from "./addresses"
import { parseDevices, parseFolder, rememberAddress, serializeDevices, serializeFolder, type PairedDevice } from "./devices"
import { commitmentOf, formatCode, newNonce, pairedFolder, pairingCode, pairingLink, parsePairingLink, parsePairStart } from "./pairing"
import { beaconMessage, parseBeacon, parseByteRange, parseHello, parseRecordBatch, protocolProblem, routeOf, SYNC_PAGE, syncErrorMessage, syncRequests, type Hello } from "./protocol"

const A = "a".repeat(64), B = "b".repeat(64)
const FOLDER = "0123456789abcdef0123456789abcdef"
const hello: Hello = { device: A, name: "Notebook", platform: "linux", protocol: 1, app: "1.10.0", port: 30210, folder: FOLDER, index: "8f0c2b1e-1111-4222-8333-944455556666" }

describe("endereços da sincronização", () => {
  it("aceita rede local e loopback; a VPN só com a opção; endereço público nunca", () => {
    const kinds = Object.fromEntries(["192.168.0.12", "10.1.2.3", "172.16.0.1", "172.31.255.255", "172.32.0.1", "127.0.0.1", "100.64.0.1", "100.127.255.255", "100.128.0.1", "8.8.8.8", "::1", "fd7a:115c:a1e0::1", "2001:db8::1", "::ffff:192.168.1.5", "[fe80::1%eth0]", "999.1.1.1", "01.2.3.4", "1.2.3"].map(host => [host, addressKind(host)]))
    expect(kinds).toEqual({ "192.168.0.12": "lan", "10.1.2.3": "lan", "172.16.0.1": "lan", "172.31.255.255": "lan", "172.32.0.1": null, "127.0.0.1": "loopback", "100.64.0.1": "vpn", "100.127.255.255": "vpn", "100.128.0.1": null, "8.8.8.8": null, "::1": "loopback", "fd7a:115c:a1e0::1": "vpn", "2001:db8::1": null, "::ffff:192.168.1.5": "lan", "[fe80::1%eth0]": null, "999.1.1.1": null, "01.2.3.4": null, "1.2.3": null })
    expect(syncAddress("100.100.1.2:30210", { vpn: false })).toBeNull()
    expect(syncAddress("100.100.1.2:30210", { vpn: true })).toBe("100.100.1.2:30210")
    expect(syncAddress("[FD00::1]:30210", { vpn: false })).toBe("[fd00::1]:30210")
    expect(syncAddress("192.168.0.1:0", { vpn: false })).toBeNull()
    expect(syncAddress("192.168.0.1:70000", { vpn: false })).toBeNull()
    expect(syncAddress("example.com:30210", { vpn: true })).toBeNull()
    expect(normalizeHost("::FFFF:10.0.0.7")).toBe("10.0.0.7")
  })
})

describe("mensagens do protocolo", () => {
  it("monta e reconhece as rotas, recusando parâmetros fora do formato", () => {
    const records = syncRequests.records(FOLDER, 42, "indice-1", 50_000)
    expect(routeOf(records)).toEqual({ kind: "records", folder: FOLDER, since: 42, index: "indice-1", limit: SYNC_PAGE })
    expect(routeOf(syncRequests.records(FOLDER, 0, null))).toEqual({ kind: "records", folder: FOLDER, since: 0, index: null, limit: SYNC_PAGE })
    const hash = "c".repeat(64)
    expect(routeOf(syncRequests.file(FOLDER, hash, "Notas/Sessão 1.md"))).toEqual({ kind: "file", folder: FOLDER, hash, path: "Notas/Sessão 1.md" })
    expect(routeOf(syncRequests.hello(hello))).toEqual({ kind: "hello" })
    expect(routeOf(syncRequests.pairStatus())).toEqual({ kind: "pair-status" })
    expect(routeOf({ ...records, query: { ...records.query, folder: "../x" } })).toBeNull()
    expect(routeOf({ ...records, query: { ...records.query, since: "-1" } })).toBeNull()
    expect(routeOf({ ...records, query: { ...records.query, index: "a/b" } })).toBeNull()
    expect(routeOf({ method: "GET", path: "/sync/v1/hello" })).toBeNull()
    expect(routeOf({ method: "GET", path: `/sync/v1/file/${hash}/../x`, query: { folder: FOLDER, path: "a.md" } })).toBeNull()
    expect(routeOf({ method: "GET", path: "/outra/coisa" })).toBeNull()
  })

  it("lê o hello e a página de registros só no formato combinado", () => {
    expect(parseHello(JSON.parse(JSON.stringify({ ...hello, extra: 1 })))).toEqual(hello)
    expect(parseHello({ ...hello, name: "  Celular\u0007 do João " })?.name).toBe("Celular do João")
    expect(parseHello({ ...hello, name: "x".repeat(65) })).toBeNull()
    expect(parseHello({ ...hello, device: "A".repeat(64) })).toBeNull()
    expect(parseHello({ ...hello, folder: "curta" })).toBeNull()
    expect(parseHello({ ...hello, platform: "dos" })).toBeNull()
    expect(parseHello({ ...hello, app: "1.10.0; rm -rf" })).toBeNull()
    expect(parseRecordBatch({ index: "i", seq: 3, more: false, records: [] })).toEqual({ index: "i", seq: 3, more: false, records: [] })
    expect(parseRecordBatch({ index: "i", seq: 3, more: false, records: Array(SYNC_PAGE + 1).fill({}) })).toBeNull()
    expect(parseRecordBatch({ index: "i", seq: -1, more: false, records: [] })).toBeNull()
  })

  it("diz quem precisa atualizar quando os protocolos não combinam", () => {
    expect(protocolProblem(1, 1, "Desktop")).toBeNull()
    expect(protocolProblem(1, 2, "Desktop")).toMatch(/Atualize este aparelho/)
    expect(protocolProblem(2, 1, "Desktop")).toMatch(/Atualize Desktop/)
    expect(syncErrorMessage({ status: 426, body: { error: "protocol", protocol: 2 } }, "Desktop").message).toMatch(/Atualize este aparelho/)
    expect(syncErrorMessage({ status: 409, body: { error: "folder" } }, "Celular").message).toBe("Celular está com outro cofre aberto.")
    expect(syncErrorMessage({ status: 500, body: "?" }, "Celular").message).toMatch(/erro \(500\)/)
  })

  it("o farol só leva o nome com “Adicionar aparelho” aberto e só vale da rede local", () => {
    const open = beaconMessage({ device: A, port: 30210, pairing: true, name: "Notebook", platform: "linux" })
    const closed = beaconMessage({ device: A, port: 30210, pairing: false, name: "Notebook", platform: "linux" })
    expect(closed).not.toContain("Notebook")
    expect(parseBeacon(open, "192.168.0.12", { vpn: false })).toEqual({ device: A, port: 30210, pairing: true, name: "Notebook", platform: "linux", address: "192.168.0.12:30210" })
    expect(parseBeacon(closed, "::ffff:192.168.0.12", { vpn: false })).toEqual({ device: A, port: 30210, pairing: false, address: "192.168.0.12:30210" })
    expect(parseBeacon(open, "8.8.8.8", { vpn: true })).toBeNull()
    expect(parseBeacon(open, "100.80.1.2", { vpn: false })).toBeNull()
    expect(parseBeacon(open, "100.80.1.2", { vpn: true })?.address).toBe("100.80.1.2:30210")
    expect(parseBeacon("{não é json", "192.168.0.12", { vpn: false })).toBeNull()
    expect(parseBeacon(JSON.stringify({ runas: "outra", device: A, port: 1, pairing: false, protocol: 1 }), "192.168.0.12", { vpn: false })).toBeNull()
  })

  it("entende o Range para retomar um download", () => {
    expect(parseByteRange(undefined, 100)).toBeNull()
    expect(parseByteRange("bytes=40-", 100)).toEqual({ start: 40, end: 99 })
    expect(parseByteRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 })
    expect(parseByteRange("bytes=90-500", 100)).toEqual({ start: 90, end: 99 })
    expect(parseByteRange("bytes=100-", 100)).toBe("invalid")
    expect(parseByteRange("bytes=5-1", 100)).toBe("invalid")
    expect(parseByteRange("bytes=-5", 100)).toBe("invalid")
    expect(parseByteRange("bytes=0-1,4-5", 100)).toBe("invalid")
  })
})

describe("pareamento", () => {
  it("o código tem 6 dígitos, é o mesmo dos dois lados e muda com qualquer número sorteado", () => {
    const hostNonce = newNonce(), guestNonce = newNonce()
    const code = pairingCode(A, B, hostNonce, guestNonce)
    expect(code).toMatch(/^\d{6}$/)
    expect(pairingCode(A, B, hostNonce, guestNonce)).toBe(code)
    expect(formatCode("012345")).toBe("012 345")
    // Mil sorteios diferentes dão códigos espalhados (nada de um código fixo).
    const codes = new Set(Array.from({ length: 1000 }, () => pairingCode(A, B, hostNonce, newNonce())))
    expect(codes.size).toBeGreaterThan(990)
    expect(commitmentOf(guestNonce)).toMatch(/^[0-9a-f]{64}$/)
    expect(commitmentOf(guestNonce)).not.toBe(commitmentOf(hostNonce))
  })

  it("a pasta é a do anfitrião, senão a do convidado, senão uma nova igual nos dois lados", () => {
    const other = "fedcba9876543210fedcba9876543210"
    expect(pairedFolder(FOLDER, other, "1", "2")).toBe(FOLDER)
    expect(pairedFolder(null, other, "1", "2")).toBe(other)
    const fresh = pairedFolder(null, null, "1", "2")
    expect(fresh).toMatch(/^[0-9a-f]{32}$/)
    expect(pairedFolder(null, null, "1", "2")).toBe(fresh)
    expect(pairedFolder(null, null, "1", "3")).not.toBe(fresh)
  })

  it("o QR `runas://parear` leva aparelho, nome, token e endereços, e recusa o que não é da rede local", () => {
    const token = "0".repeat(31) + "1"
    const link = pairingLink({ device: A, name: "Notebook do João", token, addresses: ["192.168.0.12:30210", "100.90.1.2:30210"] })
    expect(link.startsWith("runas://parear?")).toBe(true)
    expect(parsePairingLink(link, { vpn: false })).toEqual({ device: A, name: "Notebook do João", token, addresses: ["192.168.0.12:30210"] })
    expect(parsePairingLink(link, { vpn: true })?.addresses).toEqual(["192.168.0.12:30210", "100.90.1.2:30210"])
    expect(parsePairingLink(link.replace("runas://", "http://"), { vpn: false })).toBeNull()
    expect(parsePairingLink(link.replace(`t=${token}`, "t=curto"), { vpn: false })).toBeNull()
    expect(parsePairingLink(pairingLink({ device: A, name: "X", token, addresses: ["8.8.8.8:30210"] }), { vpn: true })).toBeNull()
    expect(parsePairStart({ device: B, name: "Celular", platform: "android", protocol: 1, app: "1.10.0", port: 30210, folder: null, commitment: "d".repeat(64), token: "../" })).toBeNull()
  })

  it("guarda os aparelhos pareados e a pasta fora do cofre, descartando o que estiver estragado", () => {
    const device: PairedDevice = { device: B, name: "Celular", platform: "android", addresses: ["192.168.0.40:30210"], pairedAt: 1, lastSync: null }
    const text = serializeDevices([device, { ...device, device: "zz" }])
    expect([...parseDevices(text).values()]).toEqual([device])
    expect(parseDevices("{lixo").size).toBe(0)
    expect(rememberAddress(device, "10.0.0.5:30210").addresses).toEqual(["10.0.0.5:30210", "192.168.0.40:30210"])
    expect(rememberAddress(device, "192.168.0.40:30210")).toBe(device)
    expect(parseFolder(serializeFolder(FOLDER))).toBe(FOLDER)
    expect(parseFolder(JSON.stringify({ format: 1, folder: "../" }))).toBeNull()
  })
})
