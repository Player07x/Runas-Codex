import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { VERSAO } from "@runas/tome"
import { TomeScreen } from "./TomeScreen"
import { VaultIndex } from "../core/vault-index"
import { VaultView, type VaultState } from "../platform/VaultProvider"

// Os testes rodam sem navegador: a plataforma do app é a em memória.
vi.mock("../platform/index", async () => ({ platform: (await import("../platform/memory-platform")).createMemoryPlatform() }))

// Texto inventado para o teste (nada dos livros do cofre).
const files: Record<string, string> = {
  "Livros/Exemplo/Capitulo 1.md": "# Teste do Tome\n\nO farol acendeu às sete horas.\n",
  "Notas/Com tome.md": "---\ntome: abc123DEF456\n---\nUma nota ligada a um auxiliar.\n",
  "Notas/Solta.md": "Uma nota qualquer.\n",
}

function comCofre(path?: string) {
  const index = new VaultIndex(Object.entries(files).map(([p, text]) => ({ path: p, size: text.length, mtime: 1 })), files)
  // Só o que a tela lê do `useVault()`.
  const vault = { index, version: 1, info: { name: "Teste", path: "/teste", readOnly: false }, save: async () => undefined } as unknown as VaultState
  return renderToStaticMarkup(<VaultView value={vault}><TomeScreen path={path} /></VaultView>)
}

describe("Runas-Tome no Codex", () => {
  it("sem cofre, mostra o Tome instalado pela Release, com a versão e um título só", () => {
    const html = renderToStaticMarkup(<TomeScreen />)
    expect(html).toContain("Runas-Tome</h1>")
    expect(html).toContain(VERSAO)
    expect(html).toContain("Runas-Codex")
    // Um título só na tela: o do Codex (o Tome não traz o seu).
    expect(html.match(/<h1/g)).toHaveLength(1)
  })

  it("lista os capítulos que abrem no Tome: os de Livros e os com a propriedade tome", () => {
    const html = comCofre()
    expect(html).toContain('href="#/tome/Livros%2FExemplo%2FCapitulo%201.md"')
    expect(html).toContain('href="#/tome/Notas%2FCom%20tome.md"')
    expect(html).not.toContain("Solta")
    // A versão do editor instalado fica no cabeçalho (o smoke do desktop a confere).
    expect(html).toContain(`data-tome-versao="">${VERSAO}</span>`)
  })

  it("abre o capítulo pela rota e recusa a nota que não é capítulo", () => {
    const capitulo = comCofre("Livros/Exemplo/Capitulo 1.md")
    // Sem o cabeçalho “Prévia”: enquanto abre, a tela diz o quê; o nome vai para a trilha da barra do livro do Tome.
    expect(capitulo).not.toContain("Prévia")
    expect(capitulo).not.toContain("prévia")
    expect(capitulo).toContain("Abrindo o capítulo…")
    // A plataforma deste teste não grava o auxiliar: a tela avisa em vez de oferecer Salvar.
    expect(capitulo).toContain("Sem gravação do Tome")
    expect(comCofre("Notas/Solta.md")).toContain("Esta nota não é um capítulo")
    expect(comCofre("Livros/Sumiu.md")).toContain("Capítulo não encontrado")
  })
})
