import { X509Certificate } from "node:crypto"
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { deviceIdentity, fingerprint, loadOrCreateCredentials } from "../src/main/sync/identity"

let folder: string
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), "runas-sync-id-")) })
afterEach(async () => { await rm(folder, { recursive: true, force: true }) })

describe("identidade do aparelho na sincronização", () => {
  it("cria uma chave EC P-256 e um certificado autoassinado cujo SHA-256 é o id do aparelho", async () => {
    const credentials = await loadOrCreateCredentials(folder)
    const certificate = new X509Certificate(credentials.cert)
    expect(credentials.device).toMatch(/^[0-9a-f]{64}$/)
    expect(fingerprint(certificate.raw)).toBe(credentials.device)
    expect(certificate.publicKey.asymmetricKeyDetails?.namedCurve).toBe("prime256v1")
    expect(certificate.verify(certificate.publicKey)).toBe(true)
    expect(certificate.subject).toBe("CN=Runas-Codex")
    expect(certificate.validToDate.getUTCFullYear()).toBe(9999)
    expect(certificate.ca).toBe(false)
  })

  it("guarda fora do cofre, só para o dono do arquivo, e devolve a mesma identidade depois", async () => {
    const first = await loadOrCreateCredentials(folder)
    const second = await loadOrCreateCredentials(folder)
    expect(second.device).toBe(first.device)
    if (process.platform !== "win32") expect((await stat(join(folder, "aparelho.json"))).mode & 0o777).toBe(0o600)
    expect(JSON.parse(await readFile(join(folder, "aparelho.json"), "utf8")).versao).toBe(1)
  })

  it("põe de lado um arquivo estragado e cria uma identidade nova", async () => {
    await writeFile(join(folder, "aparelho.json"), "{ estragado")
    const fresh = await loadOrCreateCredentials(folder)
    expect(fresh.device).toMatch(/^[0-9a-f]{64}$/)
    expect((await readdir(folder)).some(name => name.startsWith("aparelho.json.invalido-"))).toBe(true)
  })

  it("mostra o nome do computador e o sistema, sem caracteres de controle", () => {
    expect(deviceIdentity("a".repeat(64), "win32", "DESKTOP-JOAO\n")).toEqual({ device: "a".repeat(64), name: "DESKTOP-JOAO", platform: "windows" })
    expect(deviceIdentity("a".repeat(64), "linux", "").name).toBe("Computador")
    expect(deviceIdentity("a".repeat(64), "darwin", "mac").platform).toBe("mac")
  })
})
