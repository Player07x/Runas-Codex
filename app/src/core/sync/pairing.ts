import { Sha256 } from "../transfer/sha256"
import { syncAddress, type AddressOptions } from "./addresses"
import { cleanName, isFolder, isHex64, parseIdentity, type SyncIdentity } from "./protocol"
import { isDeviceId } from "./sync-index"
import type { DeviceId } from "./types"

/**
 * Pareamento (U125, ADR 0040). Quem abre “Adicionar aparelho” é o anfitrião; quem pede para entrar é o convidado (pelo
 * QR ou pela lista da rede). Os dois mostram o mesmo código de 6 dígitos e a pessoa confere nas duas telas.
 *
 * O código sai das duas impressões digitais e de dois números sorteados, um de cada lado. O convidado se compromete
 * com o dele (manda só o SHA-256) antes de ver o do anfitrião e só depois o revela: assim, quem estiver no meio da
 * conexão não consegue escolher números que façam os dois códigos baterem (a chance fica em 1 em 1 milhão por
 * tentativa, e cada tentativa aparece na tela).
 */

/** Por quanto tempo “Adicionar aparelho” fica aberto. */
export const PAIRING_TTL = 10 * 60_000
const LABEL = "runas-codex/pareamento/1"

export type RandomBytes = (length: number) => Uint8Array
export const systemRandom: RandomBytes = length => crypto.getRandomValues(new Uint8Array(length))

const hex = (bytes: Uint8Array) => [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("")
const sha256Text = (text: string) => new Sha256().update(new TextEncoder().encode(text)).hex()

/** Número sorteado de cada lado (256 bits). */
export const newNonce = (random: RandomBytes = systemRandom): string => hex(random(32))
/** Token de uso único do QR (128 bits). */
export const newToken = (random: RandomBytes = systemRandom): string => hex(random(16))

export const commitmentOf = (nonce: string): string => sha256Text(`${LABEL}/compromisso\n${nonce}`)

/** O código de 6 dígitos que as duas telas mostram. */
export function pairingCode(host: DeviceId, guest: DeviceId, hostNonce: string, guestNonce: string): string {
  const digest = sha256Text(`${LABEL}/codigo\n${host}\n${guest}\n${hostNonce}\n${guestNonce}`)
  return String(parseInt(digest.slice(0, 8), 16) % 1_000_000).padStart(6, "0")
}

/** `123456` → `123 456`, mais fácil de conferir. */
export const formatCode = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`

/**
 * A pasta que os dois passam a sincronizar. Fica a do anfitrião; se ele ainda não tem, a do convidado; se nenhum tem,
 * uma nova tirada dos dois números sorteados (os dois lados chegam ao mesmo id sem mandar mais nada).
 */
export function pairedFolder(hostFolder: string | null, guestFolder: string | null, hostNonce: string, guestNonce: string): string {
  return hostFolder ?? guestFolder ?? sha256Text(`${LABEL}/pasta\n${hostNonce}\n${guestNonce}`).slice(0, 32)
}

/** O que o QR leva: quem é o anfitrião, como achá-lo e o token. */
export interface PairingLink { device: DeviceId; name: string; token: string; addresses: string[] }

/**
 * `runas://parear?…`: o mesmo esquema que o app já registra para abrir notas (`deep-link.ts`), lido pela câmera do
 * sistema.
 */
export function pairingLink(link: PairingLink): string {
  const query = new URLSearchParams({ d: link.device, n: link.name, t: link.token, a: link.addresses.join(",") })
  return `runas://parear?${query.toString()}`
}

export function parsePairingLink(url: string, options: AddressOptions): PairingLink | null {
  let parsed: URL
  try { parsed = new URL(url) } catch { return null }
  if (parsed.protocol !== "runas:" || (parsed.host || parsed.pathname.replace(/^\/+|\/+$/g, "")) !== "parear") return null
  const device = parsed.searchParams.get("d"), token = parsed.searchParams.get("t"), name = cleanName(parsed.searchParams.get("n"))
  const addresses = (parsed.searchParams.get("a") ?? "").split(",").slice(0, 8).map(item => syncAddress(item, options)).filter((item): item is string => item !== null)
  if (!isDeviceId(device) || !token || !/^[0-9a-f]{32}$/.test(token) || !name || !addresses.length) return null
  return { device, name, token, addresses }
}

/** Pedido do convidado. */
export interface PairStart extends SyncIdentity {
  protocol: number
  app: string
  /** Porta em que o convidado escuta (o anfitrião guarda o endereço). */
  port: number
  folder: string | null
  commitment: string
  /** Do QR; sem ele, o pedido veio da lista da rede. */
  token?: string
}

/** Resposta do anfitrião. */
export interface PairStartReply extends SyncIdentity { protocol: number; app: string; folder: string | null; nonce: string }

const item = (value: unknown): Record<string, unknown> | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null)
const positive = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 1
const appVersion = (value: unknown): value is string => typeof value === "string" && /^[0-9A-Za-z.+-]{1,32}$/.test(value)

export function parsePairStart(value: unknown): PairStart | null {
  const body = item(value), identity = parseIdentity(value)
  if (!body || !identity || !positive(body.protocol) || !appVersion(body.app) || !positive(body.port) || body.port > 65535 || !isHex64(body.commitment)) return null
  if (!(body.folder === null || isFolder(body.folder)) || !(body.token === undefined || (typeof body.token === "string" && /^[0-9a-f]{32}$/.test(body.token)))) return null
  return { ...identity, protocol: body.protocol, app: body.app, port: body.port, folder: body.folder, commitment: body.commitment, ...(body.token ? { token: body.token } : {}) }
}

export function parsePairStartReply(value: unknown): PairStartReply | null {
  const body = item(value), identity = parseIdentity(value)
  if (!body || !identity || !positive(body.protocol) || !appVersion(body.app) || !isHex64(body.nonce) || !(body.folder === null || isFolder(body.folder))) return null
  return { ...identity, protocol: body.protocol, app: body.app, folder: body.folder, nonce: body.nonce }
}

export const parseReveal = (value: unknown): string | null => {
  const nonce = item(value)?.nonce
  return isHex64(nonce) ? nonce : null
}

export const parseConfirm = (value: unknown): boolean | null => {
  const accepted = item(value)?.accepted
  return typeof accepted === "boolean" ? accepted : null
}

/** Como está o pareamento do lado do anfitrião, para o convidado esperar. */
export type PairState = "waiting" | "paired" | "rejected"
export const parsePairState = (value: unknown): PairState | null => {
  const state = item(value)?.state
  return state === "waiting" || state === "paired" || state === "rejected" ? state : null
}
