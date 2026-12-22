import { describe, expect, it, vi } from "vitest"

// O `app` do Electron só pelo que a segunda abertura usa: a trava de cópia única e os eventos.
const fakeApp = vi.hoisted(() => {
  const { EventEmitter: Emitter } = require("node:events") as typeof import("node:events")
  return Object.assign(new Emitter(), { requestSingleInstanceLock: () => true, isPackaged: false })
})
vi.mock("electron", () => ({ app: fakeApp }))

import { bringToFront, DeepLinks, trayStartRequested } from "../src/main/deep-links"
import { trayMenu, trayStatusOf, trayTooltip } from "../src/main/tray-menu"

function fakeWindow(state: { minimized?: boolean } = {}) {
  const calls: string[] = []
  const window = {
    isMinimized: () => state.minimized === true,
    isDestroyed: () => false,
    restore: () => { calls.push("restore") },
    show: () => { calls.push("show") },
    focus: () => { calls.push("focus") },
  }
  return { window, calls }
}

describe("abrir o app de novo com a janela na bandeja", () => {
  it("mostra a janela escondida, e não só foca", () => {
    const { window, calls } = fakeWindow()
    bringToFront(window)
    expect(calls).toEqual(["show", "focus"])
    const minimized = fakeWindow({ minimized: true })
    bringToFront(minimized.window)
    expect(minimized.calls).toEqual(["restore", "show", "focus"])
  })

  it("a segunda cópia do app traz a janela de volta; a do login (--bandeja) não", () => {
    const { window, calls } = fakeWindow()
    const links = new DeepLinks(() => window as never, () => undefined, () => undefined)
    expect(links.claim()).toBe(true)
    fakeApp.emit("second-instance", {}, ["runas-codex"])
    expect(calls).toEqual(["show", "focus"])
    calls.length = 0
    fakeApp.emit("second-instance", {}, ["runas-codex", "--bandeja"])
    expect(calls).toEqual([])
  })

  it("reconhece --bandeja só inteiro", () => {
    expect(trayStartRequested(["runas-codex", "--bandeja"])).toBe(true)
    expect(trayStartRequested(["runas-codex", "--bandeja=sim"])).toBe(false)
  })
})

describe("estado da sincronização na bandeja", () => {
  it("aceita só texto curto da janela", () => {
    expect(trayStatusOf({ title: "Sincronizado", detail: "há 5 min · Celular", syncNow: true })).toEqual({ title: "Sincronizado", detail: "há 5 min · Celular", syncNow: true })
    expect(trayStatusOf({ title: "x".repeat(500), detail: 3 })).toEqual({ title: "x".repeat(120), detail: "", syncNow: false })
    expect(trayStatusOf({ title: "" })).toBeNull()
    expect(trayStatusOf(null)).toBeNull()
    expect(trayStatusOf(["Sincronizado"])).toBeNull()
  })

  it("a dica fala da sincronização, ou só dos lembretes sem ela", () => {
    expect(trayTooltip({ title: "Nenhum aparelho por perto", detail: "Em dia até hoje às 14:00", syncNow: true })).toBe("Runas-Codex — Nenhum aparelho por perto · Em dia até hoje às 14:00")
    expect(trayTooltip(null)).toBe("Runas-Codex — Agenda e lembretes ativos")
  })

  it("o menu mostra o estado numa linha que não se clica e tem “Sincronizar agora”", () => {
    const actions = { open: vi.fn(), syncNow: vi.fn(), quit: vi.fn() }
    const menu = trayMenu({ title: "Sincronizado", detail: "há 5 min · Celular", syncNow: true }, actions)
    expect(menu.map(item => item.label ?? item.type)).toEqual(["Abrir Runas-Codex", "separator", "Sincronizado · há 5 min · Celular", "Sincronizar agora", "separator", "Sair do Runas-Codex"])
    expect(menu[2]!.enabled).toBe(false)
    menu[3]!.click!(undefined as never, undefined, undefined as never)
    expect(actions.syncNow).toHaveBeenCalledOnce()
  })

  it("sem sincronização, ou antes da primeira rodada, o menu fica sem o botão", () => {
    const actions = { open: vi.fn(), syncNow: vi.fn(), quit: vi.fn() }
    expect(trayMenu(null, actions).map(item => item.label ?? item.type)).toEqual(["Abrir Runas-Codex", "separator", "Sair do Runas-Codex"])
    expect(trayMenu({ title: "Falta a primeira rodada", detail: "com Celular: veja a prévia", syncNow: false }, actions).some(item => item.label === "Sincronizar agora")).toBe(false)
  })
})
