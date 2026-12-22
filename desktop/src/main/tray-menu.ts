import type { MenuItemConstructorOptions } from "electron"
import type { TrayStatus } from "../../../app/src/platform/platform"

export type { TrayStatus }

/** O que chega da janela: só texto curto e o botão; fora do formato, a bandeja deixa de mostrar a sincronização. */
export function trayStatusOf(value: unknown): TrayStatus | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const item = value as Record<string, unknown>
  const text = (part: unknown) => (typeof part === "string" ? part.replace(/\s+/g, " ").trim().slice(0, 120) : "")
  const title = text(item.title)
  return title ? { title, detail: text(item.detail), syncNow: item.syncNow === true } : null
}

/** A dica ao passar o mouse. Sem sincronização, fala só dos lembretes, como antes. */
export function trayTooltip(status: TrayStatus | null): string {
  return status ? `Runas-Codex — ${status.title}${status.detail ? ` · ${status.detail}` : ""}` : "Runas-Codex — Agenda e lembretes ativos"
}

export function trayMenu(status: TrayStatus | null, actions: { open(): void; syncNow(): void; quit(): void }): MenuItemConstructorOptions[] {
  const sync: MenuItemConstructorOptions[] = status
    ? [
        { type: "separator" },
        // No Linux (AppIndicator) a dica não aparece: o estado fica no menu, numa linha que não se clica.
        { label: status.detail ? `${status.title} · ${status.detail}` : status.title, enabled: false },
        ...(status.syncNow ? [{ label: "Sincronizar agora", click: () => actions.syncNow() }] : []),
      ]
    : []
  return [
    { label: "Abrir Runas-Codex", click: () => actions.open() },
    ...sync,
    { type: "separator" },
    { label: "Sair do Runas-Codex", click: () => actions.quit() },
  ]
}
