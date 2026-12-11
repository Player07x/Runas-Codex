import { managedWorldPath, transferPath } from "../transfer/archive"
import type { DeviceId } from "./types"

/** Pasta interna das mesas (ADR 0020): uma das duas áreas ocultas que viajam. */
export const WORLDS_PREFIX = ".runas/mesas/"

/**
 * Pasta dos auxiliares do Runas-Tome (ADR 0041): a formatação de cada capítulo, em `.runas/tome/<id>.json`, ligada ao
 * `.md` pela propriedade `tome`. Viaja junto com as notas, sempre (não depende das mesas).
 */
export const TOME_PREFIX = ".runas/tome/"

/** Um auxiliar (as mesmas regras de `idDoCaminho` do Tome) ou a cópia de conflito dele, que a sincronização funde. */
const TOME_FILE = /^\.runas\/tome\/[A-Za-z0-9_-]{1,64}(\.sync-conflict-\d{8}-\d{6}-[A-Za-z0-9]{1,7})?\.json$/

/** Um auxiliar do Tome (sem as cópias de conflito). */
export const isTomeAuxPath = (path: string): boolean => TOME_FILE.test(path) && !path.includes(".sync-conflict-")

/** O id do auxiliar ou da cópia de conflito dele. */
export function tomeAuxId(path: string): string | null {
  if (!TOME_FILE.test(path)) return null
  const name = path.slice(TOME_PREFIX.length, -".json".length)
  const cut = name.indexOf(".sync-conflict-")
  return cut < 0 ? name : name.slice(0, cut)
}

export type SyncPathStatus = { kind: "sync"; path: string } | { kind: "skip" } | { kind: "problem"; reason: string }

/**
 * O que viaja é o mesmo que o pacote `.runas` (ADR 0020): notas, anexos e os dados das mesas. Pastas e arquivos com
 * ponto (`.obsidian`, `.git`, `.trash`, `.runas/config.json`, `.stfolder`) ficam; nomes que quebram em outro sistema
 * viram problema, com o motivo.
 */
export function syncPathStatus(path: string, includeWorlds: boolean): SyncPathStatus {
  if (!path || path.startsWith("/") || /^[a-z]:/i.test(path) || path.includes("\\") || path.includes("\0") || path.split("/").some(part => !part || part === "." || part === ".."))
    return { kind: "problem", reason: "Caminho fora do cofre." }
  if (path.startsWith(WORLDS_PREFIX)) return includeWorlds && managedWorldPath(path) ? { kind: "sync", path } : { kind: "skip" }
  if (path.startsWith(TOME_PREFIX)) return TOME_FILE.test(path) ? { kind: "sync", path } : { kind: "skip" }
  if (path.split("/").some(part => part.startsWith("."))) return { kind: "skip" }
  try {
    const normal = transferPath(path)
    if (normal !== path) return { kind: "problem", reason: "O nome usa uma forma de acentos que os outros sistemas gravam diferente." }
    return { kind: "sync", path }
  } catch (error) {
    return { kind: "problem", reason: error instanceof Error ? error.message : String(error) }
  }
}

/** Os 7 primeiros caracteres do id, como o Syncthing põe no nome da cópia de conflito. */
export const shortDevice = (device: DeviceId): string => device.slice(0, 7).toUpperCase()

/**
 * Nome da cópia de conflito, no formato que o app já reconhece (ADR 0031):
 * `Nota.sync-conflict-AAAAMMDD-HHMMSS-APARELHO.md`. A hora é a da versão que perdeu, em UTC, para o nome sair igual
 * em todos os aparelhos, mesmo com fusos diferentes.
 */
export function conflictPath(path: string, mtime: number, origin: DeviceId): string {
  const slash = path.lastIndexOf("/") + 1
  const folder = path.slice(0, slash), name = path.slice(slash)
  const dot = name.lastIndexOf(".")
  const stem = dot > 0 ? name.slice(0, dot) : name, extension = dot > 0 ? name.slice(dot) : ""
  const at = new Date(mtime), two = (value: number) => String(value).padStart(2, "0")
  const stamp = `${at.getUTCFullYear()}${two(at.getUTCMonth() + 1)}${two(at.getUTCDate())}-${two(at.getUTCHours())}${two(at.getUTCMinutes())}${two(at.getUTCSeconds())}`
  return `${folder}${stem}.sync-conflict-${stamp}-${shortDevice(origin)}${extension}`
}

/**
 * Nos dados das mesas, uma cópia de conflito viraria uma cena ou um manifesto a mais dentro da mesa. Lá, a versão que
 * perde vai para a lixeira do cofre no aparelho que a tinha.
 *
 * Nos auxiliares do Tome, a cópia de conflito só existe para o motor fundir as duas formatações logo depois
 * (`mergeTome`, quando o cofre lê e grava texto); sem isso, a versão que perde vai para a lixeira, como nas mesas.
 */
export const conflictCopyAllowed = (path: string, mergeTome = false): boolean =>
  !path.startsWith(WORLDS_PREFIX) && (mergeTome || !path.startsWith(TOME_PREFIX))

/**
 * A pasta de uma mesa no cofre (`.runas/mesas/<pasta>/`), a partir do caminho que o VTT dá dela: absoluto no desktop,
 * relativo ao cofre no Android. Serve para a sincronização deixar os arquivos da mesa aberta para depois (U129).
 */
export function worldFolder(path: string): string | null {
  const name = path.split(/[\\/]/).filter(Boolean).pop()
  return name && !name.startsWith(".") ? `${WORLDS_PREFIX}${name}/` : null
}
