import { caminhoDoAuxiliar, idDoAuxiliar, idValido, type DocumentoSalvo } from "@runas/tome"
import { isTomeAuxPath } from "./sync/paths"

/**
 * Capítulos abertos no Runas-Tome (ADR 0041, fase 5). Um capítulo é um par: o `.md` (o texto, que o Obsidian lê) e o
 * auxiliar em `.runas/tome/<id>.json` (a formatação), ligado pela propriedade `tome`. O Tome monta e desmonta o par;
 * aqui fica só o que o Codex faz com os arquivos: quais notas abrem no Tome, ler o par e gravá-lo pelo cofre.
 */

/** A pasta do módulo Livros: todo `.md` dela abre no Tome, mesmo antes de ganhar a propriedade `tome`. */
export const BOOKS_FOLDER = "Livros/"

type Version = { path: string; size: number; mtime: number }

/** O que o capítulo precisa da nota indexada (`IndexedNote` serve). */
export type ChapterNote = { path: string; text: string; meta?: { frontmatter: { data: Record<string, unknown> | null } | null } }

/**
 * O Tome lê e escreve o `.md` com `\n`. Um arquivo com `\r\n` (gravado no Windows, ou com o git do Windows) vai para o
 * editor com `\n` e volta ao disco com `\r\n`: sem isso, o Tome não acha a propriedade `tome` dele.
 */
export const toLf = (md: string) => md.replace(/\r\n/g, "\n")
const usesCrlf = (md: string) => md.includes("\r\n")

/** O id do auxiliar pela propriedade `tome`, ou `null` se não há um válido. */
export function tomeIdOf(note: ChapterNote): string | null {
  // O índice já leu o frontmatter: só quem tem a propriedade passa pela leitura do Tome.
  if (note.meta && !(note.meta.frontmatter?.data && "tome" in note.meta.frontmatter.data)) return null
  const id = idDoAuxiliar(toLf(note.text))
  return id && idValido(id) ? id : null
}

/** Abre no Tome: um `.md` de `Livros/` ou qualquer `.md` com a propriedade `tome`. */
export function isTomeChapter(note: ChapterNote): boolean {
  if (!/\.md$/i.test(note.path)) return false
  return note.path.startsWith(BOOKS_FOLDER) || tomeIdOf(note) !== null
}

/**
 * Se outro `.md` do cofre já usa o id. Uma cópia do capítulo feita fora do Tome leva a propriedade junto; ao salvar,
 * o Tome dá à cópia um id só dela, para as duas não gravarem o mesmo auxiliar.
 */
export function tomeIdUsedByOther(notes: Iterable<ChapterNote>, id: string, path: string): boolean {
  for (const note of notes) if (note.path !== path && tomeIdOf(note) === id) return true
  return false
}

/** O par aberto (ou salvo por último) e as versões com que ele foi lido. */
export type TomeChapter = {
  path: string
  /** O `.md` como está no disco (aberto ou salvo); ao salvar, o cofre ainda precisa ter este texto. */
  md: string
  /** O texto do auxiliar, ou `null` se o capítulo ainda não tem um (abre como texto puro). */
  aux: string | null
  /** Onde está o auxiliar (pelo id do `.md`), mesmo que ele ainda não exista. */
  auxPath: string | null
  /** A versão do auxiliar lida; `null` quando ele não existe (gravar só cria). */
  auxEntry: Version | null
}

/** O cofre como o Tome o usa: a nota pelo índice e as gravações do `useVault()` (AGENTS.md, regra 3). */
export interface TomeChapterVault {
  noteText(path: string): string | undefined
  save(path: string, content: string): Promise<void>
  readTomeAux(path: string): Promise<{ text: string; entry: Version } | null>
  writeTomeAux(path: string, content: string, expected: Version | null): Promise<Version>
}

/** O par que vai para as props do Tome: o `.md` com `\n`. */
export const editorPair = (chapter: TomeChapter) => ({ md: toLf(chapter.md), aux: chapter.aux })

/** Lê o par: o `.md` do índice e, se a propriedade `tome` aponta um, o auxiliar. */
export async function openTomeChapter(vault: Pick<TomeChapterVault, "noteText" | "readTomeAux">, path: string): Promise<TomeChapter> {
  const md = vault.noteText(path)
  if (md === undefined) throw new Error(`“${path}” não está no cofre.`)
  const id = tomeIdOf({ path, text: md })
  if (!id) return { path, md, aux: null, auxPath: null, auxEntry: null }
  const auxPath = caminhoDoAuxiliar(id)
  const found = await vault.readTomeAux(auxPath)
  return { path, md, aux: found?.text ?? null, auxPath, auxEntry: found?.entry ?? null }
}

/**
 * Grava o par que o Tome entregou: primeiro o `.md` (o texto, que importa mais), depois o auxiliar no caminho dele,
 * com a versão lida. Se o `.md` mudou fora do Tome desde que abriu, não grava nada. Devolve o par salvo, que a tela
 * devolve ao Tome sem reabrir o editor.
 */
export async function saveTomeChapter(vault: TomeChapterVault, chapter: TomeChapter, saved: DocumentoSalvo): Promise<TomeChapter> {
  const { id, caminhoDoAuxiliar: auxPath } = saved
  if (!id || !auxPath) throw new Error("O Tome não entregou o auxiliar do capítulo.")
  if (!isTomeAuxPath(auxPath) || auxPath !== caminhoDoAuxiliar(id)) throw new Error(`Caminho inválido para o auxiliar do Tome: ${auxPath}`)
  if (tomeIdOf({ path: chapter.path, text: saved.md }) !== id) throw new Error("O capítulo salvo não aponta o próprio auxiliar.")
  const current = vault.noteText(chapter.path)
  if (current === undefined) throw new Error(`“${chapter.path}” saiu do cofre enquanto estava aberto no Tome.`)
  if (current !== chapter.md) throw new Error(`“${chapter.path}” mudou fora do Tome desde que foi aberto. Abra o capítulo de novo para não perder o que mudou.`)
  // O Tome entrega com `\n`; um arquivo que era `\r\n` continua `\r\n`.
  const md = usesCrlf(chapter.md) ? toLf(saved.md).replace(/\n/g, "\r\n") : saved.md
  if (md !== current) await vault.save(chapter.path, md)
  // Mesmo id: grava sobre a versão lida (ou cria, se ainda não havia). Id novo (capítulo novo ou cópia): só cria.
  const expected = auxPath === chapter.auxPath ? chapter.auxEntry : null
  let auxEntry: Version
  try {
    auxEntry = expected && saved.aux === chapter.aux ? expected : await vault.writeTomeAux(auxPath, saved.aux, expected)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`O texto foi salvo, mas a formatação não: ${reason} Abra o capítulo de novo antes de continuar.`)
  }
  return { path: chapter.path, md, aux: saved.aux, auxPath, auxEntry }
}
