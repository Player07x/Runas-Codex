import { lstat, mkdir, readFile, realpath, stat } from "node:fs/promises"
import { join, sep } from "node:path"
import { managedWorldPath } from "../../../app/src/core/transfer/archive"
import { isTomeAuxPath, TOME_PREFIX } from "../../../app/src/core/sync/paths"
import type { VaultEntry } from "../shared/ipc"
import { listVault, writeBinarySafe, writeTextSafe } from "./vault"

/**
 * As áreas internas (`.runas/mesas` e `.runas/tome`) são tratadas como subcofres; não liberam escrita genérica em
 * pastas ocultas.
 */
async function internalRoot(root: string, area: "mesas" | "tome", create: boolean): Promise<string | null> {
  const base = await realpath(root)
  let folder = base
  for (const name of [".runas", area]) {
    folder = join(folder, name)
    let info
    try { info = await lstat(folder) }
    catch (error) {
      if (!error || typeof error !== "object" || !("code" in error) || error.code !== "ENOENT") throw error
      if (!create) return null
      try { await mkdir(folder) }
      catch (error) { if (!error || typeof error !== "object" || !("code" in error) || error.code !== "EEXIST") throw error }
      info = await lstat(folder)
    }
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(`A pasta .runas/${area} não pode ser um link simbólico ou arquivo.`)
    folder = await realpath(folder)
    if (!folder.startsWith(base + sep)) throw new Error(`A pasta .runas/${area} fica fora do cofre.`)
  }
  return folder
}

const worldsRoot = (root: string, create: boolean) => internalRoot(root, "mesas", create)

export async function listTransferFiles(root: string, includeWorlds = true): Promise<VaultEntry[]> {
  const files = await listVault(root)
  if (includeWorlds) {
    const folder = await worldsRoot(root, false)
    if (folder) for (const entry of await listVault(folder)) {
      const path = ".runas/mesas/" + entry.path
      if (managedWorldPath(path)) files.push({ ...entry, path })
    }
  }
  // Os auxiliares do Tome (ADR 0041) vão sempre com as notas: o pacote e a importação os conhecem.
  const tome = await managedTomeRoot(root, false)
  if (tome) for (const entry of await listVault(tome)) {
    const path = TOME_PREFIX + entry.path
    if (isTomeAuxPath(path)) files.push({ ...entry, path })
  }
  return files.sort((a, b) => a.path.localeCompare(b.path, "pt-BR"))
}

export async function writeManagedTransfer(root: string, path: string, bytes: Uint8Array, expected: { size: number; mtime: number } | null): Promise<VaultEntry> {
  const relative = managedWorldPath(path)
  if (!relative || expected === undefined) throw new Error("Caminho ou versão inválida para importar os dados da mesa.")
  const folder = await worldsRoot(root, true)
  const entry = await writeBinarySafe(folder!, relative, bytes, expected)
  return { ...entry, path }
}

/** 1.10 (U126): a área das mesas (`.runas/mesas`) como subcofre, para a sincronização ler e publicar os dados delas. */
export function managedWorldsRoot(root: string, create: boolean): Promise<string | null> {
  return worldsRoot(root, create)
}

/** A pasta dos auxiliares do Runas-Tome (`.runas/tome`, ADR 0041) como subcofre, para a sincronização gravá-los. */
export function managedTomeRoot(root: string, create: boolean): Promise<string | null> {
  return internalRoot(root, "tome", create)
}

/** O nome do auxiliar dentro da área `.runas/tome` (só auxiliares, sem as cópias de conflito, que a sincronização funde). */
function tomeName(path: string): string {
  if (!isTomeAuxPath(path)) throw new Error(`Caminho inválido para o auxiliar do Tome: ${path}`)
  return path.slice(TOME_PREFIX.length)
}

/** Até 4 MB, como o texto das notas na sincronização: um auxiliar maior não é de um capítulo. */
const MAX_TOME_AUX = 4 * 1024 * 1024

/**
 * Lê o auxiliar de um capítulo do Runas-Tome (ADR 0041) pela área confinada, ou `null` se ele não existe. A pasta não
 * é criada só para ler.
 */
export async function readTomeAux(root: string, path: string): Promise<{ text: string; entry: VaultEntry } | null> {
  const name = tomeName(path)
  const folder = await managedTomeRoot(root, false)
  if (!folder) return null
  const full = join(folder, name)
  let info
  try { info = await lstat(full) } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error }
  if (info.isSymbolicLink() || !info.isFile()) throw new Error(`O auxiliar do Tome não pode ser um link simbólico ou pasta: ${path}`)
  if (info.size > MAX_TOME_AUX) throw new Error(`O auxiliar “${path}” passa de 4 MB.`)
  const text = await readFile(full, "utf8")
  const after = await stat(full)
  return { text, entry: { path, size: after.size, mtime: after.mtimeMs } }
}

/** Grava o auxiliar de um capítulo com a versão lida (`null` só cria), pelas mesmas regras das notas. */
export async function writeTomeAux(root: string, path: string, content: string, expected: { size: number; mtime: number } | null): Promise<VaultEntry> {
  const name = tomeName(path)
  if (new TextEncoder().encode(content).byteLength > MAX_TOME_AUX) throw new Error(`O auxiliar “${path}” passa de 4 MB.`)
  const folder = await managedTomeRoot(root, true)
  const entry = await writeTextSafe(folder!, name, content, expected)
  return { ...entry, path }
}
