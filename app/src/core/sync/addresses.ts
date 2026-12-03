/**
 * Endereços que a sincronização aceita (ADR 0040): rede local, loopback e, com a opção ligada, a faixa da VPN pessoal
 * (100.64.0.0/10, a do Tailscale). As faixas privadas cobrem também o ZeroTier e o IPv6 local (fc00::/7) do Tailscale.
 * Endereço público nunca: a sincronização não sai da casa da pessoa.
 */

export interface AddressOptions {
  /** Aceitar 100.64.0.0/10 (VPN pessoal). */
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
  if ((v6[0]! & 0xfe00) === 0xfc00) return "lan" // fc00::/7, endereço local único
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
