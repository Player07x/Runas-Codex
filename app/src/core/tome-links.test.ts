import { describe, expect, it } from "vitest"
import { createMemoryPlatform } from "../platform/memory-platform"
import { VaultIndex } from "./vault-index"
import { nameKey, resolveTomeLink, tomeLinkNames } from "./tome-links"

const CAPITULO = "Livros/Exemplo/Capitulo 1.md"

async function cofre(files: Record<string, string>) {
  const platform = createMemoryPlatform()
  const index = new VaultIndex()
  for (const [path, text] of Object.entries(files)) index.set(await platform.writeText(path, text, null), text)
  return index
}

describe("links do cofre no Tome", () => {
  it("liga os nomes e apelidos dos artigos da Wiki, sem o capítulo, os nomes curtos e o resto do cofre", async () => {
    const index = await cofre({
      [CAPITULO]: "",
      "Wikis/Mundo/Forja de Brokk.md": "---\naliases: [A Forja, Fo]\n---\n# Forja\n",
      "Wikis/Mundo/Eu.md": "",
      "Wikis/Outro/Pessoas/Forja de Brokk.md": "",
      "Notas/Diário de hoje.md": "",
    })
    const nomes = tomeLinkNames(index.allNotes(), CAPITULO)
    expect(nomes.names.sort()).toEqual(["A Forja", "Forja de Brokk"])
    expect(nomes.pathOf("forja  de brokk")).toBe("Wikis/Mundo/Forja de Brokk.md")
    expect(nomes.pathOf("a forja")).toBe("Wikis/Mundo/Forja de Brokk.md")
    expect(nomes.pathOf("Diário de hoje")).toBeUndefined()
    expect(nameKey(" Forja de  BROKK ")).toBe("forja de brokk")
  })

  it("resolve o [[link]] pelo índice, com o #título à parte", async () => {
    const index = await cofre({ [CAPITULO]: "", "Wikis/Mundo/Loki.md": "# Loki\n\n## Truques\n" })
    expect(resolveTomeLink(index, "Loki", CAPITULO)).toEqual({ path: "Wikis/Mundo/Loki.md" })
    expect(resolveTomeLink(index, "Wikis/Mundo/Loki#Truques", CAPITULO)).toEqual({ path: "Wikis/Mundo/Loki.md", subpath: "#Truques" })
    expect(resolveTomeLink(index, "Thor", CAPITULO)).toBeNull()
    expect(resolveTomeLink(index, "#Truques", CAPITULO)).toBeNull()
  })
})
