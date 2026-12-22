import { useState } from "react"
import { Link2, Lock, Tags } from "lucide-react"
import { PanelTabs, TabPanel } from "../components/kit/PanelTabs"
import { LinksPanel, PropertiesPanel } from "../components/vault/VaultPanels"
import type { PropertyValue } from "../core/properties"
import type { ChapterSecret } from "../core/tome-secrets"
import type { VaultIndex } from "../core/vault-index"
import "./tome-wiki.css"

type Tab = "links" | "props" | "segredos"

/**
 * A aba Wiki do Tome (ADR 0041, fase 5), ao lado do Inspetor: quem menciona o capítulo e para onde ele aponta, as
 * propriedades dele e os segredos do mestre. Os links vêm do índice do cofre (o capítulo como foi salvo); os segredos,
 * do texto aberto no Tome, mesmo antes de salvar.
 */
export function TomeWikiPanel({ index, path, readOnly, secrets, onRefresh, onOpen, onCreate, onSetProperty, onSaveNote, onGoTo }: {
  index: VaultIndex
  path: string
  readOnly: boolean
  secrets: ChapterSecret[]
  /** Relê o texto aberto no Tome (os segredos) ao chegar no painel. */
  onRefresh(): void
  onOpen(path: string): void
  onCreate(target: string): void
  onSetProperty(key: string, value: PropertyValue | undefined): Promise<void>
  onSaveNote?(path: string, text: string): Promise<void>
  /** Leva o cursor do Tome ao título; diz se achou. */
  onGoTo(heading: string): boolean
}) {
  const [tab, setTab] = useState<Tab>("links")
  const links = index.backlinks(path).length
  const properties = Object.keys(index.note(path)?.meta.frontmatter?.data ?? {}).filter((key) => key !== "tome").length
  return (
    <div className="tome-wiki" onPointerEnter={onRefresh} onFocus={onRefresh}>
      <PanelTabs<Tab> label="Wiki do capítulo" idPrefix="tome-wiki" value={tab} onChange={(next) => { setTab(next); onRefresh() }} tabs={[
        { value: "links", label: "Links", count: links, icon: <Link2 size={15} /> },
        { value: "props", label: "Propriedades", count: properties, icon: <Tags size={15} /> },
        { value: "segredos", label: "Segredos", count: secrets.length, icon: <Lock size={15} /> },
      ]} />
      <TabPanel idPrefix="tome-wiki" value={tab}>
        <div className="pane-body">
          {tab === "links" && <>
            <LinksPanel index={index} path={path} readOnly={readOnly} onCreate={onCreate} onSaveNote={onSaveNote} onOpen={onOpen} aliases={false} />
            <p className="tiny faint">Os links contam o capítulo como foi salvo.</p>
          </>}
          {tab === "props" && <PropertiesPanel index={index} path={path} readOnly={readOnly} onCreate={onCreate} onSetProperty={onSetProperty} hidden={["tome"]} />}
          {tab === "segredos" && <SecretsList secrets={secrets} onGoTo={onGoTo} />}
        </div>
      </TabPanel>
    </div>
  )
}

function SecretsList({ secrets, onGoTo }: { secrets: ChapterSecret[]; onGoTo(heading: string): boolean }) {
  const [missing, setMissing] = useState<string | null>(null)
  return (
    <div className="stack">
      <p className="tiny faint">Os callouts “Segredo do mestre” (<code>&gt; [!segredo]</code>) do capítulo. Ficam fora da versão dos jogadores ao diagramar.</p>
      {secrets.length === 0 && <span className="muted small">Nenhum segredo neste capítulo.</span>}
      <ul className="tome-wiki-secrets">
        {secrets.map((secret, i) => (
          <li key={i}>
            <strong className="small">{secret.title || "Segredo"}</strong>
            {secret.text && <p className="small muted">{secret.text}</p>}
            {secret.heading && (
              <button type="button" className="link-button small" onClick={() => setMissing(onGoTo(secret.heading!) ? null : secret.heading)}>
                Ir para “{secret.heading}”
              </button>
            )}
          </li>
        ))}
      </ul>
      {missing && <p className="small" role="status">“{missing}” não está mais no texto.</p>}
    </div>
  )
}
