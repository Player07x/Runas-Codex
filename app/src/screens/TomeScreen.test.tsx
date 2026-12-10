import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { VERSAO } from "@runas/tome"
import { TomeScreen } from "./TomeScreen"

describe("prévia do Runas-Tome", () => {
  it("mostra a tela do Tome instalado pela Release, com a versão e o título da tela", () => {
    const html = renderToStaticMarkup(<TomeScreen />)
    expect(html).toContain("Runas-Tome</h1>")
    expect(html).toContain(VERSAO)
    expect(html).toContain("Runas-Codex")
    // Um título só na tela: o do Codex (o Tome não traz o seu).
    expect(html.match(/<h1/g)).toHaveLength(1)
  })
})
