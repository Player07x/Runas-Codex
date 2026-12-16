import { describe, expect, it } from "vitest"
import { publicPendingMessage } from "./link-test"

describe("espera pelo endereço do link público", () => {
  const pending = { host: "a-a.trycloudflare.com", since: 0 }

  it("diz há quanto tempo espera e que o link aparece sozinho", () => {
    expect(publicPendingMessage(pending, 20_000, false)).toContain("esperando há menos de 1 min")
    const later = publicPendingMessage(pending, 7 * 60_000 + 5000, false)
    expect(later).toContain("esperando há 7 min")
    expect(later).toContain("aparecem aqui sozinhos")
    expect(later).not.toContain("Tailscale")
  })

  it("lembra do Tailscale Funnel só quando ele está instalado", () => {
    expect(publicPendingMessage(pending, 60_000, true)).toContain("Tailscale Funnel")
  })
})
