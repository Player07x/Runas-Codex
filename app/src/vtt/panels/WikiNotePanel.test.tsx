import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { WikiNotePanel } from "./WikiNotePanel"
import { VaultIndex } from "../../core/vault-index"
import { VaultView, type VaultState } from "../../platform/VaultProvider"

vi.mock("../../platform/index", async () => ({ platform: (await import("../../platform/memory-platform")).createMemoryPlatform() }))

// Texto inventado para o teste.
const files: Record<string, string> = {
  "Wikis/Teste/Personagens/Ana Barqueira.md": "---\ntipo: personagem\nocupacao: Barqueira\n---\n# Ana Barqueira\n\nLeva quem paga com [[Bruno Ferreiro|uma história]].\n\n> [!segredo]\n> Sabe onde o mapa foi escondido.\n",
  "Wikis/Teste/Personagens/Bruno Ferreiro.md": "# Bruno Ferreiro\n\nFerreiro da vila.\n",
}

function painel(path: string) {
  const index = new VaultIndex(Object.entries(files).map(([p, text]) => ({ path: p, size: text.length, mtime: 1 })), files)
  const vault = { index, version: 1, info: { name: "Teste", path: "/teste", readOnly: false }, platform: { fileUrl: () => null, openFile: async () => undefined } } as unknown as VaultState
  return renderToStaticMarkup(<VaultView value={vault}><WikiNotePanel path={path} onOpenUrl={() => undefined} onShowToken={() => undefined} onClose={() => undefined} /></VaultView>)
}

describe("nota da Wiki dentro do VTT", () => {
  it("mostra o título uma vez, a ficha, o texto com os links e o trecho do mestre", () => {
    const html = painel("Wikis/Teste/Personagens/Ana Barqueira.md")
    expect(html.match(/Ana Barqueira<\/h1>/g)).toHaveLength(1)
    expect(html).toContain("<dt>Ocupação</dt><dd><div class=\"md inline-md\"><p>Barqueira</p>")
    expect(html).toContain("uma história</a>")
    expect(html).toContain("Sabe onde o mapa foi escondido.")
    expect(html).toContain("Abrir na Wiki")
    // Só leitura: a ficha não oferece editar nem o “Token para a mesa”.
    expect(html).not.toContain("Token para a mesa")
  })

  it("avisa quando a nota do token sumiu do cofre", () => {
    expect(painel("Wikis/Teste/Sumiu.md")).toContain("não está no cofre")
  })
})
