import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react"
import { BookOpen } from "lucide-react"
import { TomeApp, VERSAO, type ControleTome, type DocumentoSalvo, type EstiloDoLivro, type ImagemParaGuardar, type LinkApontado } from "@runas/tome"
import "@runas/tome/estilo.css"
import "./tome-host.css"
import { ListRow, Notice, PageHeader } from "../components/kit/Layout"
import { useToast } from "../components/ui"
import { LinkPreviewCard } from "../components/vault/LinkPreview"
import type { PropertyValue } from "../core/properties"
import { noteName } from "../core/text"
import { chapterSecrets, type ChapterSecret } from "../core/tome-secrets"
import { resolveTomeLink, tomeLinkNames } from "../core/tome-links"
import { TomeInclusions, tomeInclusion } from "../core/tome-book"
import { loadTomeImages, tomeImageFileName, type TomeImages } from "../core/tome-images"
import { editorPair, isTomeChapter, openTomeChapter, saveTomeChapter, tomeIdUsedByOther, type TomeChapter, type TomeChapterVault } from "../core/tome-chapters"
import { isNotesLocked } from "../lib/notes-lock"
import { navigate } from "../lib/router"
import { noteRoute, onFlushRequest, tomeRoute, vaultRoute } from "../lib/vault-notes"
import { useOptionalVault, type VaultState } from "../platform/VaultProvider"
import { TomeWikiPanel } from "./TomeWikiPanel"

/** O Tome não grava sozinho: no Codex, o capítulo é salvo este tempo depois da primeira mudança não salva. */
export const TOME_AUTOSAVE_MS = 3000

/** O cofre do `useVault()` como o capítulo usa: a nota pelo índice e as gravações que avisam a sincronização. */
export function tomeVaultOf(vault: VaultState): TomeChapterVault | null {
  const { index, readTomeAux, writeTomeAux } = vault
  if (!index || !readTomeAux || !writeTomeAux) return null
  return { noteText: (path) => index.note(path)?.text, save: vault.save, readTomeAux, writeTomeAux }
}

/**
 * Runas-Tome no Codex (ADR 0041): sem caminho, a lista dos capítulos que abrem no Tome (todo `.md` de `Livros/` e os
 * que têm a propriedade `tome`); com um, o capítulo aberto direto nas páginas, gravado como par. Os capítulos de um
 * livro abrem no próprio livro (Livros); esta rota fica para os capítulos soltos.
 */
export function TomeScreen({ path }: { path?: string }) {
  const vault = useOptionalVault()
  if (!path) return <div className="page"><TomeChapterList vault={vault} /></div>
  const name = noteName(path)
  const folder = folderOf(path)
  return <div className="page tome-page">
    <TomeChapterEditor key={path} path={path} vault={vault} shell={{
      titulo: <><a href="#/tome">Capítulos</a><span aria-hidden="true">›</span><span>{folder}</span><span aria-hidden="true">›</span><b>{name}</b></>,
      acoes: <a className="btn sm ghost" href={`#${vaultRoute(path)}`}>Abrir em Notas</a>,
    }} />
  </div>
}

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/"))) || "Raiz do cofre"

function TomeChapterList({ vault }: { vault: VaultState | null }) {
  const index = vault?.index, version = vault?.version
  // `version` muda a cada gravação no índice: um capítulo novo entra na lista.
  const chapters = useMemo(() => (index?.allNotes() ?? []).filter(isTomeChapter).sort((a, b) => a.path.localeCompare(b.path, "pt-BR")), [index, version])
  return (
    <>
      <PageHeader eyebrow="Capítulos" title="Runas-Tome" meta={<>Editor instalado: versão <span data-tome-versao="">{VERSAO}</span></>} />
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
type Loaded = { status: "carregando" } | { status: "erro"; message: string } | { status: "pronto"; documento: Pair; imagens?: TomeImages }

/** O que envolve o capítulo na tela do Tome: a trilha da barra do livro, o painel de capítulos e as ações. */
export type TomeShell = {
  titulo: ReactNode
  capitulos?: ReactNode
  acoes?: ReactNode
  capitulo?: { atual: number; total: number }
}
/** Para quem hospeda o capítulo: salvar o que mudou antes de trocar de capítulo ou de tela. */
export type TomeChapterHandle = {
  /** Salva se há mudanças; diz se pode seguir (sem mudanças, gravado, ou somente leitura). */
  salvarSeMudou(): Promise<boolean>
}

/**
 * O capítulo aberto no Tome, gravado como par (`.md` + auxiliar). `livro` abre qualquer nota da estrutura de um livro,
 * mesmo fora de `Livros/` e sem a propriedade `tome`: ela ganha a propriedade ao ser salva no Tome.
 */
/**
 * `estilo`: o Estilo do livro do capítulo (Livros), que o Tome usa por baixo do tema do capítulo; vale ao abrir o
 * capítulo.
 */
export function TomeChapterEditor({ path, vault, shell, livro = false, estilo, ref: handle }: { path: string; vault: VaultState | null; shell: TomeShell; livro?: boolean; estilo?: EstiloDoLivro; ref?: Ref<TomeChapterHandle> }) {
  const toast = useToast()
  const [loaded, setLoaded] = useState<Loaded>({ status: "carregando" })
  // O par salvo por último: a próxima gravação confere que o `.md` não mudou fora do Tome desde então.
  const chapterRef = useRef<TomeChapter | null>(null)
  const tome = vault ? tomeVaultOf(vault) : null
  const tomeRef = useRef(tome)
  tomeRef.current = tome
  const platformRef = useRef(vault?.platform)
  platformRef.current = vault?.platform
  const addAttachmentRef = useRef(vault?.addAttachment)
  addAttachmentRef.current = vault?.addAttachment
  const index = vault?.index ?? null
  const note = index?.note(path)
  const eligible = note ? livro || isTomeChapter(note) : false

  // Abre o par só ao trocar de capítulo ou de cofre: o que o próprio Tome grava não reabre o editor.
  useEffect(() => {
    chapterRef.current = null
    setLoaded({ status: "carregando" })
    if (!index || !eligible) return
    // Sem a gravação do Tome na plataforma (preload antigo), o capítulo abre só com o `.md`.
    const reader = tomeRef.current ?? { noteText: (p: string) => index.note(p)?.text, readTomeAux: async () => null }
    const readBinary = platformRef.current?.readBinary
    let current = true
    let images: TomeImages | undefined
    // O Tome mede as imagens ao paginar, sem esperar: as do capítulo são lidas antes de ele abrir.
    openTomeChapter(reader, path).then(async (chapter) => {
      const documento = editorPair(chapter)
      images = readBinary ? await loadTomeImages(index, documento.md, path, readBinary) : undefined
      if (!current) { images?.dispose(); return }
      chapterRef.current = chapter
      setLoaded({ status: "pronto", documento, imagens: images })
    }).catch((error: unknown) => { if (current) setLoaded({ status: "erro", message: error instanceof Error ? error.message : String(error) }) })
    return () => { current = false; images?.dispose() }
  }, [path, index, eligible])

  // Enquanto o próprio Codex grava o capítulo (salvar, mudar uma propriedade), o `.md` muda no índice antes de o par
  // novo chegar: não é uma mudança de fora.
  const writing = useRef(0)
  const aoSalvar = useCallback(async (saved: DocumentoSalvo) => {
    const writer = tomeRef.current, chapter = chapterRef.current
    writing.current++
    // O par vai para as props já agora, igual ao que o Tome entregou: gravar o `.md` atualiza o índice e desenha a tela
    // de novo no meio do salvamento, e o par antigo nas props faria o Tome reabrir o editor (perdendo cursor,
    // histórico e o que foi digitado). Se a gravação falhar, o par aberto volta, como o Tome também faz.
    setLoaded((old) => ({ status: "pronto", documento: { md: saved.md, aux: saved.aux }, imagens: old.status === "pronto" ? old.imagens : undefined }))
    try {
      if (!writer || !chapter) throw new Error("O capítulo não está aberto para gravar.")
      chapterRef.current = await saveTomeChapter(writer, chapter, saved)
    } catch (error) {
      if (chapter && chapterRef.current === chapter) setLoaded((old) => ({ status: "pronto", documento: editorPair(chapter), imagens: old.status === "pronto" ? old.imagens : undefined }))
      // O Tome só diz “não foi possível salvar”; o motivo vem no aviso do Codex.
      toast.error(error)
      throw error
    } finally {
      writing.current--
    }
  }, [toast])

  const images = loaded.status === "pronto" ? loaded.imagens : undefined
  const resolverImagem = useMemo(() => images && ((src: string) => images.resolve(src)), [images])
  // Imagem inserida no editor (escolhida, colada ou arrastada): vira anexo do cofre, na pasta de anexos das notas, e o
  // texto ganha o link curto (`![[Mapa.png]]`), que o Obsidian também abre. A mesma imagem de novo usa o anexo que já há.
  const guardarImagem = useCallback(async ({ nome, tipo, bytes }: ImagemParaGuardar) => {
    const add = addAttachmentRef.current
    if (!index || !add) return null
    try {
      const same = images?.sameAs(bytes)
      const saved = same ?? await add(tomeImageFileName(nome, tipo, new Date()), bytes, path)
      if (!same) images?.add(saved, bytes)
      return index.linkTarget(saved, path)
    } catch (error) {
      toast.error(error)
      return null
    }
  }, [index, images, path, toast])

  const idDeOutro = useCallback((id: string) => tomeIdUsedByOther(index?.allNotes() ?? [], id, path), [index, path])
  const name = noteName(path)
  const readOnly = Boolean(vault?.info?.readOnly)
  const canSave = Boolean(tome && !readOnly)

  // Links do cofre (Tome 0.10): os nomes da Wiki ficam sublinhados, e o nome ou o `[[link]]` abre a nota. Antes de
  // sair do capítulo, o que mudou é salvo; se não der para salvar, o capítulo fica aberto (o Tome mostra o motivo).
  const control = useRef<ControleTome>(null)
  const dirty = useRef(false)
  const canSaveRef = useRef(canSave)
  canSaveRef.current = canSave
  const version = vault?.version
  // `version` muda a cada gravação no índice: um artigo novo da Wiki passa a ser link.
  useImperativeHandle(handle, () => ({
    async salvarSeMudou() {
      if (!dirty.current || !canSaveRef.current || !control.current) return true
      return control.current.salvar()
    },
  }), [])
  // O Tome tem o botão Salvar, mas no Codex tudo grava sozinho, como as notas: o capítulo é salvo pouco depois da
  // primeira mudança (o Tome avisa de novo a cada mudança depois de salvar), quando a árvore vai mover ou renomear
  // notas, e ao sair do capítulo. Fechar o app com mudanças não salvas pergunta antes.
  const autosave = useRef<number | undefined>(undefined)
  const toastRef = useRef(toast)
  toastRef.current = toast
  const aoMudar = useCallback((sujo: boolean) => {
    dirty.current = sujo
    window.clearTimeout(autosave.current)
    if (sujo && canSaveRef.current) autosave.current = window.setTimeout(() => { if (dirty.current) void control.current?.salvar() }, TOME_AUTOSAVE_MS)
  }, [])
  useEffect(() => onFlushRequest(async () => {
    if (dirty.current && canSaveRef.current && control.current && !(await control.current.salvar())) throw new Error(`O capítulo “${noteName(path)}” não foi salvo.`)
  }), [path])
  useEffect(() => {
    const hold = (event: BeforeUnloadEvent) => {
      if (!dirty.current || !canSaveRef.current) return
      void control.current?.salvar()
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", hold)
    return () => window.removeEventListener("beforeunload", hold)
  }, [])
  // Saiu do capítulo (outra tela, outro capítulo: quem hospeda usa `key={path}`) com mudanças: grava o par como o Tome
  // o deixou. É efeito de layout porque a limpeza dele roda antes de o editor do Tome sair, quando o `documento()`
  // ainda tem o texto (depois, ele devolve null).
  useLayoutEffect(() => () => {
    window.clearTimeout(autosave.current)
    const writer = tomeRef.current, chapter = chapterRef.current
    const saved = dirty.current && canSaveRef.current ? control.current?.documento() : null
    dirty.current = false
    if (!saved || !writer || !chapter) return
    saveTomeChapter(writer, chapter, saved).catch((error: unknown) => toastRef.current.error(error))
  }, [])
  const linkNames = useMemo(() => tomeLinkNames(index?.allNotes() ?? [], path), [index, version, path])
  // As inclusões (`![[Nota]]` sozinho na linha): o texto da nota pelo índice. A função só troca (e o Tome só compõe de
  // novo) quando uma nota que o capítulo mostra muda.
  const inclusions = useRef(new TomeInclusions())
  const resolverInclusao = useMemo(() => index ? inclusions.current.resolver(path, (target) => tomeInclusion(index, path, target, isNotesLocked)) : undefined,
    [index, version, path])
  const openNote = useCallback(async (dest: string) => {
    if (dirty.current && canSaveRef.current && control.current && !(await control.current.salvar())) return
    navigate(noteRoute(dest))
  }, [])
  const linksAutomaticos = useMemo(() => ({
    nomes: linkNames.names,
    abrir: (nome: string) => { const dest = linkNames.pathOf(nome); if (dest) void openNote(dest) },
  }), [linkNames, openNote])
  const linksDoCofre = useMemo(() => ({
    abrir: (alvo: string) => {
      const found = index ? resolveTomeLink(index, alvo, path) : null
      if (found) void openNote(found.path)
      else toast(`“${alvo}” não existe no cofre.`)
    },
  }), [index, path, openNote, toast])

  // A aba Wiki: os segredos vêm do texto aberto (relido ao chegar no painel); mudar uma propriedade salva o capítulo,
  // grava a propriedade no `.md` e reabre o par, porque o Tome guarda o frontmatter de quando abriu.
  const [secrets, setSecrets] = useState<ChapterSecret[]>([])
  const openMd = loaded.status === "pronto" ? loaded.documento.md : null
  useEffect(() => { setSecrets(openMd === null ? [] : chapterSecrets(openMd)) }, [openMd])
  const refreshSecrets = useCallback(() => {
    const md = control.current?.documento()?.md
    if (md !== undefined) setSecrets((old) => { const next = chapterSecrets(md); return JSON.stringify(next) === JSON.stringify(old) ? old : next })
  }, [])
  const setChapterProperty = useCallback(async (key: string, value: PropertyValue | undefined) => {
    if (!vault || !index) return
    if (dirty.current && control.current && !(await control.current.salvar())) throw new Error("Salve o capítulo antes de mudar as propriedades.")
    writing.current++
    try {
      await vault.setProperty(path, key, value)
      const reader = tomeRef.current
      if (!reader) return
      const chapter = await openTomeChapter(reader, path)
      chapterRef.current = chapter
      setLoaded((old) => ({ status: "pronto", documento: editorPair(chapter), imagens: old.status === "pronto" ? old.imagens : undefined }))
    } finally {
      writing.current--
    }
  }, [vault, index, path])

  // O `.md` mudou fora do Tome (renomear uma nota reescreveu um link dele, a sincronização trouxe outra versão): sem
  // mudanças por salvar, o par é reaberto com o texto novo. Com mudanças, fica como está, e salvar avisa do conflito.
  const diskText = note?.text
  const ready = loaded.status === "pronto"
  useEffect(() => {
    const chapter = chapterRef.current, reader = tomeRef.current
    if (!ready || !chapter || !reader || writing.current > 0 || diskText === undefined || diskText === chapter.md || dirty.current) return
    let current = true
    openTomeChapter(reader, path).then((fresh) => {
      if (!current || writing.current > 0 || dirty.current) return
      chapterRef.current = fresh
      setLoaded((old) => ({ status: "pronto", documento: editorPair(fresh), imagens: old.status === "pronto" ? old.imagens : undefined }))
    }).catch((error: unknown) => { if (current) toastRef.current.error(error) })
    return () => { current = false }
  }, [diskText, ready, path])
  const createNote = useCallback((target: string) => toast(`“${target}” não existe no cofre. Crie a nota em Notas.`), [toast])

  // A prévia da nota ao parar o mouse num link, no mesmo cartão de Notas.
  const [hover, setHover] = useState<{ path: string; subpath?: string; rect: LinkApontado["retangulo"] } | null>(null)
  const hoverTimers = useRef<{ show?: number; hide?: number }>({})
  const hideHover = useCallback(() => { window.clearTimeout(hoverTimers.current.show); setHover(null) }, [])
  const scheduleHide = useCallback(() => {
    window.clearTimeout(hoverTimers.current.hide)
    hoverTimers.current.hide = window.setTimeout(() => setHover(null), 250)
  }, [])
  const aoApontarLink = useCallback((link: LinkApontado | null) => {
    window.clearTimeout(hoverTimers.current.show)
    if (!link || !index) { scheduleHide(); return }
    const found = link.automatico ? (linkNames.pathOf(link.alvo) ? { path: linkNames.pathOf(link.alvo)! } : null) : resolveTomeLink(index, link.alvo, path)
    // Notas pessoais com o espaço bloqueado por PIN não aparecem na prévia.
    if (!found || !index.note(found.path) || (found.path.startsWith("Notas/") && isNotesLocked())) { scheduleHide(); return }
    window.clearTimeout(hoverTimers.current.hide)
    hoverTimers.current.show = window.setTimeout(() => setHover({ ...found, rect: link.retangulo }), 450)
  }, [index, linkNames, path, scheduleHide])
  useEffect(() => {
    if (!hover) return
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && hideHover()
    const onScroll = (event: Event) => { if (!(event.target instanceof Node && document.querySelector(".link-preview")?.contains(event.target))) hideHover() }
    window.addEventListener("keydown", onKey)
    window.addEventListener("scroll", onScroll, true)
    window.addEventListener("hashchange", hideHover)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("hashchange", hideHover)
    }
  }, [hover, hideHover])
  useEffect(() => () => { window.clearTimeout(hoverTimers.current.show); window.clearTimeout(hoverTimers.current.hide) }, [])

  if (!index) return <><PageHeader eyebrow="Runas-Tome" title={name} /><Notice tone="warn" title="Nenhum cofre aberto">Abra um cofre para editar este capítulo.</Notice></>
  if (!note) return <><PageHeader eyebrow="Runas-Tome" title={name} /><Notice tone="warn" title="Capítulo não encontrado" actions={<a className="btn" href="#/tome">Ver os capítulos</a>}>“{path}” não está no cofre.</Notice></>
  if (!eligible) return <><PageHeader eyebrow="Runas-Tome" title={name} /><Notice title="Esta nota não é um capítulo" actions={<a className="btn" href={`#${vaultRoute(path)}`}>Abrir em Notas</a>}>Abrem no Tome as notas da pasta Livros e as que têm a propriedade “tome”.</Notice></>

  return (
    <>
      {readOnly && <Notice tone="warn" title="Somente leitura">Libere a gravação em Configurações › Cofre para salvar o capítulo.</Notice>}
      {!readOnly && !tome && <Notice tone="warn" title="Sem gravação do Tome">Esta versão do app abre o capítulo, mas não grava a formatação dele. Atualize o app.</Notice>}
      {loaded.status === "carregando" && <p role="status">Abrindo o capítulo…</p>}
      {loaded.status === "erro" && <Notice tone="danger" title="Não deu para abrir o capítulo">{loaded.message}</Notice>}
      {hover && vault && index && (
        <LinkPreviewCard
          path={hover.path}
          subpath={hover.subpath}
          rect={hover.rect}
          index={index}
          platform={vault.platform}
          onClose={hideHover}
          onOpen={(dest) => void openNote(dest)}
          onMouseEnter={() => window.clearTimeout(hoverTimers.current.hide)}
          onMouseLeave={scheduleHide}
        />
      )}
      {loaded.status === "pronto" && (
        <TomeApp
          key={path}
          anfitriao="codex"
          documento={loaded.documento}
          aoSalvar={tome && !readOnly ? aoSalvar : undefined}
          idDeOutro={idDeOutro}
          resolverImagem={resolverImagem}
          resolverInclusao={resolverInclusao}
          estiloDoLivro={estilo}
          guardarImagem={tome && !readOnly ? guardarImagem : undefined}
          ref={control}
          aoMudar={aoMudar}
          linksAutomaticos={linksAutomaticos}
          linksDoCofre={linksDoCofre}
          aoApontarLink={aoApontarLink}
          barraDoLivro={{ titulo: shell.titulo }}
          acoes={shell.acoes}
          capitulos={shell.capitulos}
          capitulo={shell.capitulo}
          paineis={[{ id: "wiki", nome: "Wiki", conteudo: (
            <TomeWikiPanel
              index={index}
              path={path}
              readOnly={readOnly}
              secrets={secrets}
              onRefresh={refreshSecrets}
              onOpen={(dest) => void openNote(dest)}
              onCreate={createNote}
              onSetProperty={setChapterProperty}
              onSaveNote={readOnly ? undefined : vault?.save}
              onGoTo={(heading) => control.current?.irPara(heading) ?? false}
            />
          ) }]}
        />
      )}
    </>
  )
}
