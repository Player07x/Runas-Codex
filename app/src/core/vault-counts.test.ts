import { describe, expect, it } from "vitest"
import { leftVtt } from "./vault-counts"

describe("contagem de mesas na barra lateral (1.11, D3)", () => {
  it("relê as mesas só ao sair do VTT, não a cada troca de rota", () => {
    expect(leftVtt("#/vtt/mesa/a", "#/notas")).toBe(true)
    expect(leftVtt("#/vtt", "#/")).toBe(true)
    expect(leftVtt("#/notas", "#/agenda")).toBe(false)
    expect(leftVtt("#/notas", "#/vtt")).toBe(false)
    expect(leftVtt("#/vtt", "#/vtt/mesa/a")).toBe(false)
    expect(leftVtt("#/vttx", "#/notas")).toBe(false)
  })
})
