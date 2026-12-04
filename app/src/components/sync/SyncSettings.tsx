import { useEffect, useState } from "react"
import { CircleAlert, CircleCheck, CirclePause, Ellipsis, Laptop, Monitor, Network, Plus, RefreshCw, Smartphone, Trash2, TriangleAlert, WifiOff } from "lucide-react"
import { shortDevice } from "../../core/sync/paths"
import type { SyncPlatformKind } from "../../core/sync/protocol"
import type { PeerStatus } from "../../core/sync/service"
import { syncAt, syncWhen, worldWaiting, type SyncTone } from "../../core/sync/summary"
import type { DeviceId } from "../../core/sync/types"
import { useVault } from "../../platform/VaultProvider"
import { Notice } from "../kit/Layout"
import { Switch, useToast } from "../ui"
import { AddDeviceDialog } from "./AddDeviceDialog"
import { FirstSyncDialog } from "./FirstSyncDialog"
import { SyncPauseNotice } from "./SyncPause"
import { useSync } from "./SyncProvider"
import "./sync.css"

export const PLATFORM_LABEL: Record<SyncPlatformKind, string> = { linux: "Linux", windows: "Windows", mac: "macOS", android: "Android", navegador: "Navegador" }

export function DeviceIcon({ platform }: { platform: SyncPlatformKind }) {
  if (platform === "android") return <Smartphone size={18} aria-hidden="true" />
  if (platform === "windows") return <Monitor size={18} aria-hidden="true" />
  return <Laptop size={18} aria-hidden="true" />
}

const TONE_ICON: Record<SyncTone, typeof CircleCheck> = { ok: CircleCheck, run: RefreshCw, off: WifiOff, warn: CirclePause, err: CircleAlert }

/** O que dizer de um par na lista, na mesma ordem da linha de estado. */
function peerLine(peer: PeerStatus, now: number): { tone: SyncTone; text: string } {
  if (peer.syncing) return { tone: "run", text: "Sincronizando" }
  if (peer.paused) return { tone: "warn", text: `Pausado: mandaria ${peer.paused.length === 1 ? "1 arquivo" : `${peer.paused.length} arquivos`} para a lixeira` }
  if (peer.error) return { tone: "err", text: peer.error }
  if (peer.lastSync === null) return { tone: "warn", text: "Falta a primeira rodada" }
  if (peer.online) return { tone: "ok", text: `Em dia · sincronizou ${syncWhen(peer.lastSync, now)}` }
  return { tone: "off", text: `Fora da rede · em dia até ${syncAt(peer.lastSync, now)}` }
}

const PROBLEMS_SHOWN = 20

/** Configurações › Sincronização (U128, maquete aprovada em 03/12). */
export function SyncSettings() {
  const sync = useSync()
  const vault = useVault()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [previewing, setPreviewing] = useState<DeviceId | null>(null)
  const [expanded, setExpanded] = useState<DeviceId | null>(null)
  const [forgetting, setForgetting] = useState<DeviceId | null>(null)
  const [busy, setBusy] = useState(false)
  const { start } = sync
  useEffect(() => { void start() }, [start])
  // O link do QR (`runas://parear`) pareia este aparelho como convidado sem ninguém abrir “Adicionar aparelho”: a janela
  // abre sozinha, senão o código de 6 dígitos só aparecia no outro aparelho e não havia onde confirmar.
  const guestPairing = sync.status?.pairing?.role === "guest" && (sync.status.pairing.stage === "connecting" || sync.status.pairing.stage === "comparing")
  useEffect(() => { if (guestPairing) setAdding(true) }, [guestPairing])

  if (!sync.supported) {
    return (
      <section className="card">
        <span className="section-title row settings-card-head"><RefreshCw size={16} /> Sincronização</span>
        <p className="tiny muted">{vault.info ? "Este aparelho ainda não sincroniza. Use o app do computador ou do celular." : "Abra um cofre para sincronizar com os outros aparelhos."}</p>
      </section>
    )
  }
  const { service, status } = sync
  if (!service || !status) {
    return (
      <section className="card">
        <span className="section-title row settings-card-head"><RefreshCw size={16} /> Sincronização</span>
        {sync.error ? <Notice tone="danger" title="A sincronização não abriu">{sync.error}</Notice> : <p className="tiny muted">Abrindo…</p>}
      </section>
    )
  }

  const now = Date.now()
  const readOnly = Boolean(vault.info?.readOnly)
  const ready = status.peers.some((peer) => peer.lastSync !== null)
  const run = (action: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    action()
      .then(() => { if (done) toast(done) })
      .catch((error: unknown) => toast.error(error))
      .finally(() => setBusy(false))
  }

  return (
    <>
      {readOnly && (
        <Notice tone="warn" title="Este cofre está só para leitura">
          Os outros aparelhos ainda leem daqui, mas nada chega até você liberar a gravação em Configurações › Cofre.
        </Notice>
      )}

      {status.peers.map((peer) => <SyncPauseNotice key={peer.device} peer={peer} inline />)}

      {sync.openWorld && worldWaiting(status, sync.openWorld) && (
        <Notice title={`A mesa “${sync.openWorld.title}” recebe as mudanças ao fechar`}>
          Ela está aberta neste aparelho, ou com a sala ligada. O que chegou para ela dos outros aparelhos espera você sair da mesa com a sala desligada; o resto sincroniza normalmente.
        </Notice>
      )}

      <section className="card">
        <div className="settings-card-head row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <span className="section-title row"><Laptop size={16} /> Este aparelho</span>
          <button className="btn primary" disabled={!ready || readOnly || busy} onClick={() => run(() => service.syncNow())} title={ready ? undefined : "Pareie um aparelho e faça a primeira sincronização antes"}>
            <RefreshCw size={16} /> Sincronizar agora
          </button>
        </div>
        <p className="tiny muted">
          Os aparelhos pareados trocam as notas, os anexos e as mesas deste cofre direto pela rede local ou pela sua VPN pessoal. Nada passa por servidor nem pela internet.
        </p>
        <div className="setting-row">
          <div>
            <span className="small" style={{ fontWeight: 650 }}>{status.identity.name}</span>
            <span className="tiny faint">{PLATFORM_LABEL[status.identity.platform]} · id {shortDevice(status.identity.device)} · é como os outros aparelhos veem este</span>
          </div>
          <span className={`sync-status ${status.listening ? "ok" : "off"}`}>
            {status.listening ? <><CircleCheck size={14} aria-hidden="true" /> Aberto aos pareados</> : <><WifiOff size={14} aria-hidden="true" /> Sem par, nada escuta a rede</>}
          </span>
        </div>
      </section>

      <section className="card">
        <div className="settings-card-head row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <span className="section-title row"><Network size={16} /> Aparelhos pareados</span>
          <button className="btn" onClick={() => setAdding(true)}><Plus size={16} /> Adicionar aparelho</button>
        </div>
        {!status.peers.length && (
          <p className="tiny muted">Nenhum ainda. Abra “Adicionar aparelho” aqui e no outro aparelho, com o mesmo cofre e na mesma rede.</p>
        )}
        <ul className="sync-devices" style={{ padding: 0, margin: 0, listStyle: "none" }}>
          {status.peers.map((peer) => {
            const line = peerLine(peer, now)
            const Icon = TONE_ICON[line.tone]
            const open = expanded === peer.device
            return (
              <li key={peer.device}>
                <div className="sync-device">
                  <span className="sync-device-icon"><DeviceIcon platform={peer.platform} /></span>
                  <div className="sync-device-text">
                    <span className="sync-device-name">{peer.name} <small>{PLATFORM_LABEL[peer.platform]}</small></span>
                    <span className={`sync-status ${line.tone}`}><Icon size={14} aria-hidden="true" className={line.tone === "run" ? "sync-spin" : undefined} /> {line.text}</span>
                    {peer.addresses.length > 0 && <span className="tiny faint">{peer.addresses.map((address) => address.replace(/:30210$/, "")).join(" · ")}</span>}
                  </div>
                  <div className="sync-device-actions">
                    {peer.lastSync === null && <button className="btn sm" disabled={readOnly} onClick={() => setPreviewing(peer.device)}>Ver a prévia</button>}
                    <button className="icon-btn" aria-label={`Opções de ${peer.name}`} aria-expanded={open} onClick={() => { setExpanded(open ? null : peer.device); setForgetting(null) }}>
                      <Ellipsis size={18} />
                    </button>
                  </div>
                </div>
                {open && (
                  <div className="sync-device-more">
                    <div className="setting-row" style={{ borderTop: 0, padding: 0 }}>
                      <div>
                        <span className="small" style={{ fontWeight: 650 }}>Endereços conhecidos</span>
                        <span className="tiny faint">O app tenta primeiro o do farol, depois o último que funcionou.</span>
                      </div>
                    </div>
                    <ul>
                      {peer.addresses.length ? peer.addresses.map((address) => <li key={address} className="small" style={{ fontFamily: "var(--font-mono)" }}>{address}</li>) : <li className="tiny faint">Nenhum ainda.</li>}
                    </ul>
                    {forgetting === peer.device ? (
                      <Notice
                        tone="warn"
                        title={`Esquecer ${peer.name}?`}
                        actions={<>
                          <button className="btn sm danger" disabled={busy} onClick={() => run(() => service.forget(peer.device), `${peer.name} foi esquecido`)}><Trash2 size={14} /> Esquecer</button>
                          <button className="btn sm ghost" onClick={() => setForgetting(null)}>Cancelar</button>
                        </>}
                      >
                        Ele para de trocar arquivos com este aparelho. Nada é apagado nos dois cofres; para voltar, é preciso parear de novo.
                      </Notice>
                    ) : (
                      <div className="setting-row" style={{ padding: "10px 0 0" }}>
                        <div>
                          <span className="small" style={{ fontWeight: 650 }}>Esquecer este aparelho</span>
                          <span className="tiny faint">Ele para de trocar arquivos com este. Nada é apagado nos dois cofres.</span>
                        </div>
                        <button className="btn sm danger" onClick={() => setForgetting(peer.device)}><Trash2 size={14} /> Esquecer {peer.name}</button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <section className="card">
        <span className="section-title row settings-card-head"><RefreshCw size={16} /> Como sincroniza</span>
        <div className="setting-row">
          <div>
            <span className="small" style={{ fontWeight: 650 }}>Sincronizar sozinho</span>
            <span className="tiny faint">Com o app aberto, troca as mudanças logo que acontecem e confere a cada 10 minutos. Desligado, só com “Sincronizar agora”.</span>
          </div>
          <Switch on={sync.prefs.auto} label="Sincronizar sozinho" onChange={(value) => sync.setPref("auto", value)} />
        </div>
        <div className="setting-row">
          <div>
            <span className="small" style={{ fontWeight: 650 }}>Incluir as mesas do VTT</span>
            <span className="tiny faint">Mapas, tokens e cenas das mesas. Vale só para este aparelho: desligue no celular se faltar espaço.</span>
          </div>
          <Switch on={sync.prefs.includeWorlds} label="Incluir as mesas do VTT" onChange={(value) => sync.setPref("includeWorlds", value)} />
        </div>
        <div className="setting-row">
          <div>
            <span className="small" style={{ fontWeight: 650 }}>Aceitar a VPN pessoal</span>
            <span className="tiny faint">Tailscale ou ZeroTier: o endereço da VPN vale como se fosse da rede local. Desligado, só a rede local.</span>
          </div>
          <Switch on={sync.prefs.vpn} label="Aceitar a VPN pessoal" onChange={(value) => sync.setPref("vpn", value)} />
        </div>
        <div className="setting-row">
          <div>
            <span className="small" style={{ fontWeight: 650 }}>O que não viaja</span>
            <span className="tiny faint">Pastas ocultas (.obsidian, .git, .trash), os backups e as preferências de cada aparelho, como tema e atalhos.</span>
          </div>
        </div>
      </section>

      {status.problems.length > 0 && (
        <section className="card">
          <span className="section-title row settings-card-head"><TriangleAlert size={16} style={{ color: "var(--gold)" }} /> {status.problems.length === 1 ? "1 arquivo fica só neste aparelho" : `${status.problems.length} arquivos ficam só neste aparelho`}</span>
          <p className="tiny muted">Continuam aqui, só não vão para os outros. Resolvido o motivo, entram na próxima rodada.</p>
          <ul className="sync-list">
            {status.problems.slice(0, PROBLEMS_SHOWN).map((problem) => (
              <li key={problem.path}>
                <span className="small" style={{ fontWeight: 650 }}>{problem.path}</span>
                <span className="tiny faint">{problem.reason}</span>
              </li>
            ))}
          </ul>
          {status.problems.length > PROBLEMS_SHOWN && <p className="tiny faint">E mais {status.problems.length - PROBLEMS_SHOWN}.</p>}
        </section>
      )}

      {adding && <AddDeviceDialog onClose={() => setAdding(false)} onPaired={(device) => { setAdding(false); setPreviewing(device) }} />}
      {previewing && <FirstSyncDialog device={previewing} onClose={() => setPreviewing(null)} />}
    </>
  )
}
