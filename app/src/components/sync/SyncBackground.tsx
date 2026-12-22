import { MonitorDown } from "lucide-react"
import { DesktopTraySettings, useTrayOn } from "../../platform/DesktopTray"
import { useVault } from "../../platform/VaultProvider"
import { Notice } from "../kit/Layout"
import { useSync } from "./SyncProvider"

/**
 * Configurações › Sincronização › Em segundo plano (PC): a mesma chave da bandeja do cartão Agenda e lembretes, e abrir
 * com o sistema. Quem tem par e a bandeja desligada vê o aviso de que a sincronização para quando a janela fecha.
 */
export function SyncBackground() {
  const { platform } = useVault()
  const sync = useSync()
  const on = useTrayOn()
  if (!platform.setTrayEnabled) return null
  const paired = (sync.status?.peers.length ?? 0) > 0
  return (
    <section className="card">
      <span className="section-title row settings-card-head"><MonitorDown size={16} /> Em segundo plano</span>
      {paired && !on ? (
        <Notice title="A sincronização para quando a janela fecha">
          Ligue “Continuar na bandeja ao fechar a janela” para este computador seguir sincronizando com os aparelhos pareados, mesmo sem a janela aberta.
        </Notice>
      ) : (
        <p className="tiny muted">
          {sync.prefs.auto
            ? "Com a bandeja ligada, fechar a janela deixa o app no ícone da bandeja, sincronizando sozinho. O menu do ícone mostra como está e tem “Sincronizar agora”."
            : "“Sincronizar sozinho” está desligado: nem com a janela aberta o app sincroniza sozinho. A bandeja ainda mantém os lembretes."}
        </p>
      )}
      <DesktopTraySettings />
    </section>
  )
}
