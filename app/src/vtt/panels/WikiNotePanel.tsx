import { useMemo, useState } from "react"
import { ArrowLeft, ExternalLink, X } from "lucide-react"
import { Markdown } from "../../components/Markdown"
import { NoteSetContext } from "../../lib/note-set"
import { noteRoute, vaultNoteSet } from "../../lib/vault-notes"
import { useOptionalVault } from "../../platform/VaultProvider"
import { noteBody } from "../../core/sections"
import { calendarFor } from "../../core/wiki"
import { Infobox } from "../../screens/wiki/Infobox"
import "../../screens/wiki/wiki.css"

/**
 * A nota da Wiki de um token, lida dentro do VTT (19/12): a ficha, o texto inteiro e os trechos do mestre, sem sair da
 * cena. Só leitura; “Abrir na Wiki” leva para a edição. Os links da nota abrem a outra nota aqui mesmo, com “Voltar”.
 * Só o mestre com o cofre aberto chega aqui: o mestre remoto e os jogadores não têm o cofre.
 */
export function WikiNotePanel({ path, onOpenUrl, onShowToken, onClose }: { path: string; onOpenUrl: (url: string) => void; onShowToken: () => void; onClose: () => void }) {
  const vault = useOptionalVault()
  // A pilha das notas abertas pelos links; a primeira é a do token.
  const [trail, setTrail] = useState<string[]>([path])
  const [secrets, setSecrets] = useState(true)
  const current = trail.at(-1)!
  const index = vault?.index ?? null
  const note = index?.note(current) ?? null
  const set = useMemo(() => (index ? { ...vaultNoteSet(index, current, {}, vault?.platform), openNote: (next: string) => setTrail((list) => (list.at(-1) === next ? list : [...list, next])) } : null), [index, current, vault?.platform, vault?.version])
  const calendar = useMemo(() => {
    const ref = index ? calendarFor(index, current) : null
    return ref && "calendar" in ref ? ref.calendar : null
  }, [index, current, vault?.version])
  // O título já está no topo: o `# Título` do começo do texto não se repete (como no artigo apresentado aos jogadores).
  const body = useMemo(() => {
    if (!note) return ""
    const text = noteBody(note.text).replace(/^\s+/, "")
    const first = /^#\s+(.+)\n?/.exec(text)
    return first && first[1]!.trim().toLocaleLowerCase("pt-BR") === note.name.trim().toLocaleLowerCase("pt-BR") ? text.slice(first[0].length) : text
  }, [note])

  return (
    <section className="properties rail vtt-wiki-note" aria-label={`Nota da Wiki: ${note?.name ?? current}`}>
      <div className="vtt-wiki-note-tabs" role="tablist" aria-label="Token e nota">
        <button role="tab" aria-selected="false" onClick={onShowToken}>Token</button>
        <button role="tab" aria-selected="true" className="active">Nota</button>
        <button className="icon-toggle" aria-label="Fechar a nota" onClick={onClose}><X size={15} /></button>
      </div>
      <div className="vtt-wiki-note-bar">
        {trail.length > 1 && <button className="ghost" onClick={() => setTrail((list) => list.slice(0, -1))}><ArrowLeft size={14} /> Voltar</button>}
        <span className="vtt-wiki-note-where small muted">{current.replace(/\.md$/i, "").split("/").slice(0, -1).join(" › ")}</span>
        <button className={`ghost vtt-wiki-note-secrets ${secrets ? "active" : ""}`} aria-pressed={secrets} title="Mostrar ou esconder os trechos só do mestre (para compartilhar a tela)" onClick={() => setSecrets((value) => !value)}>Trechos do mestre</button>
        <button className="ghost" onClick={() => onOpenUrl(`#${noteRoute(current)}`)}>Abrir na Wiki <ExternalLink size={13} /></button>
      </div>
      {!note || !set
        ? <p className="small muted vtt-wiki-note-body">A nota “{current}” não está no cofre (foi renomeada ou apagada?).</p>
        : <article className="vtt-wiki-note-body">
          <h1 className="vtt-wiki-note-title">{note.name}</h1>
          <NoteSetContext.Provider value={set}>
            <Infobox note={note} calendar={calendar} calendars={calendar ? [calendar] : []} readOnly hideToken onSet={async () => undefined} />
            {body.trim() ? <Markdown key={`${current}:${secrets}`} source={body} showSecrets={secrets} /> : <p className="small muted">A nota não tem texto ainda.</p>}
          </NoteSetContext.Provider>
        </article>}
    </section>
  )
}
