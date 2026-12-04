import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, sign, X509Certificate, type KeyObject } from "node:crypto"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { hostname } from "node:os"
import { join } from "node:path"
import { cleanName, type SyncIdentity, type SyncPlatformKind } from "../../../../app/src/core/sync/protocol"
import { replaceFile } from "../replace-file"

/**
 * Identidade deste aparelho na sincronização (U126, ADR 0040): chave EC P-256 e certificado autoassinado, guardados
 * fora do cofre. O id do aparelho é o SHA-256 do certificado (DER); é ele que o par fixa no pareamento. O Node não cria
 * certificados, então o X.509 é montado aqui, em DER, com o mínimo que o TLS 1.3 pede.
 */

export interface DeviceCredentials {
  /** Chave privada PKCS#8 em PEM (para o `tls`). */
  key: string
  /** Certificado em PEM (para o `tls`). */
  cert: string
  device: string
}

/** O id do aparelho de um certificado: SHA-256 do DER, em hexadecimal minúsculo. */
export const fingerprint = (der: Uint8Array): string => createHash("sha256").update(der).digest("hex")

// ── DER (só o que o certificado usa) ───────────────────────────────────────────────────────────────────────────────

function length(size: number): Buffer {
  if (size < 0x80) return Buffer.from([size])
  const bytes: number[] = []
  for (let rest = size; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest & 0xff)
  return Buffer.from([0x80 | bytes.length, ...bytes])
}

const tlv = (tag: number, ...content: Buffer[]): Buffer => {
  const body = Buffer.concat(content)
  return Buffer.concat([Buffer.from([tag]), length(body.length), body])
}
const sequence = (...content: Buffer[]) => tlv(0x30, ...content)
const set = (...content: Buffer[]) => tlv(0x31, ...content)

function oid(dotted: string): Buffer {
  const [first = 0, second = 0, ...rest] = dotted.split(".").map(Number)
  const bytes = [first * 40 + second]
  for (const part of rest) {
    const encoded: number[] = []
    let value = part
    do { encoded.unshift(value & 0x7f); value = Math.floor(value / 128) } while (value > 0)
    for (let i = 0; i < encoded.length - 1; i++) encoded[i]! |= 0x80
    bytes.push(...encoded)
  }
  return tlv(0x06, Buffer.from(bytes))
}

/** INTEGER positivo a partir dos bytes (sem zeros à esquerda; um zero na frente se o primeiro bit estiver ligado). */
function integer(bytes: Buffer): Buffer {
  let value = bytes
  while (value.length > 1 && value[0] === 0 && !(value[1]! & 0x80)) value = value.subarray(1)
  if (value[0]! & 0x80) value = Buffer.concat([Buffer.from([0]), value])
  return tlv(0x02, value)
}

/** UTCTime até 2049 e GeneralizedTime depois (RFC 5280, 4.1.2.5). */
function time(date: Date): Buffer {
  const two = (value: number) => String(value).padStart(2, "0")
  const year = date.getUTCFullYear()
  const rest = `${two(date.getUTCMonth() + 1)}${two(date.getUTCDate())}${two(date.getUTCHours())}${two(date.getUTCMinutes())}${two(date.getUTCSeconds())}Z`
  return year >= 1950 && year < 2050 ? tlv(0x17, Buffer.from(`${two(year % 100)}${rest}`, "ascii")) : tlv(0x18, Buffer.from(`${year}${rest}`, "ascii"))
}

const ECDSA_SHA256 = "1.2.840.10045.4.3.2"
const COMMON_NAME = "2.5.4.3"

/**
 * Certificado X.509 v3 autoassinado, sem extensões. O nome é fixo (“Runas-Codex”): o nome do aparelho não vai no
 * certificado, que qualquer um na rede vê ao conectar. Validade até 9999-12-31 (“sem fim”, RFC 5280): o par confere a
 * impressão digital, não as datas.
 */
export function selfSignedCertificate(privateKey: KeyObject, publicKey: KeyObject, now = new Date()): Buffer {
  const algorithm = sequence(oid(ECDSA_SHA256))
  const name = sequence(set(sequence(oid(COMMON_NAME), tlv(0x0c, Buffer.from("Runas-Codex", "utf8")))))
  const serial = randomBytes(16)
  serial[0] = (serial[0]! & 0x7f) | 0x01
  const validity = sequence(time(new Date(now.getTime() - 24 * 60 * 60 * 1000)), time(new Date(Date.UTC(9999, 11, 31, 23, 59, 59))))
  const spki = publicKey.export({ type: "spki", format: "der" })
  const tbs = sequence(tlv(0xa0, integer(Buffer.from([2]))), integer(serial), algorithm, name, validity, name, spki)
  const signature = sign("sha256", tbs, { key: privateKey, dsaEncoding: "der" })
  return sequence(tbs, algorithm, tlv(0x03, Buffer.from([0]), signature))
}

// ── Guardar e ler ──────────────────────────────────────────────────────────────────────────────────────────────────

const FILE = "aparelho.json"

function create(): { key: string; der: Buffer } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  return { key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), der: selfSignedCertificate(privateKey, publicKey) }
}

function credentials(key: string, der: Buffer): DeviceCredentials {
  const certificate = new X509Certificate(der)
  if (!certificate.checkPrivateKey(createPrivateKey(key))) throw new Error("A chave não é a do certificado.")
  return { key, cert: certificate.toString(), device: fingerprint(der) }
}

/**
 * A identidade guardada em `folder` (fora do cofre); na primeira vez, cria. Um arquivo estragado fica de lado
 * (`aparelho.json.invalido-<data>`) e o aparelho ganha uma identidade nova: os pares pedem para parear de novo.
 */
export async function loadOrCreateCredentials(folder: string): Promise<DeviceCredentials> {
  const file = join(folder, FILE)
  let text: string | null = null
  try { text = await readFile(file, "utf8") } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  if (text !== null) {
    try {
      const saved = JSON.parse(text) as { versao?: unknown; chave?: unknown; certificado?: unknown }
      if (saved.versao === 1 && typeof saved.chave === "string" && typeof saved.certificado === "string") return credentials(saved.chave, Buffer.from(saved.certificado, "base64"))
    } catch { /* estragado: fica de lado logo abaixo */ }
    await rename(file, `${file}.invalido-${Date.now()}`)
  }
  const fresh = create()
  await mkdir(folder, { recursive: true })
  const temp = join(folder, `.${FILE}.${randomBytes(4).toString("hex")}.tmp`)
  try {
    await writeFile(temp, JSON.stringify({ versao: 1, chave: fresh.key, certificado: fresh.der.toString("base64") }) + "\n", { mode: 0o600 })
    await replaceFile(temp, file)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
  return credentials(fresh.key, fresh.der)
}

/** Como este aparelho aparece para os outros: o nome do computador e o sistema. */
export function deviceIdentity(device: string, platform: NodeJS.Platform = process.platform, name = hostname()): SyncIdentity {
  const kind: SyncPlatformKind = platform === "win32" ? "windows" : platform === "darwin" ? "mac" : "linux"
  return { device, name: cleanName(name) ?? "Computador", platform: kind }
}
