import { strToU8 } from "fflate"
import { parseNote } from "../parse"
import { nameProblem } from "../names"
import { basename, extname, foldName } from "../text"
import { VaultIndex } from "../vault-index"
import { parseWorldManifest, worldFolderName } from "../../vtt/shared/world"
import { isTomeTransferPath, managedHiddenPath, managedWorldPath, transferPath, transferSize, validateTransferPaths, type TransferArchive, type TransferFile } from "./archive"

export interface TransferEntry { path: string; size: number; mtime: number }
export type ImportStrategy = "merge" | "replace" | "duplicate"
export interface TransferWrite extends TransferFile { expected: TransferEntry | null }
export interface ImportPlan {
  writes: TransferWrite[]; skipped: string[]; conflicts: string[]; replacements: TransferEntry[]
  /** Na cópia: para onde foi cada pasta (ou mesa) do pacote. */
  copies?: Record<string, string>
}
/** Importar como cópia com nome escolhido (U53): a pasta (ou mesa) `root` do pacote vira `name`. */
export interface CopyName { root: string; name: string }

export function decodeTransferText(bytes: Uint8Array): string {
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) }
  catch { throw new Error("Há um arquivo de texto que não está em UTF-8. Converta-o antes de importar.") }
}
const isText = (path: string) => /\.(md|canvas|base|json|css|txt|ics|csv|html|rtf)$/i.test(path)
function mentionsPath(text: string, path: string): boolean {
  if (!text.includes(path)) return false
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  // Valores completos em propriedades/JSON e destinos de links; um sufixo não é outro anexo.
  return new RegExp(String.raw`(?:^|["'\[(:=]\s*)${escaped}(?=\s*(?:["'\])},|#\r\n]|$))`, "m").test(text)
}
/** Biblioteca das mesas (U13): pasta reservada da área das mesas, sem manifesto; viaja com o cofre sem virar mesa. */
const LIBRARY = ".runas/mesas/biblioteca/"
const isLibrary = (path: string) => path.startsWith(LIBRARY)
const worldRoot = (path: string) => managedWorldPath(path) && !isLibrary(path) ? path.split("/").slice(0, 3).join("/") : null
/** Um item repetido da biblioteca ganha outro nome; as imagens (por hash) são as mesmas e ficam onde estão. */
function freeLibraryFile(path: string, taken: readonly string[]): string {
  if (!path.endsWith(".json") || !taken.some(name => foldName(name) === foldName(path))) return path
  for (let i = 2; ; i++) {
    const next = path.replace(/\.json$/, ` ${i}.json`)
    if (!taken.some(name => foldName(name) === foldName(next))) return next
  }
}
function cleanTitle(title: string): string {
  return title.replace(/[[\]#^|\\/:*?"<>\u0000-\u001f]/g, "-").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 60).replace(/[.\s]+$/, "") || "Cofre"
}
function freeFolder(base: string, existing: Iterable<string>): string {
  const taken = [...existing].map(foldName)
  for (let i = 0; ; i++) {
    const path = base + (i ? ` ${i + 1}` : ""), key = foldName(path)
    if (!taken.some(name => name === key || name.startsWith(key + "/") || key.startsWith(name + "/"))) return path
  }
}

/** O auxiliar do Tome que a nota aponta pela propriedade `tome` (ADR 0041), ou `null`. */
function tomeAuxOf(data: Record<string, unknown> | null | undefined): string | null {
  const id = data?.tome
  const path = typeof id === "string" ? `.runas/tome/${id}.json` : null
  return path && isTomeTransferPath(path) ? path : null
}
/** A linha `tome:` do frontmatter de um capítulo copiado passa a apontar o auxiliar novo. */
function renameTomeAux(text: string, ids: ReadonlyMap<string, string>): string {
  const head = /^\ufeff?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(text)
  if (!head) return text
  const front = head[0].replace(/^(tome:[ \t]*)(["']?)([A-Za-z0-9_-]{1,64})\2([ \t]*\r?)$/m, (line, key: string, quote: string, id: string, end: string) => {
    const next = ids.get(id)
    return next ? key + quote + next + quote + end : line
  })
  return front + text.slice(head[0].length)
}

/** Notas ligadas são opcionais; anexos de links resolvidos sempre acompanham a seleção. */
export function selectTransferPaths(index: VaultIndex, entries: TransferEntry[], selected: string[], linkedNotes: boolean, includeWorlds: boolean, worldRoots: ReadonlyMap<string, string> = new Map()): string[] {
  const wanted = new Set<string>()
  const pending: string[] = []
  const attachments = entries.filter(entry => !/\.md$/i.test(entry.path) && !managedHiddenPath(entry.path))
  const present = new Set(entries.map(entry => entry.path))
  const include = (path: string) => { if (!wanted.has(path)) pending.push(path) }
  for (const entry of entries) if (selected.some(path => !path || entry.path === path || entry.path.startsWith(path + "/"))) include(entry.path)
  if (includeWorlds) for (const entry of entries) if (managedWorldPath(entry.path)) include(entry.path)
  while (pending.length) {
    const path = pending.pop()!
    if (wanted.has(path)) continue
    wanted.add(path)
    const note = index.note(path)
    if (!note) continue
    // A formatação do capítulo no Tome (ADR 0041) vai sempre junto com a nota.
    const aux = tomeAuxOf(note.meta.frontmatter?.data)
    if (aux && present.has(aux)) include(aux)
    if (linkedNotes && path.startsWith("Campanhas/")) {
      // Eventos podem apontar à sessão sem a sessão ter ainda um link de volta.
      for (const backlink of index.backlinks(path)) if (backlink.from.startsWith("Agenda/")) include(backlink.from)
      const id = note.meta.frontmatter?.data?.mesa
      const root = typeof id === "string" ? worldRoots.get(id) : null
      if (root) for (const entry of entries) if (entry.path.startsWith(root + "/")) include(entry.path)
    }
    for (const link of note.meta.links) {
      const dest = index.resolve(link, path).dest
      if (dest && (linkedNotes || !index.note(dest))) include(dest)
    }
    // Caminhos de imagens em propriedades e blocos desenhados também precisam viajar com a nota.
    for (const entry of attachments) {
      const name = basename(entry.path)
      if (mentionsPath(note.text, entry.path) || mentionsPath(note.text, name) && index.resolve({ kind: "wiki", embed: true, target: name, raw: "", start: 0, end: 0, inFrontmatter: false }, path).dest === entry.path) include(entry.path)
    }
  }
  return [...wanted].sort((a, b) => a.localeCompare(b, "pt-BR"))
}

function canonicalDestination(path: string, byName: Map<string, TransferEntry>, folders: Map<string, string>): string {
  const present = byName.get(foldName(path))
  if (present) return present.path
  const parts = path.split("/")
  for (let i = 1; i < parts.length; i++) {
    const parent = parts.slice(0, i).join("/")
    if (byName.has(foldName(parent))) throw new Error(`Um arquivo existente ocupa a pasta necessária: ${parent}`)
    const actual = folders.get(foldName(parent))
    if (actual) parts.splice(0, i, ...actual.split("/"))
  }
  if (folders.has(foldName(path))) throw new Error(`Uma pasta existente ocupa o lugar do arquivo: ${path}`)
  return parts.join("/")
}

function validateWorlds(files: TransferFile[]): void {
  const roots = new Set(files.flatMap(file => worldRoot(file.path) ? [worldRoot(file.path)!] : []))
  for (const root of roots) {
    const manifest = files.find(file => file.path === root + "/mesa.json")
    if (!manifest) throw new Error(`A seleção da mesa está incompleta: falta ${root}/mesa.json.`)
    parseWorldManifest(JSON.parse(decodeTransferText(manifest.bytes).replace(/^\ufeff/, "")))
  }
}

/** Em Wikis/, Campanhas/ e Livros/, a nota com o nome da pasta (página inicial da wiki, nota da campanha) acompanha o novo nome. */
function folderNote(path: string, group: string, target: string): string {
  const name = basename(group)
  return path === `${group}/${name}.md` ? `${target}/${basename(target)}.md` : target + "/" + path.slice(group.length + 1)
}

function duplicateFiles(archive: TransferArchive, existing: TransferEntry[], newId: () => string, copy?: CopyName): { files: TransferFile[]; copies: Record<string, string> } {
  const taken = existing.map(entry => entry.path), groups = new Map<string, string>(), paths = new Map<string, string>(), ids = new Map<string, string>(), titles = new Map<string, string>(), tomeIds = new Map<string, string>()
  if (copy) {
    const problem = nameProblem(copy.name)
    if (problem) throw new Error(`Nome da cópia: ${problem}`)
  }
  for (const file of archive.files) {
    // O auxiliar do Tome ganha outro id: a cópia do capítulo não divide a formatação com o original.
    if (isTomeTransferPath(file.path)) {
      const id = newId(), path = `.runas/tome/${id}.json`
      tomeIds.set(file.path.slice(".runas/tome/".length, -".json".length), id)
      paths.set(file.path, transferPath(path)); taken.push(path)
      continue
    }
    if (isLibrary(file.path)) {
      const path = freeLibraryFile(file.path, taken)
      paths.set(file.path, path); taken.push(path)
      continue
    }
    const parts = file.path.split("/"), root = worldRoot(file.path)
    let group: string, target: string
    if (root) {
      group = root
      if (!groups.has(group)) {
        const manifest = archive.files.find(item => item.path === root + "/mesa.json")!
        const world = parseWorldManifest(JSON.parse(decodeTransferText(manifest.bytes).replace(/^\ufeff/, "")))
        const id = newId(), title = copy?.root === root ? copy.name : world.title + " (cópia)"
        ids.set(world.id, id)
        groups.set(group, freeFolder(".runas/mesas/" + worldFolderName(title, id), taken))
        if (copy?.root === root) titles.set(root + "/mesa.json", title)
      }
      target = groups.get(group)!
    } else if (copy && file.path.startsWith(copy.root + "/")) {
      group = copy.root
      target = groups.get(group) ?? freeFolder((group.includes("/") ? group.slice(0, group.lastIndexOf("/") + 1) : "") + copy.name, taken)
    } else if (["Wikis", "Campanhas", "Livros"].includes(parts[0]!) && parts.length > 2) {
      group = parts.slice(0, 2).join("/")
      target = groups.get(group) ?? freeFolder(group + " (importado)", taken)
    } else {
      group = parts.length > 1 && ["Notas", "Agenda", "Mesas", "Anexos", "Templates", "Modelos"].includes(parts[0]!) ? parts[0]! : ""
      target = groups.get(group) ?? freeFolder((group ? group + "/" : "") + "Importado - " + cleanTitle(archive.title), taken)
    }
    if (!groups.has(group)) groups.set(group, target)
    const path = /^(Wikis|Campanhas|Livros)\/[^/]+$/.test(group) ? folderNote(file.path, group, target) : target + "/" + file.path.slice(group ? group.length + 1 : 0)
    paths.set(file.path, transferPath(path)); taken.push(path)
  }
  const sourceIndex = new VaultIndex(archive.files.map(file => ({ path: file.path, size: transferSize(file), mtime: 1 })), Object.fromEntries(archive.files.filter(file => extname(file.path) === ".md").map(file => [file.path, decodeTransferText(file.bytes)])))
  function markdown(text: string, from: string): string {
    for (const link of parseNote(text).links.slice().reverse()) {
      const dest = sourceIndex.resolve(link, from).dest, next = dest && paths.get(dest)
      if (!next) continue
      const target = (link.kind === "wiki" ? next.replace(/\.md$/i, "") : next) + (link.subpath ?? "")
      const replacement = link.kind === "wiki" ? `${link.embed ? "!" : ""}[[${target}${link.alias ? `|${link.alias}` : ""}]]` : `${link.embed ? "!" : ""}[${link.alias ?? ""}](<${target}>)`
      text = text.slice(0, link.start) + replacement + text.slice(link.end)
    }
    text = renameTomeAux(text, tomeIds)
    for (const [before, after] of ids) text = text.split(before).join(after)
    return text
  }
  const files = archive.files.map(file => {
    // Binário lido sob demanda (C2) passa adiante sem ser lido: só muda de caminho.
    if (file.load) return { ...file, path: paths.get(file.path)! }
    let bytes = file.bytes
    if (isText(file.path)) {
      let body = decodeTransferText(bytes)
      if (extname(file.path) === ".md") body = markdown(body, file.path)
      else if ([".json", ".canvas", ".base"].includes(extname(file.path))) {
        // JSON de quadros e mesas guarda caminhos/IDs como valores; não altera nomes de campos ou código.
        const bom = body.startsWith("\ufeff") ? "\ufeff" : ""
        const rewrite = (value: unknown): unknown => {
          if (typeof value === "string") return paths.get(value) ?? ids.get(value) ?? value
          if (Array.isArray(value)) return value.map(rewrite)
          if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewrite(item)]))
          return value
        }
        try {
          const value = rewrite(JSON.parse(body.replace(/^\ufeff/, "")))
          const title = titles.get(file.path)
          if (title && value && typeof value === "object" && !Array.isArray(value)) (value as Record<string, unknown>).title = title
          body = bom + JSON.stringify(value, null, 2) + "\n"
        }
        catch { if (extname(file.path) !== ".base") throw new Error(`JSON inválido no pacote: ${file.path}`) }
      }
      bytes = strToU8(body)
    }
    return { path: paths.get(file.path)!, bytes }
  })
  return { files, copies: Object.fromEntries(groups) }
}

/** A prévia fixa a versão dos arquivos existentes. O executor precisa usar exatamente essa versão para gravar. */
export function buildImportPlan(archive: TransferArchive, existing: TransferEntry[], strategy: ImportStrategy, newId: () => string = () => crypto.randomUUID(), copy?: CopyName): ImportPlan {
  validateTransferPaths(archive.files)
  validateWorlds(archive.files)
  const copied = strategy === "duplicate" ? duplicateFiles(archive, existing, newId, copy) : null
  const files = copied ? copied.files : archive.files
  const byName = new Map(existing.map(entry => [foldName(entry.path), entry]))
  const folders = new Map<string, string>()
  for (const entry of existing) {
    const parts = entry.path.split("/")
    for (let i = 1; i < parts.length; i++) { const folder = parts.slice(0, i).join("/"); folders.set(foldName(folder), folder) }
  }
  const occupiedWorlds = new Set(existing.flatMap(entry => worldRoot(entry.path) ? [foldName(worldRoot(entry.path)!)] : []))
  const writes: TransferWrite[] = [], skipped: string[] = [], conflicts: string[] = [], replacements: TransferEntry[] = []
  for (const file of files) {
    const path = canonicalDestination(file.path, byName, folders), current = byName.get(foldName(path)), root = worldRoot(path)
    const conflict = Boolean(current || root && occupiedWorlds.has(foldName(root)))
    if (conflict) conflicts.push(file.path)
    if (conflict && strategy === "merge") { skipped.push(file.path); continue }
    if (/\.(md|canvas|base)$/i.test(path)) decodeTransferText(file.bytes)
    if (current) replacements.push({ ...current })
    writes.push({ ...file, path, expected: current ? { ...current } : null })
  }
  // O manifesto só aparece depois dos dados da mesa. Uma falha não publica uma mesa nova incompleta.
  writes.sort((a, b) => Number(a.path.endsWith("/mesa.json")) - Number(b.path.endsWith("/mesa.json")))
  return { writes, skipped, conflicts, replacements, ...(copied ? { copies: copied.copies } : {}) }
}

export function sameTransferVersion(current: TransferEntry | undefined, expected: TransferEntry | null): boolean {
  return expected === null ? !current : Boolean(current && current.size === expected.size && Math.abs(current.mtime - expected.mtime) < 2)
}
