import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { CapitulosPintados, type CapituloInteiro, type EstiloDoLivro } from "@runas/tome"
import "@runas/tome/estilo.css"
import { editorPair, openTomeChapter } from "../../core/tome-chapters"
import { tomeInclusion } from "../../core/tome-book"
import { isNotesLocked } from "../../lib/notes-lock"
import { loadTomeImages, type TomeImages } from "../../core/tome-images"
import { sheetPageCss, sheetPageName, sheetSizeOf } from "../../core/tome-print"
import { useVault } from "../../platform/VaultProvider"
import { tomeVaultOf } from "../TomeScreen"
import "./tome-print.css"

/** Espera um quadro de pintura (o Tome pinta as folhas num efeito, depois de medir). */
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

/**
 * PDF de um capítulo do Tome (ADR 0041, fase 5): as folhas que o Tome compõe, fora da tela, cada uma no seu tamanho
 * (`core/tome-print.ts`). No PC, o PDF sai pelo `printToPDF` do Electron, que respeita as páginas nomeadas; nas outras
 * plataformas, abre o diálogo de impressão do sistema. O capítulo já foi salvo antes (Livros salva ao sair dele).
 */
/** `estilo`: o Estilo do livro, por baixo do tema do capítulo, como no editor. */
export function TomeChapterPdf({ path, name, fileName, estilo, onDone }: { path: string; name: string; fileName: string; estilo?: EstiloDoLivro; onDone(message: string, ok: boolean): void }) {
  const vault = useVault()
  const surface = useRef<HTMLDivElement>(null)
  const [chapter, setChapter] = useState<{ capitulo: CapituloInteiro; images?: TomeImages } | null>(null)
  const [busy, setBusy] = useState(true)
  // No Android, o diálogo de impressão abre e a chamada volta na hora, mas o sistema só desenha as páginas depois, com
  // o diálogo aberto: as folhas ficam montadas até a pessoa dizer que terminou.
  const [waiting, setWaiting] = useState(false)
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  // Uma função nova a cada desenho faria o Tome compor e pintar as folhas de novo, sem as marcas de tamanho.
  const images = chapter?.images
  const resolverImagem = useMemo(() => images && ((src: string) => images.resolve(src)), [images])
  // As inclusões saem com o texto que as notas têm agora (o PDF é feito de uma vez, sem esperar mudanças).
  const index = vault.index
  const resolverInclusao = useMemo(() => index ? (target: string) => tomeInclusion(index, path, target, isNotesLocked) : undefined, [index, path])

  useEffect(() => {
    const index = vault.index
    if (!index) return
    let current = true, images: TomeImages | undefined
    const reader = tomeVaultOf(vault) ?? { noteText: (p: string) => index.note(p)?.text, readTomeAux: async () => null }
    openTomeChapter(reader, path).then(async (opened) => {
      const pair = editorPair(opened)
      const readBinary = vault.platform.readBinary?.bind(vault.platform)
      images = readBinary ? await loadTomeImages(index, pair.md, path, readBinary) : undefined
      if (!current) { images?.dispose(); return }
      setChapter({ capitulo: { id: path, nome: name, md: pair.md, aux: pair.aux }, images })
    }).catch((error: unknown) => { if (current) doneRef.current(error instanceof Error ? error.message : String(error), false) })
    return () => { current = false; images?.dispose() }
  }, [path]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const root = surface.current
    if (!chapter || !root) return
    let cancelled = false
    const style = document.createElement("style")
    style.dataset.tomePrint = ""
    void (async () => {
      try {
        // O Tome pinta as folhas depois de compor; espera elas e as imagens.
        let sheets: HTMLElement[] = []
        for (let i = 0; i < 120 && !cancelled; i++) {
          await frame()
          sheets = [...root.querySelectorAll<HTMLElement>(".tome-pagina")]
          if (sheets.length) break
        }
        if (cancelled) return
        if (!sheets.length) throw new Error("O Tome não desenhou as páginas do capítulo.")
        await Promise.all([...root.querySelectorAll("img")].map((img) => img.decode().catch(() => undefined)))
        await document.fonts?.ready
        const sizes = sheets.map((sheet) => sheetSizeOf(sheet.style))
        sheets.forEach((sheet, i) => { const size = sizes[i]; if (size) sheet.dataset.tomePage = sheetPageName(size) })
        style.textContent = sheetPageCss(sizes.filter((s) => s !== null))
        document.head.append(style)
        document.body.classList.add("tome-print-open")
        setBusy(false)
        await frame()
        if (cancelled) return
        const platform = vault.platform
        if (platform.exportPdf) {
          const saved = await platform.exportPdf(`${fileName}.pdf`)
          doneRef.current(saved ? `PDF salvo: ${saved}` : "Exportação cancelada.", Boolean(saved))
        } else if (platform.printDocument) {
          await platform.printDocument(fileName)
          if (cancelled) return
          if (platform.kind === "capacitor") setWaiting(true)
          else doneRef.current("Escolha Salvar como PDF no diálogo de impressão.", true)
        } else throw new Error("A impressão não está disponível nesta plataforma.")
      } catch (error) {
        if (!cancelled) doneRef.current(error instanceof Error ? error.message : String(error), false)
      }
    })()
    return () => { cancelled = true; style.remove(); document.body.classList.remove("tome-print-open") }
  }, [chapter]) // eslint-disable-line react-hooks/exhaustive-deps

  // Direto no <body>, fora do app: o Chromium só põe cada folha na página nomeada do seu tamanho quando ela está no
  // fluxo normal da página, e na impressão o resto do app sai com display: none (tome-print.css).
  // O aviso de espera fica dentro do app, não no <body>: na impressão, ele some junto com o resto do app.
  return <>
    {createPortal(<div ref={surface} className="tome-print" aria-hidden="true" aria-busy={busy}>
      {chapter && <CapitulosPintados capitulos={[chapter.capitulo]} aoClicar={() => {}} resolverImagem={resolverImagem} resolverInclusao={resolverInclusao} estiloDoLivro={estilo} />}
    </div>, document.body)}
    {waiting && <div className="tome-print-waiting" role="status">
      <span>No diálogo de impressão, escolha Salvar como PDF. Quando terminar, volte aqui.</span>
      <button type="button" className="btn sm primary" onClick={() => doneRef.current("", true)}>Concluir</button>
    </div>}
  </>
}
