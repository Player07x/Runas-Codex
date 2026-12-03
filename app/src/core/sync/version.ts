import type { DeviceId, VersionVector } from "./types"

/**
 * Ordem entre duas versões do mesmo arquivo. `newer`: a primeira já contém tudo o que a segunda tem (é só baixar).
 * `concurrent`: as duas mudaram sem ver a outra (conflito). Nenhum relógio entra na conta.
 */
export type VersionOrder = "equal" | "newer" | "older" | "concurrent"

export function compareVersions(a: VersionVector, b: VersionVector): VersionOrder {
  let greater = false, less = false
  for (const device of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[device] ?? 0, y = b[device] ?? 0
    if (x > y) greater = true
    else if (x < y) less = true
  }
  if (greater) return less ? "concurrent" : "newer"
  return less ? "older" : "equal"
}

/** O maior contador de cada aparelho. Chaves em ordem, para o JSON sair igual em todos os aparelhos. */
export function mergeVersions(a: VersionVector, b: VersionVector): VersionVector {
  const merged: Record<DeviceId, number> = {}
  for (const device of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const value = Math.max(a[device] ?? 0, b[device] ?? 0)
    if (value > 0) merged[device] = value
  }
  return merged
}

/** Uma mudança feita neste aparelho: soma 1 no contador dele. */
export function bumpVersion(version: VersionVector, device: DeviceId): VersionVector {
  return mergeVersions(version, { [device]: (version[device] ?? 0) + 1 })
}

export function sameVersion(a: VersionVector, b: VersionVector): boolean {
  return compareVersions(a, b) === "equal"
}
