import { useEffect, useId, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { exportarDocx, exportarEpub, exportarHtml, exportarMarkdown, exportarTexto, LivroImpresso, type EstiloDoLivro, type OpcoesImpressao, type RecursoImagem } from "@runas/tome"
import "@runas/tome/estilo.css"
import { ChoiceGroup } from "../../components/kit/ChoiceGroup"
import { Modal } from "../../components/ui"
import { tomeInclusion } from "../../core/tome-book"
import { bookExportName, bookPrintDefaults, docxChapters, docxImages, readBookChapters, type BookChapterForExport } from "../../core/tome-export"
import { loadTomeImages, type TomeImages } from "../../core/tome-images"
import type { IndexedNote } from "../../core/vault-index"
import { isNotesLocked } from "../../lib/notes-lock"
import { useVault } from "../../platform/VaultProvider"
import { tomeVaultOf } from "../TomeScreen"
import "./tome-print.css"

type Format = "pdf" | "docx" | "epub" | "html" | "md" | "txt"
type FileFormat = Exclude<Format, "pdf">

/** Os formatos que saem como arquivo (o PDF passa pela impressão): o rótulo, o tipo MIME e o que cada um leva. */
const FILES: Record<FileFormat, { label: string; mime: string; note: string }> = {
  docx: { label: "Word (.docx)", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", note: "O Word pagina de novo: as quebras podem cair em outro lugar, e as fontes vêm das instaladas no computador." },
  epub: { label: "EPUB", mime: "application/epub+zip", note: "Para ler num leitor de livros digitais: o texto se ajusta à tela, sem as páginas do livro. As notas ficam no fim de cada capítulo." },
  html: { label: "Página da web (.html)", mime: "text/html", note: "Um arquivo só, que abre em qualquer navegador sem internet, com as imagens dentro. O texto se ajusta à tela, sem as páginas do livro." },
  md: { label: "Markdown (.md)", mime: "text/markdown", note: "O livro num .md só, sem as propriedades dos capítulos. Os links do cofre ficam só com o texto, e a formatação do Tome (estilos, cores, a página) não vai." },
  txt: { label: "Texto (.txt)", mime: "text/plain", note: "Só as palavras, com os títulos sublinhados e as notas no fim de cada capítulo." },
}
const EXTENSION: Record<FileFormat, string> = { docx: "docx", epub: "epub", html: "html", md: "md", txt: "txt" }

/**
 * Exportar o livro inteiro pelo Runas-Tome (ADR 0041, fase 6): o PDF, o Word, o EPUB, o HTML, o Markdown ou o texto,
 * com os capítulos como o Tome os mostra e o Estilo do livro por baixo. O PDF é para a tela (marcadores e tags) ou para
 * a gráfica (sangria e marcas de corte). No PC, o PDF sai pelo `printToPDF`; nas outras plataformas, pelo diálogo de
 * impressão do sistema.
 */
export function TomeBookExport({ book, estilo, onDone }: { book: IndexedNote; estilo?: EstiloDoLivro; onDone(message: string, ok: boolean): void }) {
  const vault = useVault()
  const [format, setFormat] = useState<Format>("pdf")
  const [print, setPrint] = useState<OpcoesImpressao>(() => bookPrintDefaults(book))
  const [bleed, setBleed] = useState(() => String(bookPrintDefaults(book).sangria ?? 3))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [printing, setPrinting] = useState<{ chapters: BookChapterForExport[]; images: TomeImages[]; options: OpcoesImpressao } | null>(null)
  const index = vault.index
  const reader = () => tomeVaultOf(vault) ?? { noteText: (p: string) => index?.note(p)?.text, readTomeAux: async () => null }
  const inclusion = useMemo(() => index ? (target: string) => tomeInclusion(index, book.path, target, isNotesLocked) : undefined, [index, book.path])
  const name = bookExportName(book.name)
  const formatLabel = useId(), profileLabel = useId()

  async function exportFile(kind: FileFormat) {
    if (!index) return
    const chapters = await readBookChapters(index, book, reader())
    const readBinary = vault.platform.readBinary?.bind(vault.platform)
    // O Markdown e o texto não levam imagens: não há por que ler os arquivos.
    const comImagens = kind === "docx" || kind === "epub" || kind === "html"
    const imagem = comImagens ? readBinary ? await docxImages(index, chapters, readBinary) : undefined : undefined
    const capitulos = docxChapters(chapters)
    const opcoes = { livro: estilo, titulo: book.name, ...imagem ? { imagem } : {}, ...inclusion ? { inclusao: inclusion } : {} }
    const text = (s: string) => new TextEncoder().encode(s)
    const bytes = kind === "docx" ? exportarDocx(capitulos, opcoes)
      : kind === "epub" ? exportarEpub(capitulos, opcoes)
      : kind === "html" ? text(exportarHtml(capitulos, opcoes))
      : kind === "md" ? text(exportarMarkdown(capitulos, inclusion ? { inclusao: inclusion } : {}))
      : text(exportarTexto(capitulos, inclusion ? { inclusao: inclusion } : {}))
    const path = await vault.platform.saveBytes(`${name}.${EXTENSION[kind]}`, bytes, FILES[kind].mime)
    onDone(path ? `Livro exportado (${FILES[kind].label}): ${path}` : "Exportação cancelada.", Boolean(path))
  }

  async function startPdf() {
    if (!index) return
    const chapters = await readBookChapters(index, book, reader())
    const readBinary = vault.platform.readBinary?.bind(vault.platform)
    const images = readBinary ? await Promise.all(chapters.map((c) => loadTomeImages(index, c.md, c.path, readBinary))) : []
    const sangria = Number(bleed.replace(",", "."))
    setPrinting({ chapters, images, options: { ...print, sangria: Number.isFinite(sangria) ? sangria : 3 } })
  }

  async function run() {
    setBusy(true)
    setError("")
    try {
      if (format === "pdf") await startPdf()
      else await exportFile(format)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  if (printing) return <TomeBookPdf book={book} name={name} estilo={estilo} chapters={printing.chapters} images={printing.images} options={printing.options} resolverInclusao={inclusion} onDone={onDone} />
  return <Modal title="Exportar o livro" onClose={() => !busy && onDone("", true)} footer={<>
    <button type="button" className="btn ghost" onClick={() => onDone("", true)} disabled={busy}>Cancelar</button>
    <button type="button" className="btn primary" onClick={() => void run()} disabled={busy}>{busy ? "Preparando…" : "Exportar"}</button>
  </>}>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void run() }}>
      <p className="small muted">O livro inteiro como no Tome, com o Estilo do livro. A versão dos jogadores fica em Diagramar.</p>
      <div className="field"><span id={formatLabel}>Formato</span>
        <ChoiceGroup labelledBy={formatLabel} value={format} onChange={setFormat} options={[{ value: "pdf", label: "PDF" }, { value: "docx", label: "Word" }, { value: "epub", label: "EPUB" }, { value: "html", label: "HTML" }, { value: "md", label: "Markdown" }, { value: "txt", label: "Texto" }]} /></div>
      {format === "pdf" && <>
        <div className="field"><span id={profileLabel}>Para onde vai o PDF</span>
          <ChoiceGroup labelledBy={profileLabel} value={print.perfil} onChange={(perfil) => setPrint({ ...print, perfil })} options={[{ value: "tela", label: "Tela" }, { value: "grafica", label: "Gráfica" }]} /></div>
        <p className="small muted">{print.perfil === "tela" ? "Cada página do tamanho final, com os títulos como marcadores." : "O papel passa do corte (sangria) e pode levar marcas de corte. As cores saem em RGB: se a gráfica pedir CMYK ou PDF/X, ela converte o arquivo."}</p>
        {print.perfil === "grafica" && <>
          <label className="field"><span>Sangria (mm, de 0 a 10)</span>
            <input className="input" type="number" min={0} max={10} step={0.5} inputMode="decimal" value={bleed} onChange={(e) => setBleed(e.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={print.marcas !== false} onChange={(e) => setPrint({ ...print, marcas: e.target.checked })} />Marcas de corte nos cantos</label>
        </>}
      </>}
      {format !== "pdf" && <p className="small muted">{FILES[format].note}</p>}
      {error && <p className="small" role="alert">{error}</p>}
    </form>
  </Modal>
}

/** Espera um quadro de pintura (numa janela escondida não há quadros: aí, um instante). */
const frame = () => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); setTimeout(resolve, 100) })

function TomeBookPdf({ book, name, estilo, chapters, images, options, resolverInclusao, onDone }: {
  book: IndexedNote; name: string; estilo?: EstiloDoLivro; chapters: BookChapterForExport[]; images: TomeImages[]; options: OpcoesImpressao
  resolverInclusao?: (target: string) => string | null; onDone(message: string, ok: boolean): void
}) {
  const vault = useVault()
  const [waiting, setWaiting] = useState(false)
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  // Uma só função para o livro: cada capítulo acha as imagens dele, e as que dois capítulos usam saem iguais.
  const resolverImagem = useMemo(() => (src: string): RecursoImagem | undefined => {
    for (const set of images) { const found = set.resolve(src); if (found) return found }
    return undefined
  }, [images])
  const capitulos = useMemo(() => chapters.map((c) => ({ md: c.md, aux: c.aux })), [chapters])
  useEffect(() => {
    document.body.classList.add("tome-print-open")
    return () => { document.body.classList.remove("tome-print-open"); images.forEach((set) => set.dispose()) }
  }, [images])

  async function ready() {
    try {
      await frame()
      const platform = vault.platform
      if (platform.exportPdf) {
        const saved = await platform.exportPdf(`${name}.pdf`)
        doneRef.current(saved ? `PDF salvo: ${saved}` : "Exportação cancelada.", Boolean(saved))
      } else if (platform.printDocument) {
        await platform.printDocument(name)
        if (platform.kind === "capacitor") setWaiting(true)
        else doneRef.current("Escolha Salvar como PDF no diálogo de impressão.", true)
      } else throw new Error("A impressão não está disponível nesta plataforma.")
    } catch (error) {
      doneRef.current(error instanceof Error ? error.message : String(error), false)
    }
  }

  // Direto no <body>, fora do app: na impressão, o resto do app sai com display: none (tome-print.css). O aviso de
  // espera do Android fica dentro do app e some junto na impressão.
  return <>
    {createPortal(<div className="tome-print" aria-busy={!waiting}>
      <LivroImpresso capitulos={capitulos} titulo={book.name} impressao={options} resolverImagem={resolverImagem} resolverInclusao={resolverInclusao}
        estiloDoLivro={estilo} aoFicarPronto={() => void ready()} aoFalhar={(e) => doneRef.current(e.message, false)} />
    </div>, document.body)}
    {waiting
      ? <div className="tome-print-waiting" role="status">
        <span>No diálogo de impressão, escolha Salvar como PDF. Quando terminar, volte aqui.</span>
        <button type="button" className="btn sm primary" onClick={() => doneRef.current("", true)}>Concluir</button>
      </div>
      : <div className="tome-print-waiting" role="status"><span>Preparando o PDF do livro…</span></div>}
  </>
}
