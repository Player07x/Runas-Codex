import type { BrowserWindow } from "electron"
import { describe, expect, it } from "vitest"
import { pairingLink } from "../../app/src/core/sync/pairing"
import { pairingLinkFrom } from "../src/main/deep-links"
import { DesktopSync, replyOf } from "../src/main/sync/desktop-sync"
import type { VaultService } from "../src/main/vault-service"

const link = pairingLink({ device: "a".repeat(64), name: "Notebook", token: "b".repeat(32), addresses: ["192.168.0.11:30210"] })

/** Janela de mentira: guarda o que foi executado e se veio para a frente. */
function fakeWindow() {
  const calls: string[] = [], scripts: string[] = []
  const window = {
    isDestroyed: () => false,
    isMinimized: () => true,
    restore: () => calls.push("restore"),
    show: () => calls.push("show"),
    focus: () => calls.push("focus"),
    webContents: { executeJavaScript: async (script: string) => { scripts.push(script) } },
  }
  return { window: window as unknown as BrowserWindow, calls, scripts }
}

describe("link runas://parear vindo do sistema", () => {
  it("acha o link de pareamento na linha de comando, nas duas formas que os sistemas entregam", () => {
    expect(pairingLinkFrom(["runas-codex", "--no-sandbox", link])).toBe(link)
    expect(pairingLinkFrom(["runas-codex", link.replace("runas://parear", "runas:parear")])).toBe(link.replace("runas://parear", "runas:parear"))
    expect(pairingLinkFrom(["runas-codex", "runas://abrir?nota=Notas%2Fa.md"])).toBeNull()
    expect(pairingLinkFrom(["runas-codex", `${link}&x=${"y".repeat(5000)}`])).toBeNull()
    expect(pairingLinkFrom(["https://parear.example/?a=1"])).toBeNull()
  })

  it("traz a janela para a frente e entrega o link à tela como o evento runas-codex:parear", async () => {
    const { window, calls, scripts } = fakeWindow()
    new DesktopSync({ window: () => window, vault: {} as VaultService }).deliverLink(link)
    expect(calls).toEqual(["restore", "show", "focus"])
    expect(scripts).toEqual([`window.dispatchEvent(new CustomEvent("runas-codex:parear", { detail: ${JSON.stringify(link)} }))`])
  })

  it("ignora link fora do formato ou de endereço público, e no smoke não mostra a janela", () => {
    const { window, calls, scripts } = fakeWindow()
    const sync = new DesktopSync({ window: () => window, vault: {} as VaultService })
    sync.deliverLink("runas://parear?d=x")
    sync.deliverLink(pairingLink({ device: "a".repeat(64), name: "X", token: "b".repeat(32), addresses: ["8.8.8.8:30210"] }))
    expect(scripts).toEqual([])
    new DesktopSync({ window: () => window, vault: {} as VaultService, smoke: true }).deliverLink(link)
    expect(calls).toEqual([])
    expect(scripts).toHaveLength(1)
  })
})

describe("resposta da janela a um pedido de um par", () => {
  it("aceita mensagem e arquivo no formato e recusa o resto como erro do servidor", () => {
    expect(replyOf({ status: 200, body: { ok: true } })).toEqual({ status: 200, body: { ok: true } })
    const file = { path: "Notas/a.md", hash: "c".repeat(64), size: 3, mtime: 1.5 }
    expect(replyOf({ status: 200, file })).toEqual({ status: 200, file })
    const broken = { status: 500, body: { error: "bad-request", protocol: 1 } }
    expect(replyOf(null)).toEqual(broken)
    expect(replyOf({ status: 200, file: { ...file, hash: "zz" } })).toEqual(broken)
    expect(replyOf({ status: 206, file })).toEqual(broken)
    expect(replyOf({ status: 99, body: {} })).toEqual(broken)
  })
})
