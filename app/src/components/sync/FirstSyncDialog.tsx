import { useEffect, useState } from "react"
import { Archive, Download, Equal, GitCompare, RefreshCw, Upload } from "lucide-react"
import type { FirstSyncPreview } from "../../core/sync/preview"
import { syncAt } from "../../core/sync/summary"
import type { DeviceId } from "../../core/sync/types"
import { useVault } from "../../platform/VaultProvider"
import { Notice } from "../kit/Layout"
import { Modal, reasonText, useToast } from "../ui"
import { useSync } from "./SyncProvider"
import "./sync.css"

const number = (value: number) => value.toLocaleString("pt-BR")
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",").replace(/,0$/, "")} MB`
  return `${(bytes / 1024 ** 3).toFixed(1).replace(".", ",").replace(/,0$/, "")} GB`
}
const files = (count: number) => (count === 1 ? "1 arquivo" : `${number(count)} arquivos`)
/** Legenda sob o número grande do bloco: “arquivo · 126 B” ou “arquivos · 3,2 MB”. */
const tileLine = (count: number, bytes: number) => `${count === 1 ? "arquivo" : "arquivos"} · ${formatBytes(bytes)}`
const CONFLICTS_SHOWN = 50

/**
 * Prévia da primeira sincronização com um par (U128): o que chega, o que vai, o que é igual e o que mudou dos dois
 * lados; o aviso de outro sincronizador (S5); e o backup das notas antes de começar.
 */
export function FirstSyncDialog({ device, onClose }: { device: DeviceId; onClose: () => void }) {
  const { service, status, prefs } = useSync()
  const vault = useVault()
  const toast = useToast()
  const [preview, setPreview] = useState<FirstSyncPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const peer = status?.peers.find((item) => item.device === device)
  const name = peer?.name ?? "o outro aparelho"

  useEffect(() => {
    if (!service) return
    let current = true
    setPreview(null)
    setError(null)
    service.preview(device).then((value) => { if (current) setPreview(value) }, (reason: unknown) => { if (current) setError(reasonText(reason)) })
    return () => { current = false }
  }, [service, device])

  const readOnly = Boolean(vault.info?.readOnly)
  const begin = async () => {
    if (!service) return
    setStarting(true)
    try {
      await vault.platform.backup()
      // A rodada segue sozinha; a linha de estado mostra o andamento.
      void service.firstSync(device)
      toast(`Sincronizando com ${name}`)
      onClose()
    } catch (reason) {
      toast.error(reason)
      setStarting(false)
    }
  }

  let body
  if (error) body = <Notice tone="danger" title={`Não deu para falar com ${name}`}>{error}</Notice>
  else if (!preview) body = <p className="small muted row"><RefreshCw size={16} className="sync-spin" aria-hidden="true" /> Perguntando a {name} o que ele tem…</p>
  else {
    body = (
      <>
        <div className="sync-tiles">
          <div className="sync-tile"><span><Download size={14} aria-hidden="true" /> Chegam aqui</span><strong>{number(preview.receive.files)}</strong><span className="tiny faint">{preview.receive.files ? tileLine(preview.receive.files, preview.receive.bytes) : "nada a baixar"}</span></div>
          <div className="sync-tile"><span><Upload size={14} aria-hidden="true" /> Vão para {name}</span><strong>{number(preview.send.files)}</strong><span className="tiny faint">{preview.send.files ? tileLine(preview.send.files, preview.send.bytes) : "nada a mandar"}</span></div>
          <div className="sync-tile"><span><Equal size={14} aria-hidden="true" /> Iguais nos dois</span><strong>{number(preview.equal)}</strong><span className="tiny faint">nada a fazer</span></div>
          <div className={`sync-tile ${preview.conflicts.length ? "warn" : ""}`}><span><GitCompare size={14} aria-hidden="true" /> Diferentes nos dois</span><strong>{number(preview.conflicts.length)}</strong><span className="tiny faint">{preview.conflicts.length ? "viram cópias, nada se perde" : "nenhum conflito"}</span></div>
        </div>
        <p className="small muted">
          Arquivo que só existe num lado é copiado para o outro. Quando os dois têm versões diferentes, fica a mais nova e a outra vira uma cópia ao lado, com o nome do aparelho, para você comparar em Conflitos de sincronização.
        </p>
        {preview.conflicts.length > 0 && (
          <details className="sync-details" open={preview.conflicts.length <= 5}>
            <summary className="small" style={{ fontWeight: 650 }}>{preview.conflicts.length === 1 ? "O arquivo diferente" : `Os ${number(preview.conflicts.length)} arquivos diferentes`}</summary>
            <ul className="sync-list">
              {preview.conflicts.slice(0, CONFLICTS_SHOWN).map((item) => (
                <li key={item.path}>
                  <span className="small">{item.path}</span>
                  <span className="tiny faint">mais nova {item.newer === "here" ? "aqui" : `em ${name}`} · {syncAt(item.mtime, Date.now())}</span>
                </li>
              ))}
            </ul>
            {preview.conflicts.length > CONFLICTS_SHOWN && <p className="tiny faint">E mais {number(preview.conflicts.length - CONFLICTS_SHOWN)}.</p>}
          </details>
        )}
        {preview.trash > 0 && (
          <Notice tone="warn" title={`${files(preview.trash)} vão para a lixeira daqui`}>{name} apagou depois de ver a versão deste aparelho. Eles ficam na lixeira do cofre (.trash).</Notice>
        )}
        {preview.otherSync && (
          <Notice tone="warn" title={`Este cofre também usa o ${preview.otherSync}`}>
            Dois sincronizadores no mesmo cofre criam conflitos em dobro. Dá para continuar, mas o melhor é deixar só um.
          </Notice>
        )}
        {preview.problems.length > 0 && <p className="tiny faint">{files(preview.problems.length)} de {name} não {preview.problems.length === 1 ? "pode" : "podem"} vir para este aparelho; a lista fica em Configurações › Sincronização.</p>}
        <section className="sync-code-box" style={{ justifyItems: "start", textAlign: "left" }} aria-labelledby="sync-before">
          <strong id="sync-before" className="row"><Archive size={16} aria-hidden="true" /> Antes de começar</strong>
          <ol className="sync-steps small">
            <li>Um backup das notas deste cofre, como em Configurações › Backups.</li>
            <li>A troca dos arquivos com {name}. Dá para usar o app enquanto isso.</li>
            <li>Depois, {prefs.auto ? "“Sincronizar sozinho” cuida das próximas rodadas com o app aberto." : "as próximas rodadas acontecem com “Sincronizar agora”."}</li>
          </ol>
          <p className="tiny faint">{prefs.includeWorlds ? "Inclui as mesas do VTT. Para deixar de fora neste aparelho, desligue “Incluir as mesas do VTT”." : "As mesas do VTT ficam de fora neste aparelho."}</p>
          <p className="tiny faint">{name} mostra a mesma prévia do lado dele; cada aparelho confirma a sua parte.</p>
        </section>
      </>
    )
  }

  const footer = (
    <>
      <span className="tiny faint" style={{ marginRight: "auto", maxWidth: "40ch" }}>“Agora não”: {name} fica pareado, mas nada é trocado até você voltar aqui.</span>
      <button className="btn" onClick={onClose}>Agora não</button>
      <button className="btn primary" disabled={!preview || starting || readOnly} onClick={() => void begin()} title={readOnly ? "Libere a gravação no cofre primeiro" : undefined}>
        <Archive size={16} /> Fazer o backup e sincronizar
      </button>
    </>
  )

  return (
    <Modal title={`Primeira sincronização com ${name}`} onClose={onClose} footer={footer} wide>
      <div className="stack-lg">{body}</div>
    </Modal>
  )
}
