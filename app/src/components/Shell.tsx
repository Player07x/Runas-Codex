import { ExportDialog } from "./export/ExportDialog"
import { ResizablePanel, togglePanel } from "./ResizablePanel"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import {
  ArrowDownUp, BookOpen, CalendarDays, ChevronRight, Dices, Ellipsis, FileText, House, Library, Moon, NotebookPen,
  Plus, ScrollText, Search, Settings, Sun, DoorOpen, LogIn,
  ArrowLeft, ArrowRight, Shuffle, CalendarPlus, FilePlus, BookPlus, Swords,
  LockKeyhole, CircleHelp, PanelsTopLeft,
} from "lucide-react"
import { RuneLogo } from "./RuneLogo"
import { href, navigate } from "../lib/router"
import { ALL_NOTES } from "../lib/links"
import { routeOfNote } from "../lib/navigation"
import { vaultRoute } from "../lib/vault-notes"
import { searchPages, type PageShortcut } from "../core/search-pages"
import { noteName } from "../core/text"
import { pageTitle } from "../core/page-title"
import { crumbsFor } from "../lib/crumbs"
import { requestCreate } from "../lib/create-request"
import { useVault } from "../platform/VaultProvider"
import { NOTES } from "../data/notes"
import { ARTICLES } from "../data/wiki"
import { CAMPAIGNS } from "../data/campaigns"
import { BOOKS } from "../data/books"
import { MESAS } from "../data/mesas"
import { Modal, useToast } from "./ui"
import { OverflowMenu } from "./kit/OverflowMenu"
import { goBack, goForward } from "../lib/router"
import { shortcutLabel, shortcutText, type ShortcutAction } from "../core/shortcuts"
import { usePreferences } from "../lib/customization"
import { useAppearance } from "../lib/appearance"
import { requestAgendaAction } from "../lib/agenda-request"
import { useTasksSettings } from "../lib/tasks"
import { TaskQuickSearch } from "./tasks/TaskQuickSearch"
import { UpdateBadge, UpdateNavItem } from "./UpdateNavItem"
import { SyncBadge, SyncStatusLine } from "./sync/SyncStatusLine"
import { vtt } from "../vtt/api"
import type { WorldSummary } from "../vtt/shared/world"

type NavItem = { route: string; label: string; icon: ReactNode; count?: number; match: string }

export const NAV: NavItem[] = [
  { route: "/", label: "Início", icon: <House size={18} />, match: "" },
  { route: "/notas", label: "Notas", icon: <NotebookPen size={18} />, count: NOTES.length, match: "notas" },
  { route: "/agenda", label: "Agenda", icon: <CalendarDays size={18} />, count: 0, match: "agenda" },
  { route: "/wiki", label: "Wiki", icon: <Library size={18} />, count: ARTICLES.length, match: "wiki" },
  { route: "/campanhas", label: "Campanhas", icon: <ScrollText size={18} />, count: CAMPAIGNS.length, match: "campanhas" },
  { route: "/livros", label: "Livros", icon: <BookOpen size={18} />, count: BOOKS.length, match: "livros" },
  { route: "/vtt", label: "VTT", icon: <Dices size={18} />, count: MESAS.length, match: "vtt" },
]

const TOOLS: NavItem[] = [
  { route: "/transferir", label: "Importar e exportar", icon: <ArrowDownUp size={18} />, match: "transferir" },
  { route: "/config", label: "Configurações", icon: <Settings size={18} />, match: "config" },
  { route: "/ajuda", label: "Ajuda", icon: <CircleHelp size={18} />, match: "ajuda" },
]


export function Shell({ route, theme, onToggleTheme, fill, children }: { route: string[]; theme: string; onToggleTheme: () => void; fill?: boolean; children: ReactNode }) {
  const vault = useVault()
  const [palette, setPalette] = useState(false)
  const [quickTaskSearch, setQuickTaskSearch] = useState(false)
  const [more, setMore] = useState(false)
  const current = route[0] ?? ""
  const crumbs = crumbsFor(route)
  const counts = useVaultCounts()
  const prefs = usePreferences()
  const announce = usePageChange(route, crumbs.map((c) => c.label))
  const readOnly = Boolean(vault.info?.readOnly)
  // Os quatro atalhos da barra inferior são escolhidos em Configurações › Aparência (NAV-3).
  const bottom = useAppearance().bottomNav

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if ((event.ctrlKey || event.metaKey) && ["k", "p", "o"].includes(event.key.toLowerCase())) {
        event.preventDefault()
        setPalette(true)
      }
      // Ctrl+\ recolhe e expande a navegação, como nos editores de código.
      if ((event.ctrlKey || event.metaKey) && event.key === "\\") {
        event.preventDefault()
        togglePanel("navigation")
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  // Captura rápida pelo atalho global do desktop (Ctrl+Alt+N): uma nota nova no espaço Notas.
  useEffect(() => {
    const command = (event: Event) => {
      const action = (event as CustomEvent<ShortcutAction>).detail
      if (action === "palette" || action === "switcher") setPalette(true)
      if (action === "newNote") navigate("/notas/nova")
      if (action === "daily") navigate("/notas/hoje")
      if (action === "theme") onToggleTheme()
    }
    window.addEventListener("runas-codex:comando", command)
    return () => window.removeEventListener("runas-codex:comando", command)
  }, [onToggleTheme])
  useEffect(() => vault.platform.onQuickCapture?.(() => navigate("/notas/nova")), [vault.platform])

  // “+ Novo”: as mesmas criações dos botões de cada tela, sem atalhos novos para regras que já existem lá.
  const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform)
  const newNoteHint = vault.platform.kind === "capacitor" ? undefined : shortcutText(shortcutLabel("newNote", prefs.shortcuts), mac)
  const create = [
    { label: "Nota", icon: <FilePlus size={16} />, hint: newNoteHint, onSelect: () => navigate("/notas/nova"), disabled: readOnly },
    { label: "Nota do dia", icon: <CalendarDays size={16} />, onSelect: () => navigate("/notas/hoje"), disabled: readOnly },
    "separator" as const,
    { label: "Evento na Agenda", icon: <CalendarPlus size={16} />, onSelect: () => requestCreate("evento"), disabled: readOnly },
    { label: "Artigo da Wiki", icon: <Library size={16} />, onSelect: () => requestCreate("artigo"), disabled: readOnly },
    { label: "Campanha", icon: <Swords size={16} />, onSelect: () => requestCreate("campanha"), disabled: readOnly },
    { label: "Livro", icon: <BookPlus size={16} />, onSelect: () => requestCreate("livro"), disabled: readOnly },
    { label: "Nota do mestre", icon: <LockKeyhole size={16} />, onSelect: () => requestCreate("nota-mestre"), disabled: readOnly },
  ]

  return (
    <div className="shell">
      <ResizablePanel id="navigation" label="Navegação" side="left" width={240} as="nav" className="sidebar" aria-label="Espaços" collapsedMode="rail">
        <a className="brand" href={href("/")} aria-label="Runas-Codex, início">
          <RuneLogo className="brand-logo" />
          <div>
            <strong>Runas-Codex</strong>
            <small className="truncate">Cofre: {vault.info?.name ?? "nenhum aberto"}</small>
          </div>
        </a>
        <div className="nav-group">
          {NAV.map((item) => (
            <a key={item.route} className={`nav-link ${current === item.match ? "active" : ""}`} href={href(item.route)} title={item.label} aria-label={item.label} aria-current={current === item.match ? "page" : undefined}>
              {item.icon}
              <span>{item.label}</span>
              {item.count !== undefined && <span className="count" aria-hidden="true">{counts[item.match === "vtt" ? "mesas" : item.match as keyof typeof counts] ?? 0}</span>}
            </a>
          ))}
        </div>
        <div className="nav-label">Cofre</div>
        <div className="nav-group">
          {TOOLS.map((item) => (
            <a key={item.route} className={`nav-link ${current === item.match ? "active" : ""}`} href={href(item.route)} title={item.label} aria-label={item.label} aria-current={current === item.match ? "page" : undefined}>
              {item.icon}
              <span>{item.label}</span>
            </a>
          ))}
          <UpdateNavItem />
        </div>
        <div className="sidebar-foot">
          <SyncStatusLine />
        </div>
      </ResizablePanel>

      <div className="main">
        <header className="topbar">
          <nav className="crumbs" aria-label="Você está em">
            {crumbs.map((crumb, index) => (
              <span key={index} className="row" style={{ gap: 6, minWidth: 0 }}>
                {index > 0 && <ChevronRight size={14} aria-hidden="true" />}
                {crumb.to && index < crumbs.length - 1 ? <a href={href(crumb.to)}>{crumb.label}</a> : <strong aria-current="page">{crumb.label}</strong>}
              </span>
            ))}
          </nav>
          <button className="search-trigger" onClick={() => setPalette(true)} aria-label="Buscar notas e comandos">
            <Search size={16} />
            <span>Buscar notas e comandos…</span>
            {vault.platform.kind !== "capacitor" && <kbd>Ctrl K</kbd>}
          </button>
          <div className="top-actions">
            <OverflowMenu label="Novo" heading="Criar" items={create} triggerClassName="btn new-trigger" trigger={<><Plus size={17} /><span>Novo</span></>} />
            <button className="icon-btn" onClick={onToggleTheme} title={theme === "dark" ? "Tema claro" : "Tema escuro"} aria-label={theme === "dark" ? "Usar o tema claro" : "Usar o tema escuro"}>
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <NoticeBell />
          </div>
        </header>
        <SyncConflictBanner />
        <SyncPauseBanner />
        <main id="runas-main" tabIndex={-1} className={`content ${fill ? "fill" : ""}`}>{children}</main>
        <div className="sr-only" role="status">{announce}</div>
      </div>

      <nav className="bottom-nav" aria-label="Navegação">
        {bottom.map((match) => NAV.find((item) => item.match === match)).filter((item) => item !== undefined).map((item) => (
          <a key={item.route} href={href(item.route)} className={current === item.match ? "active" : ""} aria-current={current === item.match ? "page" : undefined}>
            {item.icon}
            {item.label}
          </a>
        ))}
        <button onClick={() => setMore(true)} className={!bottom.includes(current) ? "active" : ""} aria-current={!bottom.includes(current) ? "page" : undefined}>
          <Ellipsis size={18} />
          Mais
          <UpdateBadge />
          <SyncBadge />
        </button>
      </nav>

      {more && (
        <Modal title="Mais" onClose={() => setMore(false)}>
          <div className="more-sheet" style={{ padding: 0 }}>
            <SyncStatusLine onNavigate={() => setMore(false)} />
            {[...NAV.filter((item) => !bottom.includes(item.match)), ...TOOLS].map((item) => (
              <a key={item.route} className={`nav-link ${current === item.match ? "active" : ""}`} href={href(item.route)} onClick={() => setMore(false)} aria-current={current === item.match ? "page" : undefined}>
                {item.icon}
                <span>{item.label}</span>
                {/* U102: a mesma contagem do cofre da barra lateral (antes, os números fixos da prévia antiga). */}
                {item.count !== undefined && <span className="count" aria-hidden="true">{counts[item.match === "vtt" ? "mesas" : item.match as keyof typeof counts] ?? 0}</span>}
              </a>
            ))}
            <UpdateNavItem />
          </div>
        </Modal>
      )}
      <ExportDialog />
      {palette && <CommandPalette onClose={() => setPalette(false)} onToggleTheme={onToggleTheme} onOpenQuickSearch={() => setQuickTaskSearch(true)} />}
      {quickTaskSearch && <TaskQuickSearch onClose={() => setQuickTaskSearch(false)} />}
    </div>
  )
}

/**
 * Ao trocar de tela: título da aba (WCAG 2.4.2) e foco no título da tela nova (2.4.3), para quem usa teclado ou
 * leitor de tela não ficar no link que clicou. Dentro do mesmo espaço, quem estava no conteúdo (lista, editor)
 * continua onde está, e a troca é só anunciada.
 */
function usePageChange(route: string[], crumbs: string[]): string {
  const key = route.join("/")
  const space = route[0] ?? ""
  const title = pageTitle(crumbs)
  const [announce, setAnnounce] = useState("")
  const previous = useRef<{ key: string; space: string } | null>(null)
  useEffect(() => { document.title = title }, [title])
  useEffect(() => {
    const before = previous.current
    previous.current = { key, space }
    if (!before || before.key === key) return
    const main = document.getElementById("runas-main")
    if (before.space === space && main?.contains(document.activeElement)) {
      setAnnounce(crumbs.at(-1) ?? "")
      return
    }
    setAnnounce("")
    const focusHeading = (heading: HTMLElement) => {
      if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1")
      // O título está no topo; uma seção pedida pela rota precisa rolar até aparecer.
      heading.focus({ preventScroll: !heading.hasAttribute("data-route-focus") })
    }
    // Depois de os diálogos devolverem o foco (paleta, menus), para não perder a disputa.
    let observer: MutationObserver | undefined
    let timer = 0
    // Uma seção pedida pela rota ([data-route-focus], como /config/acessibilidade) vem antes do título da tela.
    const target = () => main?.querySelector<HTMLElement>("[data-route-focus]") ?? main?.querySelector<HTMLElement>("h1")
    const frame = requestAnimationFrame(() => {
      if (!main) return
      const heading = target()
      if (heading) return focusHeading(heading)
      // Telas que desenham o título depois de ler os dados (a Agenda): o foco espera no conteúdo e passa ao título
      // quando ele aparecer, se a pessoa ainda não tiver ido para outro lugar.
      main.focus({ preventScroll: true })
      observer = new MutationObserver(() => {
        const late = target()
        if (!late) return
        observer?.disconnect()
        if (document.activeElement === main) focusHeading(late)
      })
      observer.observe(main, { childList: true, subtree: true })
      timer = window.setTimeout(() => observer?.disconnect(), 1500)
    })
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); clearTimeout(timer) }
    // A migalha muda junto com a rota; reagir à rota basta.
  }, [key])
  return announce
}

function CommandPalette({ onClose, onToggleTheme, onOpenQuickSearch }: { onClose: () => void; onToggleTheme: () => void; onOpenQuickSearch: () => void }) {
  const prefs = usePreferences()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef, onClose)
  const vault = useVault()
  const toast = useToast()
  const taskSettings = useTasksSettings(vault.info?.path)
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(0)
  const commands = useMemo(
    () => [
      { label: "Nova nota", icon: <Plus size={16} />, hint: vault.platform.kind === "capacitor" ? "" : shortcutText(shortcutLabel("newNote", prefs.shortcuts)), run: () => navigate("/notas/nova") },
      { label: "Nota do dia", icon: <CalendarDays size={16} />, hint: "Notas", run: () => navigate("/notas/hoje") },
      { label: "Criar Sala", icon: <DoorOpen size={16} />, hint: "VTT", run: () => navigate("/vtt/criar") },
      { label: "Entrar Sala", icon: <LogIn size={16} />, hint: "VTT", run: () => navigate("/vtt/entrar") },
      { label: "Alternar tema", icon: <Sun size={16} />, hint: "", run: onToggleTheme },
      { label: "Voltar", icon: <ArrowLeft size={16} />, hint: vault.platform.kind === "capacitor" ? "" : "Alt ←", run: goBack },
      { label: "Avançar", icon: <ArrowRight size={16} />, hint: vault.platform.kind === "capacitor" ? "" : "Alt →", run: goForward },
      { label: "Nota aleatória", icon: <Shuffle size={16} />, hint: "Notas", run: () => navigate("/notas/aleatoria") },
      ...["Salvar nota", "Histórico de versões", "Extrair seleção para nota", "Mesclar em outra nota", "Dividir painel à direita", "Dividir painel para baixo", "Workspaces", "Lixeira do cofre", "Nova base"].map((label, index) => ({ label, icon: <FileText size={16} />, hint: "Notas", run: () => window.dispatchEvent(new CustomEvent("runas-codex:nota-acao", { detail: ["save", "history", "extract", "merge", "split-right", "split-below", "workspace", "trash", "newbase"][index] })) })),
      { label: "Alternar tarefa (Tasks)", icon: <FileText size={16} />, hint: vault.platform.kind === "capacitor" ? "Notas" : shortcutText(shortcutLabel("toggleTask", prefs.shortcuts)), run: () => window.dispatchEvent(new CustomEvent("runas-codex:nota-acao", { detail: "toggle-task" })) },
      { label: "Criar ou editar tarefa (Tasks)", icon: <FileText size={16} />, hint: vault.platform.kind === "capacitor" ? "Notas" : shortcutText(shortcutLabel("editTask", prefs.shortcuts)), run: () => window.dispatchEvent(new CustomEvent("runas-codex:nota-acao", { detail: "edit-task" })) },
      { label: "Enquete de data", icon: <CalendarDays size={16} />, hint: "Agenda", run: () => requestAgendaAction("enquete") },
      { label: "Tempo livre", icon: <CalendarDays size={16} />, hint: "Agenda", run: () => requestAgendaAction("tempo-livre") },
      { label: "Importar .ics", icon: <CalendarDays size={16} />, hint: "Agenda", run: () => requestAgendaAction("importar-ics") },
      { label: "Exportar .ics", icon: <CalendarDays size={16} />, hint: "Agenda", run: () => requestAgendaAction("exportar-ics") },
      { label: "Importar mesa", icon: <Dices size={16} />, hint: "VTT", run: () => navigate("/transferir/importar") },
      { label: "Busca rápida de tarefas (Tasks)", icon: <Search size={16} />, hint: "Tasks", run: onOpenQuickSearch },
      ...[...taskSettings.coreStatuses, ...taskSettings.customStatuses]
        .filter((status, index, statuses) => status.availableAsCommand && statuses.findIndex((other) => other.symbol === status.symbol) === index)
        .map((status) => ({ label: `Definir tarefa: ${status.name}`, icon: <FileText size={16} />, hint: "Tasks", run: () => window.dispatchEvent(new CustomEvent("runas-codex:nota-acao", { detail: `set-task-status:${encodeURIComponent(status.symbol)}` })) })),
      // ADR 0041: o editor novo dos livros, por enquanto só a prévia (fora do menu até editar de verdade).
      { label: "Abrir o Runas-Tome (prévia)", icon: <BookOpen size={16} />, hint: "Livros", run: () => navigate("/tome") },
    ],
    [onOpenQuickSearch, onToggleTheme, prefs.shortcuts, taskSettings, vault.platform.kind],
  )
  const q = query.trim().toLocaleLowerCase("pt-BR")
  // Notas do cofre (pelo índice); no exemplo do navegador, as que têm tela própria (wiki, campanhas) abrem nela.
  const notes = useMemo(() => {
    if (!vault.index) return ALL_NOTES.filter((n) => !q || n.title.toLocaleLowerCase("pt-BR").includes(q) || n.aliases?.some((a) => a.toLocaleLowerCase("pt-BR").includes(q))).slice(0, 7).map((n) => ({ key: n.id, label: n.title, path: n.path, route: routeOfNote(n) }))
    const demo = vault.platform.kind === "memory" ? new Map(ALL_NOTES.map((n) => [n.path, n])) : null
    const paths = q ? vault.index.search(query, "", 7).map((hit) => hit.path) : vault.index.allNotes().sort((a, b) => b.mtime - a.mtime).slice(0, 7).map((n) => n.path)
    return paths.map((path) => {
      const example = demo?.get(path)
      return { key: path, label: noteName(path), path, route: example && example.space !== "notas" ? routeOfNote(example) : vaultRoute(path) }
    })
  }, [vault.index, vault.platform.kind, vault.version, q, query])
  const cmds = commands.filter((c) => !q || c.label.toLocaleLowerCase("pt-BR").includes(q))
  const canCreate = Boolean(vault.index && !vault.info?.readOnly && query.trim() && !notes.some((n) => n.label.toLocaleLowerCase("pt-BR") === q))
  const createNote = () => {
    const folder = vault.index?.allFiles().some((f) => f.path.startsWith("Notas/")) ? "Notas" : ""
    vault.createNote(folder, query.trim()).then((path) => navigate(vaultRoute(path)), (error: unknown) => toast.error(error))
  }
  const [worlds, setWorlds] = useState<WorldSummary[]>([])
  useEffect(() => {
    let current = true
    setWorlds([])
    void vtt.listWorlds().then((list) => { if (current) setWorlds(list) }, () => undefined)
    return () => { current = false }
  }, [vault.info?.path])
  // Ctrl Enter abre a nota associada quando a página tem uma.
  const pages = useMemo(() => searchPages(vault.index, query, notes.map((n) => n.path), 7, worlds), [vault.index, vault.version, query, notes, worlds])
  type Item = { key: string; label: string; icon: ReactNode; hint: string; run: () => void; section: string; notePath?: string; shortcuts?: PageShortcut[] }
  const items: Item[] = [
    ...pages.map((p) => ({ key: p.key, label: p.label, icon: <PanelsTopLeft size={16} />, hint: p.detail, run: () => navigate(p.route), section: "Páginas", notePath: p.notePath, shortcuts: p.shortcuts })),
    ...notes.map((n) => ({ key: n.key, label: n.label, icon: <FileText size={16} />, hint: n.path.split("/").slice(0, -1).join(" › "), run: () => navigate(n.route), section: "Notas", notePath: n.path })),
    ...(canCreate ? [{ key: "criar", label: `Criar nota “${query.trim()}”`, icon: <Plus size={16} />, hint: vault.platform.kind === "capacitor" ? "" : "Enter", run: createNote, section: "Notas" }] : []),
    ...cmds.map((c) => ({ key: c.label, ...c, section: "Comandos" })),
  ]

  const run = (index: number, asNote = false) => {
    const item = items[index]
    if (asNote && item?.notePath) navigate(vaultRoute(item.notePath))
    else item?.run()
    onClose()
  }

  return (
    <div className="palette-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="palette" ref={dialogRef} tabIndex={-1} aria-modal="true" role="dialog" aria-label="Paleta de comandos">
        <div className="palette-input">
          <Search size={18} color="var(--muted)" />
          <input
            aria-label="Buscar páginas, notas e comandos"
            autoFocus
            placeholder="Buscar página, nota (nome, apelido, tag:, path:) ou comando…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelected(0)
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") setSelected((s) => Math.min(items.length - 1, s + 1))
              if (event.key === "ArrowUp") setSelected((s) => Math.max(0, s - 1))
              if (event.key === "Enter") run(selected, event.ctrlKey || event.metaKey)
              if (event.key === "Escape") onClose()
            }}
          />
        </div>
        <div className="palette-list">
          {items.length === 0 && <div className="palette-item muted">Nada encontrado.</div>}
          {items.map((item, index) => (
            <div key={item.key}>
              {(index === 0 || items[index - 1].section !== item.section) && <div className="palette-section">{item.section}</div>}
              <div className={`palette-row ${index === selected ? "selected" : ""}`} onMouseEnter={() => setSelected(index)}>
                <button className="palette-item" onClick={(event) => run(index, event.ctrlKey || event.metaKey)}>
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                  <small className="truncate">{item.hint}</small>
                </button>
                {item.shortcuts && <span className="palette-shortcuts">
                  {item.shortcuts.map((shortcut) => <button key={shortcut.route} type="button" className="palette-shortcut" aria-label={`${shortcut.label} de ${item.label}`} onClick={() => { navigate(shortcut.route); onClose() }}>{shortcut.label}</button>)}
                </span>}
              </div>
            </div>
          ))}
        </div>
        {vault.platform.kind !== "capacitor" && <div className="palette-foot">
          <span><kbd>↑</kbd> <kbd>↓</kbd> navegar</span>
          <span><kbd>Enter</kbd> abrir</span>
          <span className="palette-foot-note"><kbd>Ctrl</kbd> <kbd>Enter</kbd> abrir a nota</span>
          <span><kbd>Esc</kbd> fechar</span>
        </div>}
      </div>
    </div>
  )
}

import { useDialogFocus } from "./useDialogFocus"
import { useRef } from "react"

import { useVaultCounts } from "../lib/vault-counts"
import { SyncConflictBanner } from "./vault/SyncConflicts"
import { NoticeBell } from "./notices/NoticeBell"
import { SyncPauseBanner } from "./sync/SyncStatusLine"
