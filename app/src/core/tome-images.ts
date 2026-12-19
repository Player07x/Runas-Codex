import { dimensoesDaImagem, tipoDaImagem, type RecursoImagem } from "@runas/tome"
import { imageExtension, pastedImageName } from "./attachments"
import { parseNote, type LinkRef } from "./parse"
import { extname } from "./text"
import type { VaultIndex } from "./vault-index"

/**
 * As imagens do cofre no Runas-Tome (0.9). O editor mede cada imagem ao paginar, sem esperar: por isso o capítulo
 * só abre depois que as imagens que ele usa foram lidas, cada uma numa URL Blob com a largura e a altura do arquivo.
 * As formas do Tome vão embutidas no texto (`data:`) e não passam por aqui.
 */

type Index = Pick<VaultIndex, "resolve">

/** `http:`, `data:`, `blob:` e outros endereços que não são caminhos do cofre. */
const EXTERNAL = /^[a-z][a-z0-9+.-]*:/i

const isImage = (path: string) => tipoDaImagem(path) !== undefined

/**
 * O arquivo do cofre de uma imagem do texto: `src` vem como o Tome leu do `.md` (o alvo de `![[…]]` ou de
 * `![](…)`), resolvido a partir do capítulo como o Obsidian faz. Null se não é uma imagem do cofre.
 */
export function tomeImagePath(index: Index, src: string, from: string): string | null {
  let target = src.trim()
  if (!target || EXTERNAL.test(target)) return null
  try { target = decodeURI(target) } catch { /* fica como veio */ }
  target = target.split("|")[0]!.split("#")[0]!.trim()
  if (!target) return null
  for (const kind of ["wiki", "markdown"] as const) {
    const link: LinkRef = { kind, embed: true, target, start: 0, end: 0, raw: src, inFrontmatter: false }
    const dest = index.resolve(link, from).dest
    if (dest && dest !== from && isImage(dest)) return dest
  }
  return null
}

/** As imagens do cofre que o capítulo embute, sem repetir. */
export function chapterImagePaths(index: Index, md: string, from: string): string[] {
  const found = new Set<string>()
  for (const link of parseNote(md).links) {
    if (!link.embed || !link.target || EXTERNAL.test(link.target)) continue
    const dest = index.resolve(link, from).dest
    if (dest && dest !== from && isImage(dest)) found.add(dest)
  }
  return [...found]
}

/**
 * O nome do anexo de uma imagem inserida no Tome: o do arquivo escolhido ou arrastado; uma imagem colada (que chega
 * sem nome ou como `image.png`) ganha o nome de imagem colada do Obsidian, como nas notas.
 */
export function tomeImageFileName(name: string, type: string, now: Date): string {
  const clean = name.trim()
  const extension = imageExtension(type) ?? (extname(clean) || ".png")
  if (!clean || !extname(clean) || /^image\.[a-z0-9]+$/i.test(clean)) return pastedImageName(now, extension)
  return clean
}

/** Cria e solta as URLs das imagens; nos testes, URLs falsas. */
export interface ImageUrls {
  create(bytes: Uint8Array, type: string): string
  revoke(url: string): void
}

const blobUrls: ImageUrls = {
  create: (bytes, type) => URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type })),
  revoke: (url) => URL.revokeObjectURL(url),
}

/** As imagens já lidas de um capítulo aberto no Tome. */
export interface TomeImages {
  /** O `resolverImagem` do Tome. */
  resolve(src: string): RecursoImagem | undefined
  /** Uma imagem que acabou de entrar no cofre (inserida no editor). */
  add(path: string, bytes: Uint8Array): void
  /** O caminho de uma imagem já lida com estes mesmos bytes: inserir a mesma imagem de novo não cria outro anexo. */
  sameAs(bytes: Uint8Array): string | undefined
  /** Solta as URLs (ao fechar o capítulo). */
  dispose(): void
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * Lê as imagens que o capítulo embute. Uma imagem que não abre (apagada, sem permissão) fica de fora: o Tome mostra
 * o lugar dela vazio, e o resto do capítulo abre normalmente.
 */
export async function loadTomeImages(
  index: Index,
  md: string,
  from: string,
  readBinary: (path: string) => Promise<Uint8Array>,
  urls: ImageUrls = blobUrls,
): Promise<TomeImages> {
  const loaded = new Map<string, { recurso: RecursoImagem; bytes: Uint8Array }>()
  let disposed = false
  const add = (path: string, bytes: Uint8Array) => {
    const type = tipoDaImagem(path)
    if (!type || disposed) return
    const previous = loaded.get(path)
    if (previous) urls.revoke(previous.recurso.url)
    const size = dimensoesDaImagem(bytes)
    loaded.set(path, { recurso: { url: urls.create(bytes, type), largura: size?.largura, altura: size?.altura }, bytes })
  }
  await Promise.all(chapterImagePaths(index, md, from).map(async (path) => {
    const bytes = await readBinary(path).catch(() => null)
    if (bytes) add(path, bytes)
  }))
  return {
    resolve(src) {
      const path = tomeImagePath(index, src, from)
      return path ? loaded.get(path)?.recurso : undefined
    },
    add,
    sameAs(bytes) {
      for (const [path, image] of loaded) if (sameBytes(image.bytes, bytes)) return path
      return undefined
    },
    dispose() {
      disposed = true
      for (const image of loaded.values()) urls.revoke(image.recurso.url)
      loaded.clear()
    },
  }
}
