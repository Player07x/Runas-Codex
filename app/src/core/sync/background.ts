import type { TrayStatus } from "../../platform/platform"
import type { SyncStatus } from "./service"
import { syncSummary, type OpenWorld } from "./summary"

/**
 * Sincronização em segundo plano no PC (21/12): com a janela fechada o app fica na bandeja, sincronizando. O ícone da
 * bandeja diz o mesmo que a linha de estado da tela e oferece “Sincronizar agora” quando o botão da tela também vale.
 */
export function trayStatus(status: SyncStatus | null, now: number, options: { readOnly: boolean; world?: OpenWorld | null }): TrayStatus | null {
  const summary = syncSummary(status, now, options.world ?? null)
  if (!summary || !status) return null
  return { title: summary.title, detail: summary.detail, syncNow: !options.readOnly && status.peers.some(peer => peer.lastSync !== null) }
}

/**
 * Ao parear o primeiro aparelho neste PC, a bandeja liga uma vez (decisão do dono, 21/12), para a sincronização não
 * parar quando a janela fecha. Quem já tinha par ao abrir o app não muda nada sozinho: a tela de Sincronização destaca
 * a opção. `before` é quantos pares havia na última leitura (`null`: a primeira desta sessão); `done`, se essa decisão
 * já foi tomada neste aparelho. `"mark"` só guarda que foi tomada.
 */
export function trayOnPairing(before: number | null, after: number, state: { trayOn: boolean; done: boolean }): "enable" | "mark" | null {
  if (state.done || after === 0) return null
  if (before === null) return "mark"
  if (before > 0) return null
  return state.trayOn ? "mark" : "enable"
}
