export type SyncConflictProvider = "syncthing" | "obsidian-sync" | "runas-codex"

export interface SyncConflict {
  path: string
  /** Caminho que o sincronizador usou como base antes de criar a cópia. */
  originalPath: string
  provider: SyncConflictProvider
  /** Runas-Codex: o nome do aparelho de onde veio a versão guardada como cópia, quando este aparelho o conhece. */
  deviceName?: string
}

/**
 * Aparelhos do Runas-Codex que este conhece (os pareados e ele mesmo): os 7 primeiros caracteres do id, em
 * maiúsculas, como vão no nome da cópia (`core/sync/paths.ts`), e o nome de cada um.
 */
export type KnownSyncDevices = ReadonlyMap<string, string>

/**
 * A cópia do Runas-Codex (ADR 0040) tem o formato do Syncthing, com 7 caracteres hexadecimais do id no fim. O id curto
 * do Syncthing é base32 (A–Z e 2–7): com 0, 1, 8 ou 9 só pode ser do Runas-Codex; sem eles, só se o aparelho é conhecido.
 */
const RUNAS_CODEX = /^(.*)\.sync-conflict-\d{8}-\d{6}-([0-9A-F]{7})$/

/** Reconhece os nomes usados pelo Syncthing, pelo Obsidian Sync e pelo Runas-Codex sem tocar nos arquivos. */
export function detectSyncConflict(path: string, devices?: KnownSyncDevices): SyncConflict | null {
  const slash = path.split(/[\\/]/).join("/")
  const nameStart = slash.lastIndexOf("/") + 1
  const directory = slash.slice(0, nameStart)
  const name = slash.slice(nameStart)
  const extension = name.match(/(\.[^.]*)$/)?.[1] ?? ""
  const stem = extension ? name.slice(0, -extension.length) : name

  // Runas-Codex: Nota.sync-conflict-20261203-170512-8C41D2E.md
  const runas = RUNAS_CODEX.exec(stem)
  if (runas) {
    const name = devices?.get(runas[2]!)
    if (name !== undefined || /[0189]/.test(runas[2]!)) return { path: slash, originalPath: directory + runas[1] + extension, provider: "runas-codex", ...(name ? { deviceName: name } : {}) }
  }

  // Syncthing: Note.sync-conflict-20261022-030000-device.md
  const syncthing = /^(.*)\.sync-conflict-\d{8}-\d{6}(?:-[\w.-]+)?$/i.exec(stem)
  if (syncthing) return { path: slash, originalPath: directory + syncthing[1] + extension, provider: "syncthing" }

  // Obsidian Sync uses the same marker; older clients used "(conflicted copy)".
  const obsidian = /^(.*?)(?:\.sync-conflict(?:-[\w.-]+)?|\s*\(conflicted copy(?: \d+)?\))$/i.exec(stem)
  if (obsidian) return { path: slash, originalPath: directory + obsidian[1] + extension, provider: "obsidian-sync" }
  return null
}

export function findSyncConflicts(paths: Iterable<string>, devices?: KnownSyncDevices): SyncConflict[] {
  return [...paths].flatMap((path) => {
    const conflict = detectSyncConflict(path, devices)
    return conflict ? [conflict] : []
  })
}

export const SYNC_PROVIDER_LABEL: Record<SyncConflictProvider, string> = { syncthing: "Syncthing", "obsidian-sync": "Obsidian Sync", "runas-codex": "Runas-Codex" }

/**
 * Quando e em qual aparelho a cópia nasceu, se o nome diz (`-AAAAMMDD-HHMMSS-aparelho`). O Syncthing escreve a hora
 * local de quem criou a cópia; o Runas-Codex, a de Greenwich (UTC), para o nome sair igual em todos os aparelhos.
 * `at` é sempre o instante certo: a tela mostra na hora daqui.
 */
export function syncConflictDetails(path: string, provider?: SyncConflictProvider): { at?: Date; device?: string } {
  const match = /\.sync-conflict-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-([\w.-]+?))?(?:\.[^./]*)?$/i.exec(path)
  if (!match) return {}
  const [, year, month, day, hour, minute, second, device] = match
  const [y, mo, d, h, mi, s] = [year, month, day, hour, minute, second].map(Number) as [number, number, number, number, number, number]
  const at = provider === "runas-codex" ? new Date(Date.UTC(y, mo - 1, d, h, mi, s)) : new Date(y, mo - 1, d, h, mi, s)
  return { ...(Number.isNaN(at.getTime()) ? {} : { at }), ...(device ? { device } : {}) }
}
