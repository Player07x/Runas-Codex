import { TomeApp } from "@runas/tome"
import "@runas/tome/estilo.css"
import { Notice, PageHeader } from "../components/kit/Layout"

/**
 * Prévia do Runas-Tome (ADR 0041), aberta pela paleta de comandos. Por enquanto só mostra que o Codex instalou o
 * pacote do Tome pela Release; os livros continuam em Livros até a migração.
 */
export function TomeScreen() {
  return (
    <div className="page">
      <PageHeader eyebrow="Prévia" title="Runas-Tome" />
      <Notice title="Em construção">
        Os livros continuam em Livros. Esta tela só mostra que o editor novo está instalado; editar direto nas páginas
        chega nas próximas versões.
      </Notice>
      <TomeApp anfitriao="codex" />
    </div>
  )
}
