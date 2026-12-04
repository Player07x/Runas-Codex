import { useEffect, useState } from "react"
import QRCode from "qrcode"
import { Check, CircleCheck, CirclePause, Lock, QrCode, RefreshCw, ShieldCheck, Wifi } from "lucide-react"
import { formatCode } from "../../core/sync/pairing"
import type { DeviceId } from "../../core/sync/types"
import { Notice } from "../kit/Layout"
import { Modal, useToast } from "../ui"
import { PairByAddress } from "./SyncAddresses"
import { useSync } from "./SyncProvider"
import { DeviceIcon, PLATFORM_LABEL } from "./SyncSettings"
import "./sync.css"

/**
 * “Adicionar aparelho” (U128). Aberta, este aparelho é anfitrião: mostra o QR e aparece na rede com o nome. Tocar num
 * aparelho da lista vira convidado. Os dois mostram o mesmo código de 6 dígitos e cada um confirma. Fechar a janela
 * fecha o pareamento.
 */
export function AddDeviceDialog({ onClose, onPaired }: { onClose: () => void; onPaired: (device: DeviceId) => void }) {
  const { service, status } = useSync()
  const toast = useToast()
  const [qr, setQr] = useState<string | null>(null)
  const pairing = status?.pairing ?? null

  useEffect(() => {
    if (!service) return
    // Já pareando como convidado (o link do QR): a janela só acompanha, sem abrir este aparelho como anfitrião.
    if (service.status().pairing?.role !== "guest") service.openPairing().catch((error: unknown) => toast.error(error))
    return () => { void service.closePairing() }
  }, [service, toast])

  const link = pairing?.stage === "open" ? pairing.link : null
  useEffect(() => {
    if (!link) return
    let current = true
    QRCode.toDataURL(link, { width: 440, margin: 1, errorCorrectionLevel: "M" }).then((url) => { if (current) setQr(url) }, () => { if (current) setQr(null) })
    return () => { current = false }
  }, [link])

  if (!service || !status) return null
  const answer = (accept: boolean) => service.answerPairing(accept).catch((error: unknown) => toast.error(error))
  const again = () => service.openPairing().catch((error: unknown) => toast.error(error))

  let body
  let footer = <button className="btn" onClick={onClose}>Fechar</button>
  if (pairing?.stage === "connecting") {
    body = <p className="small muted row"><RefreshCw size={16} className="sync-spin" aria-hidden="true" /> Conectando{pairing.other ? ` com ${pairing.other}` : ""}…</p>
  } else if (pairing?.stage === "comparing") {
    const other = pairing.other
    body = (
      <>
        <div className="sync-device" style={{ borderTop: 0, padding: 0 }}>
          <span className="sync-device-icon"><DeviceIcon platform={other.platform} /></span>
          <div className="sync-device-text">
            <span className="sync-device-name">{other.name} <small>{PLATFORM_LABEL[other.platform]}</small></span>
            <span className="tiny faint">Conexão cifrada aberta</span>
          </div>
          <span />
        </div>
        <div className="sync-code-box">
          <strong>Confira o código</strong>
          <p className="sync-code">{formatCode(pairing.code)}</p>
          <p className="small muted" style={{ maxWidth: "44ch" }}>{other.name} mostra o mesmo número? Confirme só se os seis dígitos forem iguais nas duas telas.</p>
        </div>
        <ul className="sync-confirms">
          <li className="row small">{pairing.mine ? <CircleCheck size={16} style={{ color: "var(--green)" }} aria-hidden="true" /> : <CirclePause size={16} style={{ color: "var(--cyan)" }} aria-hidden="true" />} Este aparelho: <span className="muted">{pairing.mine ? "confirmou" : "esperando você"}</span></li>
          <li className="row small">{pairing.theirs ? <CircleCheck size={16} style={{ color: "var(--green)" }} aria-hidden="true" /> : <CirclePause size={16} style={{ color: "var(--faint)" }} aria-hidden="true" />} {other.name}: <span className="muted">{pairing.theirs ? "já confirmou" : "ainda não confirmou"}</span></li>
        </ul>
        <Notice tone="info" title="Números diferentes?">Alguém pode estar no meio da conexão. Toque em “São diferentes”: nada é pareado e você pode tentar de novo.</Notice>
      </>
    )
    footer = (
      <>
        <button className="btn" disabled={pairing.mine} onClick={() => void answer(false)}>São diferentes</button>
        <button className="btn primary" disabled={pairing.mine} onClick={() => void answer(true)}>
          <Check size={16} /> {pairing.mine ? `Esperando ${other.name}…` : "Os números são iguais"}
        </button>
      </>
    )
  } else if (pairing?.stage === "paired") {
    const other = pairing.other
    body = (
      <Notice tone="ok" title={`Pareado com ${other.name}`}>
        Os dois ainda não trocaram nenhum arquivo. Antes da primeira sincronização, veja a prévia do que vai acontecer.
      </Notice>
    )
    footer = (
      <>
        <button className="btn" onClick={onClose}>Agora não</button>
        <button className="btn primary" onClick={() => onPaired(other.device)}>Ver a prévia</button>
      </>
    )
  } else if (pairing?.stage === "failed") {
    body = <Notice tone="danger" title="Não pareou">{pairing.error}</Notice>
    footer = (
      <>
        <button className="btn" onClick={onClose}>Fechar</button>
        <button className="btn primary" onClick={() => void again()}>Tentar de novo</button>
      </>
    )
  } else {
    body = (
      <>
        <p className="small muted" style={{ maxWidth: "68ch" }}>Abra esta mesma tela no outro aparelho, com o mesmo cofre e na mesma rede (ou na VPN pessoal). Depois é só escolher um dos caminhos.</p>
        <div className="sync-pair">
          <section aria-labelledby="sync-qr-title">
            <strong id="sync-qr-title" className="row"><QrCode size={16} aria-hidden="true" /> Celular: ler o QR</strong>
            {qr ? <img className="sync-qr" src={qr} alt="Código QR para parear com este aparelho" /> : <p className="tiny muted">Preparando o QR…</p>}
            <p className="tiny muted">Aponte a câmera do celular. O link abre o Runas-Codex já pareando; o app não pede acesso à câmera.</p>
            <p className="tiny faint">Vale uma vez, por 10 minutos, enquanto esta janela estiver aberta.</p>
          </section>
          <section aria-labelledby="sync-lan-title">
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <strong id="sync-lan-title" className="row"><Wifi size={16} aria-hidden="true" /> Na mesma rede</strong>
              <span className="sync-status run"><RefreshCw size={14} className="sync-spin" aria-hidden="true" /> Procurando…</span>
            </div>
            <ul className="sync-devices" style={{ padding: 0, margin: 0, listStyle: "none" }} aria-live="polite">
              {status.discovered.map((item) => (
                <li key={item.device} className="sync-device">
                  <span className="sync-device-icon"><DeviceIcon platform={item.platform} /></span>
                  <div className="sync-device-text">
                    <span className="sync-device-name">{item.name} <small>{PLATFORM_LABEL[item.platform]}</small></span>
                    <span className="tiny faint">{item.address.replace(/:30210$/, "")}</span>
                  </div>
                  <button className="btn sm" onClick={() => void service.pair({ device: item.device, address: item.address, name: item.name }).catch((error: unknown) => toast.error(error))}>Parear</button>
                </li>
              ))}
            </ul>
            <p className="tiny faint">Só aparecem aparelhos com esta tela aberta agora. Enquanto ela está aberta, este aparelho aparece como “{status.identity.name}” para eles.</p>
          </section>
          {service.canTypeAddress && <PairByAddress own={pairing?.stage === "open" ? pairing.addresses : []} />}
        </div>
        <p className="tiny faint row"><Lock size={14} aria-hidden="true" /> A conexão é cifrada e só aceita aparelhos pareados.</p>
      </>
    )
  }

  return (
    <Modal title={<span className="row"><ShieldCheck size={16} aria-hidden="true" /> Adicionar aparelho</span>} onClose={onClose} footer={footer} wide>
      <div className="stack-lg">{body}</div>
    </Modal>
  )
}
