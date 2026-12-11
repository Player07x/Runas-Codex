import { compareVersions, sameVersion } from "./version"
import type { VersionVector } from "./types"

/**
 * A “base” de cada nota (1.11, C4): o texto como estava quando os dois aparelhos se falaram pela última vez. Com ela, um
 * conflito em que cada lado mudou um trecho diferente se junta sozinho (mesclagem de três vias). Fica com o índice da
 * sincronização, fora do cofre: não viaja e não aparece no Obsidian. Só notas (`.md`) e os auxiliares do Runas-Tome
 * (`.runas/tome/<id>.json`, ADR 0041), que se juntam pela fusão do próprio Tome.
 *
 * Cada base guarda o vetor de versão do texto. Só serve de base num conflito a que os dois lados já tinham visto (os dois
 * vetores contêm o dela); assim um texto que o par nunca recebeu não é usado como ponto de partida. São até
 * `MAX_ENTRIES` por nota (a recebida do par e as últimas enviadas a ele), da mais velha para a mais nova.
 *
 * São `SHARDS` arquivos de estado (`base-00` … `base-3f`), cada um com as notas cujo caminho cai nele: gravar a base
 * de uma nota regrava só a fatia dela, e uma fatia só é lida quando uma nota dela precisa.
 */

export interface BaseEntry { version: VersionVector; text: string }

export interface BaseStore {
  get(path: string): Promise<BaseEntry[]>
  /** Guarda um texto; o de mesma versão é trocado e o mais velho sai se passar de `MAX_ENTRIES`. */
  add(path: string, entry: BaseEntry): Promise<void>
  delete(path: string): Promise<void>
  /** Grava as fatias que mudaram. */
  flush(): Promise<void>
}

export const MAX_ENTRIES = 3

/** A base mais nova que os dois lados do conflito já tinham visto. */
export function commonBase(entries: readonly BaseEntry[], a: VersionVector, b: VersionVector): BaseEntry | undefined {
  const seen = (side: VersionVector, entry: BaseEntry) => { const order = compareVersions(side, entry.version); return order === "newer" || order === "equal" }
  return entries.filter(entry => seen(a, entry) && seen(b, entry)).at(-1)
}

function withEntry(entries: readonly BaseEntry[], entry: BaseEntry): BaseEntry[] {
  return [...entries.filter(item => !sameVersion(item.version, entry.version)), entry].slice(-MAX_ENTRIES)
}

const sameEntries = (a: readonly BaseEntry[], b: readonly BaseEntry[]) => a.length === b.length && a.every((item, i) => { const other = b[i]; return !!other && item.text === other.text && sameVersion(item.version, other.version) })

export const SHARDS = 64

/** FNV-1a do caminho, para espalhar as notas pelas fatias. */
export function shardOf(path: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < path.length; i++) { hash ^= path.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0 }
  return `base-${(hash % SHARDS).toString(16).padStart(2, "0")}`
}

export const isNotePath = (path: string) => /\.md$/i.test(path)

const isVersion = (value: unknown): value is VersionVector => !!value && typeof value === "object" && !Array.isArray(value) && Object.values(value).every(count => Number.isSafeInteger(count) && (count as number) > 0)

function parseShard(text: string | null): Map<string, BaseEntry[]> {
  const shard = new Map<string, BaseEntry[]>()
  if (!text) return shard
  try {
    const data = JSON.parse(text) as unknown
    if (!data || typeof data !== "object" || Array.isArray(data)) return shard
    for (const [path, list] of Object.entries(data as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      const entries = list.filter((item): item is { v: VersionVector; t: string } => !!item && typeof item === "object" && isVersion(item.v) && typeof item.t === "string").map(item => ({ version: item.v, text: item.t }))
      if (entries.length) shard.set(path, entries.slice(-MAX_ENTRIES))
    }
  } catch {
    // Fatia estragada: as notas dela só perdem a base, e voltam a ter na próxima vez que os aparelhos se falarem.
  }
  return shard
}

const serializeShard = (shard: Map<string, BaseEntry[]>) => JSON.stringify(Object.fromEntries([...shard].map(([path, entries]) => [path, entries.map(entry => ({ v: entry.version, t: entry.text }))])))

/** As bases guardadas pelo `loadState`/`saveState` da casca (o mesmo lugar do índice). */
export function stateBaseStore(load: (name: string) => Promise<string | null>, save: (name: string, text: string) => Promise<void>): BaseStore {
  const shards = new Map<string, Promise<Map<string, BaseEntry[]>>>()
  const dirty = new Set<string>()
  const shard = (path: string) => {
    const name = shardOf(path)
    let found = shards.get(name)
    if (!found) {
      found = load(name).then(parseShard, () => new Map<string, BaseEntry[]>())
      shards.set(name, found)
    }
    return { name, data: found }
  }
  return {
    async get(path) { return (await shard(path).data).get(path) ?? [] },
    async add(path, entry) {
      const { name, data } = shard(path)
      const map = await data, before = map.get(path) ?? [], after = withEntry(before, entry)
      if (sameEntries(before, after)) return
      map.set(path, after)
      dirty.add(name)
    },
    async delete(path) {
      const { name, data } = shard(path)
      if ((await data).delete(path)) dirty.add(name)
    },
    async flush() {
      const names = [...dirty]
      dirty.clear()
      for (const name of names) {
        const map = await shards.get(name)!
        try { await save(name, serializeShard(map)) } catch (error) { dirty.add(name); throw error }
      }
    },
  }
}

/** Bases na memória (testes). `latest` = o texto mais novo de cada nota. */
export function memoryBaseStore(): BaseStore & { latest(path: string): string | undefined } {
  const texts = new Map<string, BaseEntry[]>()
  return {
    latest: path => texts.get(path)?.at(-1)?.text,
    async get(path) { return texts.get(path) ?? [] },
    async add(path, entry) { texts.set(path, withEntry(texts.get(path) ?? [], entry)) },
    async delete(path) { texts.delete(path) },
    async flush() { /* nada a gravar */ },
  }
}
