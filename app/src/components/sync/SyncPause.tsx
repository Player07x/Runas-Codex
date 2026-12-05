import { useState } from "react"
import { ChevronRight, CirclePause, Trash2 } from "lucide-react"
import type { PeerStatus } from "../../core/sync/service"
import { pauseOutcome, pauseText } from "../../core/sync/summary"
import { useVault } from "../../platform/VaultProvider"
import { Notice } from "../kit/Layout"
import { Modal, useToast } from "../ui"
import { useSync } from "./SyncProvider"
import "./sync.css"

/** Mais que isso a lista corta (um cofre apagado inteiro tem milhares). */
const LIST_SHOWN = 300

function DeletionList({ paths }: { paths: readonly string[] }) {
  const sorted = [...paths].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }))
  return (
    <>
      <ul className="sync-list sync-pause-list" aria-label="O que iria para a lixeira">
        {sorted.slice(0, LIST_SHOWN).map((path) => <li key={path}><span className="small">{path}</span></li>)}
      </ul>
      {sorted.length > LIST_SHOWN && <p className="tiny faint">E mais {sorted.length - LIST_SHOWN}.</p>}
    </>
  )
}

function Explain({ peer }: { peer: PeerStatus }) {
  return (
    <p className="tiny faint">
      “Manter os arquivos” deixa tudo aqui e devolve os arquivos para {peer.name} na próxima rodada. “Mandar para a
      lixeira” os põe na lixeira deste cofre (<code>.trash</code>), de onde dá para recuperar.
    </p>
  )
}

/** As duas saídas da pausa (U129): manter os arquivos ou mandar para a lixeira. */
function PauseButtons({ peer, onDone }: { peer: PeerStatus; onDone?: () => void }) {
  const { service } = useSync()
  const vault = useVault()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const readOnly = Boolean(vault.info?.readOnly)
  const count = peer.paused?.length ?? 0
  const run = (action: (device: string) => Promise<void>, done: string) => {
    if (!service) return
    setBusy(true)
    const seen = peer.paused ?? []
    action(peer.device)
      .then(() => {
        const now = service.status().peers.find((item) => item.device === peer.device)
        const outcome = pauseOutcome(seen, now ?? null)
        if (outcome.kind === "error") toast.error(outcome.message)
        else if (outcome.kind === "more") toast(`${peer.name} apagou mais coisa nesse meio-tempo (${outcome.added} a mais). Confira a lista de novo.`)
        else if (outcome.kind === "still") toast(`A sincronização com ${peer.name} continua pausada. Tente de novo.`)
        else { toast(done); onDone?.() }
      })
      .catch((error: unknown) => toast.error(error))
      .finally(() => setBusy(false))
  }
  const disabled = busy || peer.syncing || readOnly || !service
  const title = readOnly ? "Libere a gravação no cofre primeiro" : undefined
  return (
    <>
      <button className="btn sm" disabled={disabled} title={title} onClick={() => run((device) => service!.keepFiles(device), count === 1 ? `O arquivo fica e volta para ${peer.name} na próxima rodada.` : `Os ${count} arquivos ficam e voltam para ${peer.name} na próxima rodada.`)}>
        Manter os arquivos
      </button>
      <button className="btn sm danger" disabled={disabled} title={title} onClick={() => run((device) => service!.allowDeletions(device), count === 1 ? "1 arquivo foi para a lixeira do cofre." : `${count} arquivos foram para a lixeira do cofre.`)}>
        <Trash2 size={14} aria-hidden="true" /> Mandar para a lixeira
      </button>
    </>
  )
}

/**
 * Exclusão em massa vinda de um par (maquete “Estado”): o aviso, a lista do que iria para a lixeira e as duas saídas.
 * `inline`: a lista aparece embaixo (Configurações › Sincronização); senão, “Ver a lista” abre a janela (aviso no topo).
 */
export function SyncPauseNotice({ peer, inline = false }: { peer: PeerStatus; inline?: boolean }) {
  const [listing, setListing] = useState(false)
  const paths = peer.paused ?? []
  if (!paths.length) return null
  return (
    <div className="sync-pause">
      <Notice
        tone="warn"
        title={`A sincronização com ${peer.name} está pausada`}
        actions={<>
          {!inline && <button className="btn sm" onClick={() => setListing(true)}>Ver a lista</button>}
          <PauseButtons peer={peer} />
        </>}
      >
        {pauseText(paths)}
      </Notice>
      {inline && (
        <details className="sync-details sync-pause-details">
          <summary className="small"><ChevronRight size={16} aria-hidden="true" className="sync-chevron" /> Ver a lista ({paths.length})</summary>
          <DeletionList paths={paths} />
          <Explain peer={peer} />
        </details>
      )}
      {listing && (
        <Modal
          title="O que iria para a lixeira"
          onClose={() => setListing(false)}
          footer={<>
            <button className="btn" onClick={() => setListing(false)}>Fechar</button>
            <PauseButtons peer={peer} onDone={() => setListing(false)} />
          </>}
        >
          <p className="small muted sync-pause-lead"><CirclePause size={16} aria-hidden="true" /> {paths.length === 1 ? `1 arquivo apagado em ${peer.name}.` : `${paths.length} arquivos apagados em ${peer.name}.`} Eles continuam aqui até você decidir.</p>
          <DeletionList paths={paths} />
          <Explain peer={peer} />
        </Modal>
      )}
    </div>
  )
}
