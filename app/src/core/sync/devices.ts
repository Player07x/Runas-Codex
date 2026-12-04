import { isStoredTypedAddress, syncAddress } from "./addresses"
import { cleanName, isFolder, type SyncIdentity, type SyncPlatformKind } from "./protocol"
import { isDeviceId } from "./sync-index"
import type { DeviceId } from "./types"

/**
 * Os aparelhos pareados com este e a pasta do cofre aberto (U125). Ficam fora do cofre: a lista é do aparelho; a
 * pasta, do cofre neste aparelho (abrir outro cofre não o mistura com o dos pares).
 */
export interface PairedDevice extends SyncIdentity {
  /** Últimos endereços que responderam, o mais recente primeiro. */
  addresses: string[]
  /**
   * U130: endereços digitados pela pessoa (IP ou nome, sempre com a porta), tentados depois dos que responderam. Ficam
   * à parte para o endereço lembrado não empurrá-los para fora; só saem quando a pessoa remove.
   */
  manual?: string[]
  pairedAt: number
  /** Última rodada completa; `null` = ainda não houve a primeira (ela só roda quando a pessoa manda). */
  lastSync: number | null
}

const MAX_ADDRESSES = 4
/** Endereços digitados por par (U130). */
export const MAX_MANUAL_ADDRESSES = 4

interface StoredDevices { format: 1; devices: PairedDevice[] }

export function serializeDevices(devices: Iterable<PairedDevice>): string {
  const stored: StoredDevices = { format: 1, devices: [...devices] }
  return JSON.stringify(stored)
}

const time = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0

/** Lista guardada; um item estragado sai sozinho (o aparelho pareia de novo), o resto fica. */
export function parseDevices(text: string | null): Map<DeviceId, PairedDevice> {
  const devices = new Map<DeviceId, PairedDevice>()
  if (!text) return devices
  let stored: Partial<StoredDevices>
  try { stored = JSON.parse(text) as Partial<StoredDevices> } catch { return devices }
  if (stored?.format !== 1 || !Array.isArray(stored.devices)) return devices
  for (const item of stored.devices as Partial<PairedDevice>[]) {
    const name = cleanName(item?.name)
    if (!item || !isDeviceId(item.device) || !name || !time(item.pairedAt) || !(item.lastSync === null || time(item.lastSync))) continue
    const addresses = Array.isArray(item.addresses) ? item.addresses.filter((address): address is string => typeof address === "string" && syncAddress(address, { vpn: true }) === address).slice(0, MAX_ADDRESSES) : []
    const platform = (["linux", "windows", "mac", "android", "navegador"] as const).find(kind => kind === item.platform) ?? ("linux" satisfies SyncPlatformKind)
    const manual = Array.isArray(item.manual) ? [...new Set(item.manual.filter(isStoredTypedAddress))].slice(0, MAX_MANUAL_ADDRESSES) : []
    devices.set(item.device, { device: item.device, name, platform, addresses, ...(manual.length ? { manual } : {}), pairedAt: item.pairedAt, lastSync: item.lastSync })
  }
  return devices
}

/** O endereço que acabou de responder passa para a frente. */
export function rememberAddress(device: PairedDevice, address: string): PairedDevice {
  if (device.addresses[0] === address) return device
  return { ...device, addresses: [address, ...device.addresses.filter(item => item !== address)].slice(0, MAX_ADDRESSES) }
}

/** U130: acrescenta um endereço digitado (`typedText`). `null` se o par já tem o máximo. */
export function addTypedAddress(device: PairedDevice, address: string): PairedDevice | null {
  const manual = device.manual ?? []
  if (manual.includes(address)) return device
  if (manual.length >= MAX_MANUAL_ADDRESSES) return null
  return { ...device, manual: [...manual, address] }
}

/** U130: tira um endereço digitado; os que responderam (`addresses`) o app esquece sozinho. */
export function removeTypedAddress(device: PairedDevice, address: string): PairedDevice {
  return { ...device, manual: (device.manual ?? []).filter(item => item !== address) }
}

export const serializeFolder = (folder: string): string => JSON.stringify({ format: 1, folder })

export function parseFolder(text: string | null): string | null {
  if (!text) return null
  try {
    const stored = JSON.parse(text) as { format?: unknown; folder?: unknown }
    return stored.format === 1 && isFolder(stored.folder) ? stored.folder : null
  } catch {
    return null
  }
}
