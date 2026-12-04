/**
 * Endereços que a sincronização aceita (ADR 0040): rede local, loopback e, com a opção ligada, a faixa da VPN pessoal
 * (100.64.0.0/10 e fd7a:115c:a1e0::/48, as do Tailscale). O ZeroTier e o WireGuard usam faixas privadas (10/8,
 * 172.16/12, 192.168/16 e fc00::/7), que não dá para separar da rede de casa: valem como rede local, com ou sem a opção.
 * Endereço público nunca: a sincronização não sai da casa da pessoa.
 */

export interface AddressOptions {
  /** Aceitar a faixa da VPN pessoal (100.64.0.0/10 e o IPv6 do Tailscale). */
  vpn: boolean
}

export type AddressKind = "loopback" | "lan" | "vpn"

function ipv4(host: string): number[] | null {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null
  const parts = host.split(".").map(Number)
  return parts.every(part => part <= 255) && parts.every((part, i) => String(part) === host.split(".")[i]) ? parts : null
}

/** Os 8 grupos de um IPv6 (sem zona), ou `null`. */
function ipv6(host: string): number[] | null {
  if (!/^[0-9a-f:]+$/i.test(host) || host.length > 39) return null
  const halves = host.split("::")
  if (halves.length > 2) return null
  const parse = (part: string) => (part ? part.split(":") : [])
  const head = parse(halves[0]!), tail = halves.length === 2 ? parse(halves[1]!) : []
  if ([...head, ...tail].some(group => !/^[0-9a-f]{1,4}$/i.test(group))) return null
  const missing = 8 - head.length - tail.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null
  return [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail].map(group => parseInt(group, 16))
}

/**
 * O IP como a casca pode entregar: sem colchetes nem zona (`%wlan0`), em minúsculas, e o IPv4 que um socket de pilha
 * dupla mostra como `::ffff:192.168.0.12` volta à forma comum.
 */
export function normalizeHost(host: string): string {
  const bare = host.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "").toLowerCase()
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(bare)
  return mapped ? mapped[1]! : bare
}

/** Que tipo de endereço é `host` (IPv4 ou IPv6 sem colchetes); `null` se é público ou inválido. */
export function addressKind(raw: string): AddressKind | null {
  const host = normalizeHost(raw)
  const v4 = ipv4(host)
  if (v4) {
    const [a, b] = v4 as [number, number, number, number]
    if (a === 127) return "loopback"
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return "lan"
    if (a === 100 && b >= 64 && b <= 127) return "vpn"
    return null
  }
  const v6 = ipv6(host)
  if (!v6) return null
  if (v6.slice(0, 7).every(group => group === 0) && v6[7] === 1) return "loopback"
  // U130: o IPv6 do Tailscale segue a opção da VPN, como o IPv4 dele; sem isso, desligar a opção não desligava a VPN.
  if (v6[0] === 0xfd7a && v6[1] === 0x115c && v6[2] === 0xa1e0) return "vpn"
  if ((v6[0]! & 0xfe00) === 0xfc00) return "lan" // fc00::/7, endereço local único (ZeroTier, WireGuard)
  return null
}

export const hostAllowed = (host: string, options: AddressOptions): boolean => {
  const kind = addressKind(host)
  return kind === "loopback" || kind === "lan" || (kind === "vpn" && options.vpn)
}

/** `192.168.0.12:30210` ou `[fd7a::1]:30210` em partes; só a forma, sem conferir a faixa. */
export function parseAddress(text: string): { host: string; port: number } | null {
  const match = /^(?:\[([0-9a-fA-F:]+)\]|(\d{1,3}(?:\.\d{1,3}){3})):(\d{1,5})$/.exec(text.trim())
  if (!match) return null
  const host = (match[1] ?? match[2]!).toLowerCase(), port = Number(match[3])
  if (!Number.isInteger(port) || port < 1 || port > 65535 || (!ipv4(host) && !ipv6(host))) return null
  return { host, port }
}

export const formatAddress = (host: string, port: number): string => (host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`)

/** O endereço normalizado, se a sincronização pode usá-lo; `null` se é público, inválido ou da VPN com a opção desligada. */
export function syncAddress(text: string, options: AddressOptions): string | null {
  const address = parseAddress(text)
  return address && hostAllowed(address.host, options) ? formatAddress(address.host, address.port) : null
}

/**
 * O que a pessoa digitou para achar outro aparelho (U130): um IP ou um nome (`notebook.local`, o nome do Tailscale),
 * com a porta opcional. IPv6 com porta vai entre colchetes (`[fd00::12]:30211`); sem porta, pode vir sem eles.
 */
export interface TypedAddress { host: string; port: number; name: boolean }

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/** Nome de aparelho: letras sem acento, números e hífens, separados por pontos; nunca um IP (o fim não é só número). */
export function isHostName(text: string): boolean {
  const name = text.toLowerCase().replace(/\.$/, "")
  if (!name || name.length > 253) return false
  const labels = name.split(".")
  return labels.every(label => LABEL.test(label)) && !/^\d+$/.test(labels[labels.length - 1]!)
}

/** Lê o endereço digitado; `porta` vale quando ele não diz qual. `null` se não é IP nem nome. Não confere a faixa. */
export function parseTypedAddress(text: string, port: number): TypedAddress | null {
  const raw = text.trim()
  if (!raw || raw.length > 270) return null
  let host: string, portText: string | undefined
  const bracket = /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(raw)
  if (bracket) {
    host = bracket[1]!
    portText = bracket[2]
    if (!ipv6(host.toLowerCase())) return null
  } else if ((raw.match(/:/g) ?? []).length >= 2) {
    host = raw // IPv6 sem colchetes: sem porta
  } else {
    const at = raw.lastIndexOf(":")
    host = at >= 0 ? raw.slice(0, at) : raw
    portText = at >= 0 ? raw.slice(at + 1) : undefined
    if (portText !== undefined && !/^\d{1,5}$/.test(portText)) return null
  }
  const number = portText === undefined ? port : Number(portText)
  if (!Number.isInteger(number) || number < 1 || number > 65535) return null
  const lower = normalizeHost(host)
  if (ipv4(lower) || ipv6(lower)) return { host: lower, port: number, name: false }
  if (/^[\d.]+$/.test(lower) || !isHostName(lower)) return null
  return { host: lower.replace(/\.$/, ""), port: number, name: true }
}

/** `host:porta` como fica guardado (IP normalizado ou nome em minúsculas, sempre com a porta). */
export const typedText = (address: TypedAddress): string => formatAddress(address.host, address.port)

/**
 * Endereço digitado guardado com um par: na forma de `typedText` e, se for IP, de uma faixa que a sincronização usa
 * (a VPN conta; a opção é conferida na hora de usar). Um nome só se confere quando vira IP.
 */
export function isStoredTypedAddress(text: unknown): text is string {
  if (typeof text !== "string") return false
  const address = parseTypedAddress(text, 0)
  return !!address && typedText(address) === text && (address.name || addressKind(address.host) !== null)
}
