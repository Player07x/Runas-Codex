import { useMemo, useState } from "react"
import { Image as ImageIcon } from "lucide-react"
import { DEFAULT_IMAGE_FOLDER, imageRenameTarget, imagesOutsideDefault, linkedImages, planImageMoves } from "../../core/images"
import { basename, dirname, extname } from "../../core/text"
import { planRename, renameProblem } from "../../core/rename"
import { flushOpenNotes } from "../../lib/vault-notes"
import { useVault } from "../../platform/VaultProvider"
import { Modal, useToast } from "../ui"

/** Imagens ligadas pela nota, para renomear uma delas (aberto pelo menu ⋯ da nota). */
export function NoteImagesDialog({ path, text, onRename, onClose }: { path: string; text: string; onRename(path: string): void; onClose(): void }) {
  const vault = useVault()
  const images = useMemo(() => vault.index ? linkedImages(vault.index, path, text) : [], [vault.index, vault.version, path, text])
  return <Modal title="Imagens vinculadas à nota" onClose={onClose}><p className="small muted">Escolha o link da imagem. Renomear atualiza todas as referências resolvidas no cofre, inclusive outras notas e cartões de quadro.</p>
    {images.map(image => <button className="list-item" key={image} onClick={() => { onClose(); onRename(image) }}><ImageIcon size={16}/><span>{image}</span></button>)}
    {!images.length && <p className="muted">Esta nota não liga nenhuma imagem do cofre.</p>}
  </Modal>
}
export function ImageRenameDialog({ path, onClose }: { path: string; onClose(): void }) {
  const vault = useVault(), index = vault.index!, toast = useToast()
  const ext = extname(path), [name, setName] = useState(basename(path).slice(0, -ext.length)), [folder, setFolder] = useState(dirname(path))
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const [foldersReady, setFoldersReady] = useState(false)
  const folders = useMemo(() => foldersReady ? [...new Set(["", DEFAULT_IMAGE_FOLDER, ...index.allFiles().map(file => dirname(file.path))])] : [], [foldersReady, index, vault.version])
  const to = imageRenameTarget(path, name, folder), problem = renameProblem(index, path, to)
  const count = problem ? 0 : planRename(index, path, to).edits.length
  const run = async () => {
    setBusy(true); setError("")
    try {
      await flushOpenNotes()
      const plan = await vault.rename(path, to)
      toast(`Imagem renomeada. Links atualizados em ${plan.edits.length} arquivos.`); onClose()
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) } finally { setBusy(false) }
  }
  return <Modal title="Renomear ou mover imagem" onClose={() => { if (!busy) onClose() }} footer={<><button className="btn" disabled={busy} onClick={onClose}>Cancelar</button><button className="btn primary" form="rename-image" disabled={busy || Boolean(problem)}>{busy ? "Renomeando…" : "Renomear imagem"}</button></>}>
    <form id="rename-image" className="stack" onSubmit={event => { event.preventDefault(); if (!busy && !problem) void run() }}>
      <p className="small muted">{path}</p><label className="field"><span>Novo nome (extensão {ext} preservada)</span><input className="input" autoFocus aria-label="Novo nome da imagem" value={name} onChange={event => setName(event.target.value)}/></label>
      <label className="field"><span>Pasta no cofre</span><input className="input" aria-label="Pasta da imagem" value={folder} onFocus={() => setFoldersReady(true)} onChange={event => setFolder(event.target.value)} list="image-folders"/></label>
      <datalist id="image-folders">{folders.map(folder => <option key={folder} value={folder}/>)}</datalist>
      <p className="small muted">{problem ?? `Atualiza referências em ${count} notas; referências nos quadros também serão atualizadas. Tamanhos e legendas dos links são preservados.`}</p>
      {error && <p role="alert" className="query-error">{error}</p>}
    </form>
  </Modal>
}
export function ImageFolderSettings() {
  const vault = useVault(), toast = useToast(), [busy, setBusy] = useState(false), [open, setOpen] = useState(false)
  // A lista de destinos só é montada com “Reunir imagens existentes” aberto, e uma vez por versão do cofre: montada a
  // cada desenho, deixava a seção com 11 s para abrir num cofre de 10 mil notas (1.10.1). A contagem é barata.
  const count = useMemo(() => (vault.index ? imagesOutsideDefault(vault.index).length : 0), [vault.index, vault.version])
  const moves = useMemo(() => (open && vault.index ? planImageMoves(vault.index) : []), [open, vault.index, vault.version])
  const moveAll = async () => {
    setBusy(true)
    try {
      await flushOpenNotes(); await vault.createFolder(DEFAULT_IMAGE_FOLDER)
      // O plano sai do cofre de agora (a lista aberta pode ser de uma versão anterior), calculado uma vez antes de mover.
      let moved = 0
      for (const move of vault.index ? planImageMoves(vault.index) : []) { await vault.rename(move.from, move.to); moved++ }
      toast(`${moved} ${moved === 1 ? "imagem reunida" : "imagens reunidas"} na pasta padrão, com referências atualizadas.`)
    } catch (error) { toast.error(error) } finally { setBusy(false) }
  }
  return <section className="card"><h2 className="section-title row settings-card-head"><ImageIcon size={16}/> Imagens do cofre</h2>
    <div className="setting-row"><div><strong className="small">Pasta das imagens novas: {DEFAULT_IMAGE_FOLDER}</strong><span className="tiny muted">Inclui as importadas em livros e os recortes do quadro. Nomes repetidos recebem um número. Para renomear ou mover uma imagem, use o menu do link, o botão direito na imagem ou Imagens vinculadas à nota.</span></div>
      <button className="btn sm" disabled={!vault.info || vault.info.readOnly || busy} onClick={() => { setBusy(true); void vault.createFolder(DEFAULT_IMAGE_FOLDER).then(() => toast(`Pasta ${DEFAULT_IMAGE_FOLDER} pronta.`), error => toast.error(error)).finally(() => setBusy(false)) }}>Criar pasta</button></div>
    <details className="setting-row settings-details" onToggle={event => setOpen(event.currentTarget.open)}><summary className="small">Reunir imagens existentes ({count})</summary><p className="small muted">Os arquivos abaixo serão movidos; links em notas e quadros serão atualizados. Não apaga imagens.</p><ul className="image-moves">{moves.map(move => <li key={move.from}>{move.from} → {move.to}</li>)}</ul><button className="btn sm" disabled={busy || !count || vault.info?.readOnly} onClick={() => void moveAll()}>Mover {count} {count === 1 ? "imagem" : "imagens"} para a pasta padrão</button></details>
  </section>
}
