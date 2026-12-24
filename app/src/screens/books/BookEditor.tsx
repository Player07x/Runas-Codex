import { ChevronLeft, FileDown, FileText, FileSearch, LayoutTemplate, Package, Plus, SlidersHorizontal, Trash2 } from "lucide-react"
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react"
import type { EstiloDoLivro } from "@runas/tome"
import { findBooks, readBook } from "../../core/books"
import { bookStyle } from "../../core/book-style"
import { previewSettings } from "../../core/books-preview"
import { tomeBookStyle } from "../../core/tome-book"
import { dirname } from "../../core/text"
import type { IndexedNote } from "../../core/vault-index"
import { useNarrow } from "../../components/editor/use-narrow"
import { setPanelCollapsed } from "../../components/ResizablePanel"
import { OverflowMenu, type MenuEntry } from "../../components/kit/OverflowMenu"
import { Notice } from "../../components/kit/Layout"
import { navigate } from "../../lib/router"
import { bookItem, requestExport } from "../../lib/transfer-request"
import { flushOpenNotes, vaultRoute } from "../../lib/vault-notes"
import { ConfirmDialog } from "../../components/vault/dialogs"
import { useVault } from "../../platform/VaultProvider"
import { TomeChapterEditor, type TomeChapterHandle } from "../TomeScreen"
import { BookBinder } from "./BookBinder"
import { BookReviewDialog } from "./BookReviewDialog"
import { TomeChapterPdf } from "./TomeChapterPdf"
import { TomeBookExport } from "./TomeBookExport"
import { chapterPdfName } from "../../core/tome-print"
import { useToast } from "../../components/ui"

const BookPreview = lazy(() => import("./BookPreview"))

/** Escrever é o Tome; Diagramar é a prévia paginada de onde saem o PDF e os outros arquivos (até o Tome exportar). */
type View = "escrever" | "previa"

/**
 * Livros (fase 5 do Runas-Tome, opção A do dono em 21/12/2026): cada capítulo abre no Tome, direto nas páginas, com o
 * sumário do livro no painel de capítulos dele e a trilha Livros › livro › capítulo na barra do livro. O editor de
 * Markdown e a prévia ao lado saíram. Nenhum livro é convertido: o `.md` fica como está, e o auxiliar só nasce quando
 * o capítulo é salvo no Tome. Diagramar continua com a prévia paginada, que exporta o PDF, o EPUB e o DOCX até o Tome
 * exportar (fase 6), com o Estilo e a Capa e créditos.
 */
export function BookEditor({ book }: { book: IndexedNote }) {
  const vault = useVault(), index = vault.index!
  const structure = readBook(index, book)
  // O Estilo do livro vale no Tome por baixo do tema de cada capítulo; a chave em texto mantém o objeto enquanto ele
  // não muda (o Tome usa o que valia ao abrir o capítulo).
  const styleKey = JSON.stringify(tomeBookStyle(bookStyle(index, book), previewSettings(book).size))
  const estilo = useMemo(() => JSON.parse(styleKey) as EstiloDoLivro, [styleKey])
  const chapters = structure.items.flatMap((item) => (item.note ? [item.note.path] : []))
  const [selected, setSelected] = useState<string | undefined>(() => chapters[0])
  const [view, setView] = useState<View>("escrever")
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState("")
  const [kind, setKind] = useState("capitulo")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [announcement, setAnnouncement] = useState("")
  const [deleting, setDeleting] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [exportingBook, setExportingBook] = useState(false)
  const [printing, setPrinting] = useState<string | null>(null)
  const toast = useToast()
  const narrow = useNarrow()
  const chapterEditor = useRef<TomeChapterHandle>(null)
  const locked = Boolean(vault.info?.readOnly || busy || structure.error)
  const current = selected ? index.note(selected) : undefined
  // O capítulo aberto mudou de nome ou saiu do cofre: abre o que ficou no mesmo lugar do sumário (o mesmo capítulo,
  // com o nome novo, porque renomear atualiza o link no livro) ou, se não houver, o primeiro.
  const openAt = useRef(0)
  const at = selected ? chapters.indexOf(selected) : -1
  if (at >= 0) openAt.current = at
  const selectedGone = Boolean(selected && !current)
  useEffect(() => { if (selectedGone) setSelected(chapters[Math.min(openAt.current, chapters.length - 1)] ?? chapters[0]) }, [selectedGone]) // eslint-disable-line react-hooks/exhaustive-deps

  // Ao entrar num livro, a navegação do app recolhe para o trilho de ícones e a página ganha largura; ao sair, volta
  // como estava (se a pessoa a abriu de novo no meio do caminho, fica aberta).
  useEffect(() => {
    if (narrow) return
    if (document.querySelector('[data-panel-id="navigation"]')?.getAttribute("data-panel-collapsed") !== "false") return
    setPanelCollapsed("navigation", true)
    return () => setPanelCollapsed("navigation", false)
  }, [narrow])

  const run = async (action: () => Promise<void>) => {
    if (locked) return
    setBusy(true); setError("")
    try { await action() } catch (e) { setError(String(e)) } finally { setBusy(false) }
  }
  /** Antes de trocar de capítulo ou de modo, o que mudou no Tome é salvo; se não der, o capítulo fica aberto. */
  const leaveChapter = async () => (await chapterEditor.current?.salvarSeMudou()) ?? true
  const open = (path: string) => {
    if (path === selected) return
    void leaveChapter().then((ok) => { if (ok) { setSelected(path); setView("escrever") } })
  }
  const insertNote = async (path: string) => {
    // Relê a estrutura depois da criação para incluir mudanças recebidas pelo observador.
    const latest = readBook(index, index.note(book.path)!)
    if (latest.error) throw new Error(latest.error)
    const links = latest.items.map((i) => i.link)
    const pos = latest.items.findIndex((i) => i.note?.path === selected)
    links.splice(pos < 0 ? links.length : pos + 1, 0, `[[${index.linkTarget(path, book.path)}]]`)
    await vault.setProperty(book.path, "estrutura", links)
    setSelected(path)
  }
  const diagramar = () => { void leaveChapter().then((ok) => { if (ok) setView("previa") }) }
  // O PDF do capítulo pelas páginas do Tome, cada folha no seu tamanho (seção em paisagem, folhas diferentes).
  const chapterPdf = () => {
    if (!current || printing) return
    const path = current.path
    void leaveChapter().then((ok) => { if (ok) setPrinting(path) })
  }

  const bookMenu: MenuEntry[] = [
    { label: "Novo capítulo…", icon: <Plus size={16} />, disabled: locked, onSelect: () => { setCreating(true); setView("escrever") } },
    { label: "Metadados do livro…", icon: <SlidersHorizontal size={16} />, onSelect: () => navigate(vaultRoute(book.path)) },
    { label: "Diagramar e exportar…", icon: <FileDown size={16} />, onSelect: diagramar },
    { label: "Exportar o livro (PDF ou Word)…", icon: <FileDown size={16} />, disabled: Boolean(printing) || exportingBook, onSelect: () => { void leaveChapter().then((ok) => { if (ok) setExportingBook(true) }) } },
    { label: "PDF do capítulo, como no Tome…", icon: <FileText size={16} />, disabled: !current || Boolean(printing) || view !== "escrever", onSelect: chapterPdf },
    { label: "Exportar livro como pacote…", icon: <Package size={16} />, onSelect: () => requestExport({ items: [bookItem(book.path)] }) },
    { label: "Revisar o livro…", icon: <FileSearch size={16} />, onSelect: () => setReviewing(true) },
  ]
  // Excluir o livro manda a nota dele e os capítulos para a lixeira do cofre. Ficam os capítulos de fora da pasta do
  // livro e os que outro livro também usa, para não sumir texto de outro lugar.
  const folder = dirname(book.path) + "/"
  const otherBooks = new Set(findBooks(index).filter((other) => other.path !== book.path).flatMap((other) => readBook(index, other).items.flatMap((item) => (item.note ? [item.note.path] : []))))
  const unique = [...new Set(chapters)]
  const toTrash = unique.filter((path) => path.startsWith(folder) && !otherBooks.has(path))
  const kept = unique.filter((path) => !toTrash.includes(path))
  bookMenu.push("separator", { label: "Excluir livro…", icon: <Trash2 size={16} />, danger: true, disabled: locked, onSelect: () => setDeleting(true) })

  const notices = <>
    {(error || structure.error) && <div className="doc-notice"><Notice tone="danger">{error || structure.error}</Notice></div>}
    <span className="sr-only" role="status">{announcement}</span>
  </>

  // O sumário do livro no painel de capítulos do Tome: a árvore, criar capítulo e o que está na pasta fora do livro.
  const binder = <nav className="book-toc" aria-label="Sumário do livro">
    <BookBinder book={book} items={structure.items} selected={selected} locked={locked} onOpen={open} onSelect={(path) => { if (path) open(path) }} run={run} announce={setAnnouncement} />
    {creating ? <form className="book-new stack" onSubmit={(e) => {
      e.preventDefault(); void run(async () => {
        if (!(await leaveChapter())) return
        const path = await vault.createNote(dirname(book.path), name.trim(), `---\ntipo: ${kind}\nstatus: rascunho\nresumo: ""\n---\n# ${name.trim()}\n`)
        try { await insertNote(path) } catch (e) { throw new Error(`Nota criada; adicione-a por Fora do livro. ${String(e)}`) }
        setCreating(false); setName("")
      })
    }}>
      <label className="field"><span>Título</span><input className="input" required aria-label="Título do capítulo" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>Tipo</span><select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
        <option value="capitulo">Capítulo</option>
        <option value="parte">Parte</option>
        <option value="secao">Seção</option>
      </select></label>
      <div className="row">
        <button type="submit" className="btn sm primary" aria-label="Confirmar criar capítulo" disabled={locked || !name.trim()}>Criar</button>
        <button type="button" className="btn sm ghost" onClick={() => setCreating(false)}>Cancelar</button>
      </div>
    </form> : <button type="button" className="btn ghost book-toc-new" disabled={locked} onClick={() => setCreating(true)}><Plus size={16} /> Novo capítulo</button>}
    {structure.outside.length > 0 && <details className="book-outside">
      <summary>Fora do livro · {structure.outside.length}</summary>
      {structure.outside.map((note) => <div className="book-outside-row" key={note.path}>
        <button type="button" className="book-toc-item" onClick={() => open(note.path)}><span className="book-toc-name">{note.name}</span></button>
        <button type="button" className="btn sm" disabled={locked} onClick={() => void run(() => insertNote(note.path))} aria-label={`Incluir ${note.name}`}>Incluir</button>
      </div>)}
    </details>}
  </nav>

  const position = current ? chapters.indexOf(current.path) : -1
  const trail = <>
    <a href="#/livros">Livros</a><span aria-hidden="true">›</span>
    <span>{book.name}</span><span aria-hidden="true">›</span>
    <b>{current?.name}</b>
  </>
  const actions = <>
    <button type="button" className="btn sm ghost" onClick={diagramar}><LayoutTemplate size={16} /><span>Diagramar</span></button>
    <OverflowMenu label="Ações do livro" items={bookMenu} />
  </>

  return <div className={`books-editor books-view-${view}`}>
    {view === "previa" ? <>
      <header className="book-bar">
        <button type="button" className="btn ghost book-back" onClick={() => setView("escrever")} aria-label="Voltar a escrever"><ChevronLeft size={16} /><span>Escrever</span></button>
        <div className="doc-title"><small>Livro</small><h1 title={book.name}>{book.name}</h1></div>
        <div className="doc-end"><OverflowMenu label="Ações do livro" items={bookMenu} /></div>
      </header>
      {notices}
      <main className="books-main">
        <Suspense fallback={<p className="page">Carregando prévia…</p>}><BookPreview book={book} onClose={() => setView("escrever")} /></Suspense>
      </main>
    </> : <>
      {notices}
      {current ? <div className="book-tome">
        <TomeChapterEditor
          key={current.path}
          ref={chapterEditor}
          path={current.path}
          vault={vault}
          livro
          estilo={estilo}
          shell={{ titulo: trail, capitulos: binder, acoes: actions, capitulo: position >= 0 ? { atual: position + 1, total: chapters.length } : undefined }}
        />
      </div> : <div className="book-empty">
        <header className="book-bar">
          <button type="button" className="btn ghost book-back" onClick={() => navigate("/livros")} aria-label="Voltar aos livros"><ChevronLeft size={16} /><span>Livros</span></button>
          <div className="doc-title"><small>Livro</small><h1 title={book.name}>{book.name}</h1></div>
          <div className="doc-end">{actions}</div>
        </header>
        <div className="book-empty-body">
          {binder}
          <p className="muted">Escolha um capítulo no sumário ou crie o primeiro. Links quebrados podem ser corrigidos nos metadados do livro.</p>
        </div>
      </div>}
    </>}
    {printing && <TomeChapterPdf path={printing} estilo={estilo} name={index.note(printing)?.name ?? ""} fileName={chapterPdfName(book.name, index.note(printing)?.name ?? "")} onDone={(message, ok) => {
      setPrinting(null)
      if (!ok) toast.error(message)
      else if (message) toast(message)
    }} />}
    {exportingBook && <TomeBookExport book={book} estilo={estilo} onDone={(message, ok) => {
      setExportingBook(false)
      if (!ok) toast.error(message)
      else if (message) toast(message)
    }} />}
    {reviewing && <BookReviewDialog book={book} items={structure.items} locked={locked} onClose={() => setReviewing(false)} onOpenChapter={(path) => { setReviewing(false); setView("escrever"); open(path) }} onOpenBook={() => navigate(vaultRoute(book.path))} />}
    {deleting && <ConfirmDialog title="Excluir livro" confirmLabel="Mandar para a lixeira" danger onClose={() => setDeleting(false)} onConfirm={async () => {
      await flushOpenNotes()
      // Capítulos antes; a nota do livro por último (sem ela a tela do livro fecha).
      for (const path of toTrash) await vault.trash(path)
      await vault.trash(book.path)
      navigate("/livros")
    }}>
      <p>“{book.name}” e {toTrash.length === 1 ? "1 capítulo vão" : `${toTrash.length} capítulos vão`} para a lixeira do cofre (<code>.trash</code>), a mesma do Obsidian. Dá para recuperar de lá.</p>
      {kept.length > 0 && <p style={{ marginTop: 8 }}>Ficam no cofre, porque estão fora da pasta do livro ou também fazem parte de outro livro: {kept.map((path) => index.note(path)?.name ?? path).join(", ")}.</p>}
      {structure.outside.length > 0 && <p style={{ marginTop: 8 }}>{structure.outside.length === 1 ? "A nota que está na pasta mas fora do livro também fica." : `As ${structure.outside.length} notas que estão na pasta mas fora do livro também ficam.`}</p>}
    </ConfirmDialog>}
  </div>
}
