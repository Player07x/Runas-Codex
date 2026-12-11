import { createHash, randomBytes } from "node:crypto"
import { createReadStream } from "node:fs"
import { constants, copyFile, lstat, mkdir, open, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises"
import { basename, extname, join } from "node:path"
import { managedWorldPath } from "../../../../app/src/core/transfer/archive"
import { syncPathStatus, TOME_PREFIX, WORLDS_PREFIX } from "../../../../app/src/core/sync/paths"
import type { FileStat, SyncFile } from "../../../../app/src/core/sync/types"
import { managedTomeRoot, managedWorldsRoot } from "../vault-transfer"
import { publishVerifiedFile, resolveInside, sameVersion, trashPath, VaultError } from "../vault"

/**
 * O disco da sincronização no desktop (U126, ADR 0040): listar o cofre, SHA-256 em lote, baixar para um `.parcial`
 * fora do cofre (retomando com `Range`), conferir e publicar com a versão esperada. A gravação em si é a função nova
 * ao lado da gravação segura (`publishVerifiedFile`). Os dados das mesas (`.runas/mesas/…`) entram como na importação
 * de pacotes: pela área própria delas, nunca abrindo a gravação genérica em pastas ocultas.
 */

/** Pastas ocultas que nunca viajam e podem ser enormes: nem entram na lista (o núcleo as ignoraria de todo jeito). */
const SKIPPED = new Set([".git", ".trash"])

/**
 * Todos os arquivos do cofre, inclusive os ocultos (o núcleo escolhe o que viaja e procura as marcas do Syncthing e do
 * Obsidian Sync). Links simbólicos não são seguidos.
 */
export async function listSyncFiles(root: string): Promise<SyncFile[]> {
  const files: SyncFile[] = []
  await walkSyncFiles(await realpath(root), "", files)
  return files
}

async function walkSyncFiles(start: string, base: string, files: SyncFile[]): Promise<void> {
  const walk = async (dir: string, relative: string): Promise<void> => {
    let items
    try { items = await readdir(dir, { withFileTypes: true }) } catch { return }
    await Promise.all(items.map(async item => {
      const path = relative ? `${relative}/${item.name}` : item.name
      const full = join(dir, item.name)
      if (item.isDirectory()) {
        if (!(relative === "" && SKIPPED.has(item.name))) await walk(full, path)
        return
      }
      if (!item.isFile()) return
      try {
        const info = await stat(full)
        files.push({ path, size: info.size, mtime: info.mtimeMs })
      } catch { /* sumiu agora */ }
    }))
  }
  await walk(start, base)
}

/**
 * 1.11 (D2): só os arquivos em cada caminho ou dentro dele (pasta renomeada ou apagada), para varrer o que o app acabou
 * de gravar sem listar o cofre inteiro. Caminho que não existe (apagado) ou que sai do cofre não traz nada.
 */
export async function listSyncPaths(root: string, paths: readonly string[]): Promise<SyncFile[]> {
  const realRoot = await realpath(root)
  const found = new Map<string, SyncFile>()
  for (const path of new Set(paths)) {
    if (SKIPPED.has(path.split("/")[0]!)) continue
    // Como na lista inteira: link simbólico não é seguido, e nada fora do cofre entra.
    const full = join(realRoot, ...path.split("/"))
    let info
    try { info = await lstat(full) } catch { continue }
    if (info.isSymbolicLink()) continue
    try { await resolveInside(realRoot, path) } catch { continue }
    if (info.isFile()) found.set(path, { path, size: info.size, mtime: info.mtimeMs })
    else if (info.isDirectory()) {
      const files: SyncFile[] = []
      await walkSyncFiles(full, path, files)
      for (const file of files) found.set(file.path, file)
    }
  }
  return [...found.values()]
}

/** SHA-256 de um arquivo, lido em pedaços. */
export function sha256File(full: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256")
    createReadStream(full).on("data", chunk => hash.update(chunk)).on("error", reject).on("end", () => resolve(hash.digest("hex")))
  })
}

/** O caminho no disco de um arquivo do cofre que pode viajar (leitura). */
export async function locateSyncFile(root: string, path: string): Promise<string> {
  if (syncPathStatus(path, true).kind !== "sync") throw new VaultError(`A sincronização não lê “${path}”.`)
  return resolveInside(root, path)
}

/** SHA-256 em lote (quatro por vez); o que não deu para ler fica de fora. */
export async function hashSyncFiles(root: string, paths: string[]): Promise<Record<string, string>> {
  const result: Record<string, string> = {}
  let next = 0
  const worker = async () => {
    for (let at = next++; at < paths.length; at = next++) {
      const path = paths[at]!
      try { result[path] = await sha256File(await resolveInside(root, path)) } catch { /* sumiu ou não deu para ler */ }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, paths.length) }, worker))
  return result
}

/** Onde publicar `path`: no cofre, ou na área das mesas ou dos auxiliares do Tome, com o caminho relativo a ela. */
async function publishPlace(root: string, path: string): Promise<{ root: string; path: string }> {
  const status = syncPathStatus(path, true)
  if (status.kind !== "sync") throw new VaultError(`A sincronização não grava “${path}”.`)
  if (path.startsWith(TOME_PREFIX)) {
    // `syncPathStatus` já conferiu o nome: um arquivo direto na pasta, sem ponto no começo nem subpasta.
    const tome = await managedTomeRoot(root, true)
    if (!tome) throw new VaultError(`Caminho inválido para o auxiliar do Tome: ${path}`)
    return { root: tome, path: path.slice(TOME_PREFIX.length) }
  }
  if (!path.startsWith(WORLDS_PREFIX)) return { root, path }
  const relative = managedWorldPath(path)
  const worlds = relative ? await managedWorldsRoot(root, true) : null
  if (!relative || !worlds) throw new VaultError(`Caminho inválido para os dados da mesa: ${path}`)
  return { root: worlds, path: relative }
}

/** Publica um arquivo já conferido (fora do cofre) em `path`, com a versão esperada. */
export async function publishSyncFile(root: string, path: string, source: string, size: number, expected: FileStat | null): Promise<FileStat> {
  const place = await publishPlace(root, path)
  const entry = await publishVerifiedFile(place.root, place.path, source, size, expected)
  return { size: entry.size, mtime: entry.mtime }
}

/** O arquivo ainda está como o plano viu? */
async function checkStat(full: string, path: string, expected: FileStat): Promise<void> {
  let info
  try { info = await stat(full) } catch { throw new VaultError(`“${path}” mudou neste aparelho durante a sincronização.`) }
  if (!info.isFile() || !sameVersion({ size: info.size, mtime: info.mtimeMs }, expected)) throw new VaultError(`“${path}” mudou neste aparelho durante a sincronização.`)
}

/** Para a `.trash` do cofre, se o arquivo ainda está como o plano viu. Aceita os dados das mesas. */
export async function trashSyncFile(root: string, path: string, expected: FileStat): Promise<string> {
  await checkStat(await locateSyncFile(root, path), path, expected)
  return trashPath(root, path)
}

/** A pasta `.trash` do cofre, sem atalho para fora. */
async function trashFolder(root: string): Promise<string> {
  const folder = join(await realpath(root), ".trash")
  await mkdir(folder, { recursive: true })
  if ((await lstat(folder)).isSymbolicLink()) throw new VaultError("A lixeira do cofre não pode ser um atalho.")
  return folder
}

/** Põe um arquivo conferido direto na `.trash` do cofre, com um nome livre (nunca substitui o que já está lá). */
export async function keepInTrash(root: string, source: string, name: string): Promise<string> {
  const folder = await trashFolder(root)
  const ext = extname(name), stem = basename(name, ext)
  for (let n = 0; n < 10_000; n++) {
    const candidate = n === 0 ? `${stem}${ext}` : `${stem} ${n}${ext}`
    try {
      await copyFile(source, join(folder, candidate), constants.COPYFILE_EXCL)
      return `.trash/${candidate}`
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    }
  }
  throw new VaultError("A lixeira do cofre tem cópias demais com esse nome.")
}

// ── Baixar ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Uma resposta de arquivo: `206` continua de onde parou; `200` é o arquivo inteiro (o outro lado ignorou o `Range`). */
export interface FileResponse { status: number; body: AsyncIterable<Buffer> | null; error: unknown; abort(): void }
/** Pede o arquivo a partir de `offset`. */
export type FetchRange = (offset: number) => Promise<FileResponse>

export interface RemoteSource { path: string; hash: string; size: number }

/** Os downloads de um mesmo conteúdo não se atropelam no mesmo `.parcial`. */
const partialLocks = new Map<string, Promise<unknown>>()

function locked<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = partialLocks.get(key) ?? Promise.resolve()
  const run = previous.catch(() => undefined).then(task)
  const settled = run.catch(() => undefined)
  partialLocks.set(key, settled)
  void settled.then(() => { if (partialLocks.get(key) === settled) partialLocks.delete(key) })
  return run
}

const sizeOf = async (file: string): Promise<number> => {
  try { return (await stat(file)).size } catch { return 0 }
}

/**
 * Baixa `source` para `<partials>/<sha256>.parcial`, fora do cofre: retoma o que já está lá com `Range`, tenta de novo
 * se a conexão cair no meio (até três vezes) e confere tamanho e SHA-256 no fim. Devolve o `.parcial` conferido; quem
 * publica o apaga. Conteúdo que não confere é apagado.
 */
export function downloadVerified(partials: string, source: RemoteSource, fetchRange: FetchRange, error: (response: FileResponse) => Error): Promise<string> {
  const partial = join(partials, `${source.hash}.parcial`)
  return locked(partial, async () => {
    await mkdir(partials, { recursive: true })
    let failures = 0
    /** Parte do `.parcial` veio de uma tentativa anterior: se não conferir, vale recomeçar do zero uma vez. */
    let reused = false
    for (;;) {
      let offset = await sizeOf(partial)
      if (offset > source.size) { await rm(partial, { force: true }); offset = 0 }
      if (offset > 0 && failures === 0) reused = true
      if (offset < source.size || source.size === 0) {
        let response: FileResponse
        try { response = await fetchRange(offset) } catch (reason) {
          if (++failures >= 3) throw reason
          continue
        }
        if (!response.body) {
          // O `.parcial` não serve mais para retomar (o outro lado recusou o `Range`): recomeça do zero.
          if (response.status === 416 && offset > 0 && failures++ < 3) { await rm(partial, { force: true }); continue }
          throw error(response)
        }
        // O outro lado mandou o arquivo inteiro: começa do zero.
        if (response.status !== 206) offset = 0
        try {
          await appendBody(partial, offset, source.size, response)
        } catch (reason) {
          if (reason instanceof VaultError || ++failures >= 3) throw reason
          continue
        }
      }
      if (await sizeOf(partial) !== source.size) {
        if (++failures >= 3) throw new Error(`A conexão caiu no meio de “${source.path}”.`)
        continue
      }
      if (await sha256File(partial) !== source.hash) {
        await rm(partial, { force: true })
        if (reused) { reused = false; continue }
        throw new Error(`“${source.path}” mudou no outro aparelho durante a rodada.`)
      }
      return partial
    }
  })
}

/** Grava os bytes da resposta no `.parcial` a partir de `offset`, sem passar do tamanho esperado. */
async function appendBody(partial: string, offset: number, size: number, response: FileResponse): Promise<void> {
  const handle = await open(partial, offset > 0 ? "r+" : "w")
  let position = offset
  try {
    if (offset === 0) await handle.truncate(0)
    for await (const chunk of response.body!) {
      if (position + chunk.length > size) {
        response.abort()
        throw new VaultError("O outro aparelho mandou mais bytes do que o arquivo tem.")
      }
      await handle.write(chunk, 0, chunk.length, position)
      position += chunk.length
    }
  } finally {
    await handle.close()
  }
}

/** Copia um arquivo deste cofre para um `.parcial` e confere o SHA-256 (renomeação e cópia de conflito). */
export async function stageLocalCopy(partials: string, root: string, from: string, hash: string, expectedFrom: FileStat): Promise<string> {
  const full = await locateSyncFile(root, from)
  await checkStat(full, from, expectedFrom)
  await mkdir(partials, { recursive: true })
  const staged = join(partials, `${hash}.${randomBytes(4).toString("hex")}.copia`)
  try {
    await copyFile(full, staged)
    if (await sha256File(staged) !== hash) throw new VaultError(`“${from}” mudou neste aparelho durante a sincronização.`)
    return staged
  } catch (error) {
    await rm(staged, { force: true })
    throw error
  }
}

/** Apaga `.parcial` e cópias esquecidos há mais de uma semana (download que nunca terminou). */
export async function cleanPartials(partials: string, now = Date.now(), maxAge = 7 * 24 * 60 * 60 * 1000): Promise<number> {
  let names: string[]
  try { names = await readdir(partials) } catch { return 0 }
  let removed = 0
  for (const name of names) {
    if (!/\.(parcial|copia)$/.test(name)) continue
    const full = join(partials, name)
    try {
      if (now - (await stat(full)).mtimeMs > maxAge) { await rm(full, { force: true }); removed++ }
    } catch { /* outro já apagou */ }
  }
  return removed
}

/** 1.11 (C4): o maior texto de nota que a sincronização lê para juntar. */
export const MAX_NOTE_TEXT = 4 * 1024 * 1024

/** 1.11 (C4): o texto das notas (`.md`, UTF-8 válido, com o BOM se houver); o que não deu para ler fica de fora. */
/** Os textos que a sincronização junta num conflito: as notas e os auxiliares do Runas-Tome (e as cópias deles). */
export const isSyncText = (path: string): boolean => /\.md$/i.test(path) || (path.startsWith(TOME_PREFIX) && syncPathStatus(path, true).kind === "sync")

export async function readSyncTexts(root: string, paths: string[]): Promise<Record<string, string>> {
  const result: Record<string, string> = {}
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
  for (const path of paths) {
    if (!isSyncText(path)) continue
    try {
      const full = await locateSyncFile(root, path)
      const info = await stat(full)
      if (!info.isFile() || info.size > MAX_NOTE_TEXT) continue
      result[path] = decoder.decode(await readFile(full))
    } catch { /* sumiu, não deu para ler ou não é UTF-8 */ }
  }
  return result
}

/** 1.11 (C4): o texto juntado num arquivo fora do cofre, para publicar com `publishSyncFile`. */
export async function stageSyncText(partials: string, text: string): Promise<{ path: string; size: number }> {
  await mkdir(partials, { recursive: true })
  const bytes = Buffer.from(text, "utf8")
  const path = join(partials, `${createHash("sha256").update(bytes).digest("hex")}.${randomBytes(4).toString("hex")}.copia`)
  await writeFile(path, bytes)
  return { path, size: bytes.length }
}
