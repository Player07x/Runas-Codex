import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { TomeWikiPanel } from "./TomeWikiPanel"
import { chapterSecrets } from "../core/tome-secrets"
import { VaultIndex } from "../core/vault-index"
import { VaultView, type VaultState } from "../platform/VaultProvider"

vi.mock("../platform/index", async () => ({ platform: (await import("../platform/memory-platform")).createMemoryPlatform() }))

// Texto inventado para o teste.
const chapter = "---\ntipo: capitulo\nstatus: rascunho\ntome: abcdefghijkl\n---\n# O porto\n\nO navio chega em [[Farol]].\n\n> [!segredo] O traidor\n> O capitão vende mapas.\n"
const files: Record<string, string> = {
  "Livros/Mar/Porto.md": chapter,
  "Notas/Farol.md": "# Farol\n",
  "Notas/Diário.md": "Hoje li [[Porto]] de novo.\n",
}

function render() {
  const index = new VaultIndex(Object.entries(files).map(([p, text]) => ({ path: p, size: text.length, mtime: 1 })), files)
  const vault = { index, version: 1, info: { name: "Teste", path: "/teste", readOnly: false }, config: { types: {} } } as unknown as VaultState
  return renderToStaticMarkup(
    <VaultView value={vault}>
      <TomeWikiPanel index={index} path="Livros/Mar/Porto.md" readOnly={false} secrets={chapterSecrets(chapter)} onRefresh={() => {}}
        onOpen={() => {}} onCreate={() => {}} onSetProperty={async () => {}} onGoTo={() => true} />
    </VaultView>,
  )
}

describe("aba Wiki do Tome", () => {
  it("conta quem menciona o capítulo, as propriedades sem a `tome` e os segredos", () => {
    const html = render()
    expect(html).toContain('aria-label="Links, 1"')
    expect(html).toContain('aria-label="Propriedades, 2"')
    expect(html).toContain('aria-label="Segredos, 1"')
  })

  it("abre em Links: quem menciona e para onde o capítulo aponta, sem o campo de apelidos", () => {
    const html = render()
    expect(html).toContain('data-backlink="Notas/Diário.md"')
    expect(html).toContain("Farol")
    expect(html).not.toContain("note-aliases")
  })
})
