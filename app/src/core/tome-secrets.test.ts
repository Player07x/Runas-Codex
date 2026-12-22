import { describe, expect, it } from "vitest"
import { chapterSecrets } from "./tome-secrets"

// Texto inventado para o teste.
describe("segredos do mestre num capítulo", () => {
  it("acha cada callout de segredo com o título e a seção", () => {
    const md = [
      "---", "tipo: capitulo", "---",
      "> [!segredo] Fora de qualquer seção", "> Antes do primeiro título.",
      "# O porto",
      "Texto comum.",
      "> [!segredo]- O contrabandista",
      "> O capitão do porto",
      "> recebe propina.",
      "",
      "> [!nota] Não é segredo",
      "> Só uma nota.",
      "## A torre",
      "> [!SECRET]",
      "> A torre está vazia.",
    ].join("\r\n")
    expect(chapterSecrets(md)).toEqual([
      { title: "Fora de qualquer seção", text: "Antes do primeiro título.", heading: null },
      { title: "O contrabandista", text: "O capitão do porto recebe propina.", heading: "O porto" },
      { title: "", text: "A torre está vazia.", heading: "A torre" },
    ])
  })

  it("ignora o que está dentro de um bloco de código", () => {
    const md = "# Exemplo\n\n```md\n> [!segredo] Só um exemplo\n> não é segredo\n```\n"
    expect(chapterSecrets(md)).toEqual([])
  })
})
