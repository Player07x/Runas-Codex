import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { BookOpen } from "lucide-react"
import { TomeApp, VERSAO, type DocumentoSalvo } from "@runas/tome"
import "@runas/tome/estilo.css"
import { ListRow, Notice, PageHeader } from "../components/kit/Layout"
import { useToast } from "../components/ui"
import { noteName } from "../core/text"
import { isTomeChapter, openTomeChapter, saveTomeChapter, tomeIdUsedByOther, type TomeChapter, type TomeChapterVault } from "../core/tome-chapters"
import { tomeRoute, vaultRoute } from "../lib/vault-notes"
import { useOptionalVault, type VaultState } from "../platform/VaultProvider"

/** O cofre do `useVault()` como o capítulo usa: a nota pelo índice e as gravações que avisam a sincronização. */
export function tomeVaultOf(vault: VaultState): TomeChapterVault | null {
  const { index, readTomeAux, writeTomeAux } = vault
  if (!index || !readTomeAux || !writeTomeAux) return null
  return { noteText: (path) => index.note(path)?.text, save: vault.save, readTomeAux, writeTomeAux }
}

/**
 * Runas-Tome no Codex (ADR 0041), ainda em prévia: sem caminho, a lista dos capítulos que abrem no Tome (todo `.md` de
 * `Livros/` e os que têm a propriedade `tome`); com um, o capítulo aberto direto nas páginas, gravado como par.
 */
export function TomeScreen({ path }: { path?: string }) {
  const vault = useOptionalVault()
  return <div className="page">{path ? <TomeChapterView path={path} vault={vault} /> : <TomeChapterList vault={vault} />}</div>
}

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/"))) || "Raiz do cofre"

function TomeChapterList({ vault }: { vault: VaultState | null }) {
  const index = vault?.index, version = vault?.version
  // `version` muda a cada gravação no índice: um capítulo novo entra na lista.
  const chapters = useMemo(() => (index?.allNotes() ?? []).filter(isTomeChapter).sort((a, b) => a.path.localeCompare(b.path, "pt-BR")), [index, version])
  return (
    <>
      <PageHeader eyebrow="Prévia" title="Runas-Tome" meta={<>Editor instalado: versão <span data-tome-versao="">{VERSAO}</span></>} />
      <Notice title="Em construção">
        O editor novo dos livros, direto nas páginas. Os capítulos continuam abrindo também em Livros; os links do cofre
        dentro do editor chegam nas próximas versões.
      </Notice>
      {!index ? (
        <>
          <Notice tone="warn" title="Nenhum cofre aberto">Abra um cofre para editar os capítulos no Tome.</Notice>
          <TomeApp anfitriao="codex" />
        </>
      ) : chapters.length ? (
        <nav aria-label="Capítulos do Tome">
          {chapters.map((note) => (
            <ListRow key={note.path} href={`#${tomeRoute(note.path)}`} media={<BookOpen size={18} aria-hidden="true" />} title={note.name} meta={folderOf(note.path)} />
          ))}
        </nav>
      ) : (
        <Notice title="Nenhum capítulo">As notas da pasta Livros e as que têm a propriedade “tome” aparecem aqui.</Notice>
      )}
    </>
  )
}

/** O par nas props do Tome: o aberto ou, durante e depois de um salvamento, o que ele entregou ao `aoSalvar`. */
type Pair = { md: string; aux: string | null }
type Loaded = { status: "carregando" } | { status: "erro"; message: string } | { status: "pronto"; documento: Pair }

function TomeChapterView({ path, vault }: { path: string; vault: VaultState | null }) {
  const toast = useToast()
  const [loaded, setLoaded] = useState<Loaded>({ status: "carregando" })
  // O par salvo por último: a próxima gravação confere que o `.md` não mudou fora do Tome desde então.
  const chapterRef = useRef<TomeChapter | null>(null)
  const tome = vault ? tomeVaultOf(vault) : null
  const tomeRef = useRef(tome)
  tomeRef.current = tome
  const index = vault?.index ?? null
  const note = index?.note(path)
  const eligible = note ? isTomeChapter(note) : false

  // Abre o par só ao trocar de capítulo ou de cofre: o que o próprio Tome grava não reabre o editor.
  useEffect(() => {
    chapterRef.current = null
    setLoaded({ status: "carregando" })
    if (!index || !eligible) return
    // Sem a gravação do Tome na plataforma (preload antigo), o capítulo abre só com o `.md`.
    const reader = tomeRef.current ?? { noteText: (p: string) => index.note(p)?.text, readTomeAux: async () => null }
    let current = true
    openTomeChapter(reader, path).then(
      (chapter) => { if (current) { chapterRef.current = chapter; setLoaded({ status: "pronto", documento: { md: chapter.md, aux: chapter.aux } }) } },
      (error: unknown) => { if (current) setLoaded({ status: "erro", message: error instanceof Error ? error.message : String(error) }) },
    )
    return () => { current = false }
  }, [path, index, eligible])

  const aoSalvar = useCallback(async (saved: DocumentoSalvo) => {
    const writer = tomeRef.current, chapter = chapterRef.current
    // O par vai para as props já agora, igual ao que o Tome entregou: gravar o `.md` atualiza o índice e desenha a tela
    // de novo no meio do salvamento, e o par antigo nas props faria o Tome reabrir o editor (perdendo cursor,
    // histórico e o que foi digitado). Se a gravação falhar, o par aberto volta, como o Tome também faz.
    setLoaded({ status: "pronto", documento: { md: saved.md, aux: saved.aux } })
    try {
      if (!writer || !chapter) throw new Error("O capítulo não está aberto para gravar.")
      chapterRef.current = await saveTomeChapter(writer, chapter, saved)
    } catch (error) {
      if (chapter && chapterRef.current === chapter) setLoaded({ status: "pronto", documento: { md: chapter.md, aux: chapter.aux } })
      // O Tome só diz “não foi possível salvar”; o motivo vem no aviso do Codex.
      toast.error(error)
      throw error
    }
  }, [toast])

  const idDeOutro = useCallback((id: string) => tomeIdUsedByOther(index?.allNotes() ?? [], id, path), [index, path])
  const name = noteName(path)
  const readOnly = Boolean(vault?.info?.readOnly)

  if (!index) return <><PageHeader eyebrow="Runas-Tome" title={name} /><Notice tone="warn" title="Nenhum cofre aberto">Abra um cofre para editar este capítulo.</Notice></>
  if (!note) return <><PageHeader eyebrow="Runas-Tome" title={name} /><Notice tone="warn" title="Capítulo não encontrado" actions={<a className="btn" href="#/tome">Ver os capítulos</a>}>“{path}” não está no cofre.</Notice></>
  if (!eligible) return <><PageHeader eyebrow="Runas-Tome" title={name} /><Notice title="Esta nota não é um capítulo" actions={<a className="btn" href={`#${vaultRoute(path)}`}>Abrir em Notas</a>}>Abrem no Tome as notas da pasta Livros e as que têm a propriedade “tome”.</Notice></>

  return (
    <>
      <PageHeader eyebrow="Runas-Tome · prévia" title={name} meta={folderOf(path)} primary={<a className="btn ghost" href={`#${vaultRoute(path)}`}>Abrir em Notas</a>} />
      {readOnly && <Notice tone="warn" title="Somente leitura">Libere a gravação em Configurações › Cofre para salvar o capítulo.</Notice>}
      {!readOnly && !tome && <Notice tone="warn" title="Sem gravação do Tome">Esta versão do app abre o capítulo, mas não grava a formatação dele. Atualize o app.</Notice>}
      {loaded.status === "carregando" && <p role="status">Abrindo o capítulo…</p>}
      {loaded.status === "erro" && <Notice tone="danger" title="Não deu para abrir o capítulo">{loaded.message}</Notice>}
      {loaded.status === "pronto" && (
        <TomeApp
          key={path}
          anfitriao="codex"
          documento={loaded.documento}
          aoSalvar={tome && !readOnly ? aoSalvar : undefined}
          idDeOutro={idDeOutro}
        />
      )}
    </>
  )
}
