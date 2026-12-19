import { ResizablePanel } from "../../components/ResizablePanel"
import { createContext, useContext, useEffect, useRef, useState, type DragEvent } from "react"
import { createPortal } from "react-dom"
import { keyLabel, type KeyAction } from "../shared/settings"
import type { PlayerRuler } from "../shared/player"
import { useSettings } from "../settings"
import { BookmarkPlus, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Grid2X2, Maximize2, Minus, Plus, Redo2, Undo2, X, SlidersHorizontal, Wrench, AudioLines, BrickWall, Circle, SquareDashed, DoorClosed, DoorOpen, Eye, EyeOff, ImagePlus, Lightbulb, Lock, MapPin, MousePointer2, Pencil, Ruler, ScanEye, Square, Trash2, Type, UserRound, Users, Waves } from "lucide-react"
import type { DocumentInput } from "../shared/ipc"
import { snapTokenCenter } from "../shared/grid"
import { BAR_VISIBILITIES, BAR_VISIBILITY_LABELS, isAlly, MAX_TOKEN_BARS, TOKEN_DISPOSITIONS, WALL_KINDS, type BarVisibility, type DrawingData, type DrawingShape, type LightData, type NoteData, type SceneData, type TileData, type TokenBar, type TokenData, type TokenDisposition, type WallData, type WallKind } from "../shared/scene"
import { computeVision, renderVision } from "../shared/vision"
import { addBar, barTemplates, moveBar, newBarLabel } from "../shared/bars"
import { library } from "../library"
import { LIBRARY_DRAG_TYPE, placeScene, placeToken, saveTokenToLibrary } from "../library-actions"
import { barColor } from "../shared/log"
import type { SoundData } from "../shared/audio"
import { REGION_SHAPES, REGION_TRIGGERS, type RegionData, type RegionShape, type RegionTrigger } from "../shared/region"
import type { AssetKind, WorldDocument } from "../shared/world"
import { remoteMaster, resolveAssetUrl, vtt } from "../api"
import { useOptionalVault } from "../../platform/VaultProvider"
import { href } from "../../lib/router"
import { noteName } from "../../core/text"
import { listWikiTokens, wikiTokenSource } from "../wiki-tokens"
import { linkWikiToken, placeWikiToken, reimportWikiToken, undoTokenEdit, WIKI_TOKEN_DRAG_TYPE } from "../library-actions"
import { linkedTokenMessage } from "../../core/wiki-token"
import { useToast } from "../../components/ui"
import { ConfirmDialog } from "../../components/vault/dialogs"
import { OverflowMenu } from "../../components/kit/OverflowMenu"
import { WikiTokenPicker } from "../panels/WikiTokenPicker"
import { WikiNotePanel } from "../panels/WikiNotePanel"
import { noteRoute } from "../../lib/vault-notes"
import { WallsPanel } from "../panels/WallsPanel"
import { RegionsPanel } from "../panels/RegionsPanel"
import { LightingPanel } from "../panels/LightingPanel"
import { FogAreasSection, newFogArea, RegionFogFields } from "../panels/RegionFogFields"
import { fogAreas } from "../shared/fog-areas"
import { newId, useDocumentsVersion, type DocumentStore } from "../document-store"
import { FLOAT_COLORS, SceneView, type DrawOptions, type ItemKind, type SceneTool } from "./SceneView"
import { SceneHistory, type SceneEdit } from "./history"
import { useSceneKeyboard } from "./keyboard"
import { TokenSizeField } from "../../components/kit/TokenSizeField"

const TOOLS: { id: SceneTool; label: string; action: KeyAction; icon: typeof Ruler }[] = [
  { id: "select", label: "Selecionar e mover", action: "toolSelect", icon: MousePointer2 },
  { id: "ruler", label: "Régua", action: "toolRuler", icon: Ruler },
  { id: "token", label: "Novo token", action: "toolToken", icon: UserRound },
  { id: "draw", label: "Desenhar", action: "toolDraw", icon: Pencil },
  { id: "note", label: "Nota no mapa", action: "toolNote", icon: MapPin },
  { id: "wall", label: "Paredes e portas", action: "toolWall", icon: BrickWall },
  { id: "light", label: "Luzes", action: "toolLight", icon: Lightbulb },
  { id: "sound", label: "Sons no mapa", action: "toolSound", icon: AudioLines },
  { id: "region", label: "Áreas", action: "toolRegion", icon: SquareDashed },
]

/** Abas do menu da direita desenhadas pela cena (1.9) e o tipo de objeto que cada uma edita ali mesmo. */
export type SceneSideTab = "walls" | "regions" | "lighting"
// Luz e névoa também alcança as áreas: é ali que ficam as áreas de névoa (1.9 C).
const TAB_KINDS: Record<SceneSideTab, ItemKind[]> = { walls: ["wall"], regions: ["region"], lighting: ["light", "region"] }

/** O objeto aparece na lista da aba: em Luz e névoa, só as áreas com névoa própria (as outras abrem nas propriedades). */
function listedInTab(tab: SceneSideTab, document: WorldDocument | null | undefined): boolean {
  if (!document || !(TAB_KINDS[tab] as string[]).includes(document.type)) return false
  return tab !== "lighting" || document.type !== "region" || Boolean((document.data as RegionData).fog?.enabled)
}

const REGION_SHAPE_LABELS: Record<RegionShape, string> = { rectangle: "Retângulo", ellipse: "Elipse" }
const REGION_TRIGGER_LABELS: Record<RegionTrigger, string> = { friendly: "Só Jogador e Aliado", any: "Qualquer token" }

const WALL_LABELS: Record<WallKind, string> = { wall: "Parede", door: "Porta", secret: "Porta secreta" }
const WALL_ICONS: Record<WallKind, typeof BrickWall> = { wall: BrickWall, door: DoorClosed, secret: DoorOpen }
/** Na mesa, a escuridão aparece mais fraca para o mestre enxergar o mapa. */
const MASTER_DARKNESS = 0.6

const TOOL_HINTS: Partial<Record<SceneTool, string>> = {
  wall: "Arraste para criar uma parede · as pontas encaixam em outras paredes e na grade (Alt solta) · clique numa parede para editar · ícones de porta abrem e fecham",
  region: "Arraste para criar uma área · clique numa área para editar teleporte, texto ou terreno difícil · os cantos encaixam em meias células (Alt solta)",
  sound: "Clique para pôr um som no mapa · ele toca para os jogadores quando um aliado está no alcance · Alt solta da grade",
  light: "Clique para acender uma luz · arraste para mover · os raios aparecem com a luz selecionada",
}

const SHAPES: { id: DrawingShape; label: string; icon: typeof Square }[] = [
  { id: "rectangle", label: "Retângulo", icon: Square },
  { id: "ellipse", label: "Elipse", icon: Circle },
  { id: "freehand", label: "Mão livre", icon: Waves },
  { id: "text", label: "Texto", icon: Type },
]

const DISPOSITION_LABELS: Record<TokenDisposition, string> = { player: "Jogador", friendly: "Aliado", neutral: "Neutro", hostile: "Hostil", secret: "Secreto" }

/** Lê um arquivo de imagem, importa para o mundo e devolve o caminho e o tamanho natural. */
/** Abre a nota da Wiki de um token no painel da mesa (o botão nas propriedades do token). */
const TokenNoteContext = createContext<((tokenId: string) => void) | null>(null)

export async function importImage(kind: AssetKind, file: File): Promise<{ path: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file)
  const size = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  const path = await vtt.assets.import(kind, file.name, new Uint8Array(await file.arrayBuffer()))
  return { path, ...size }
}

/**
 * `properties` (U11): a mesa abre as propriedades do objeto no trilho do lado direito (no lugar do painel aberto), nunca
 * por cima dele. Sem isso (mestre remoto antigo, testes), o painel fica sobre o mapa como antes.
 */
/**
 * `sideTab` (1.9): a aba Portas e paredes, Áreas ou Luz e névoa aberta no menu da direita, desenhada aqui (precisa do
 * desfazer e da câmera do mapa) dentro de `host`. Com ela aberta, escolher um objeto do tipo dela abre os campos na
 * própria lista, e não nas propriedades.
 */
export function SceneCanvas({ store, sceneId, onOpenUrl, keyboardHints, properties, sideTab, onLibraryScene }: { store: DocumentStore; sceneId: string | null; onOpenUrl: (url: string) => void; keyboardHints: boolean; properties?: { host: HTMLElement | null; open: boolean; setOpen(open: boolean): void }; sideTab?: { tab: SceneSideTab | null; host: HTMLElement | null }; onLibraryScene?: (sceneId: string) => void }) {
  const version = useDocumentsVersion(store)
  const settings = useSettings()
  const host = useRef<HTMLDivElement>(null)
  const rulerSender = useRef<{ timer: number | null; pending: PlayerRuler | null }>({ timer: null, pending: null })
  const viewRef = useRef<SceneView | null>(null)
  const [ready, setReady] = useState(false)
  const [toolsOpen, setToolsOpen] = useState(false)
  const sideTabRef = useRef<SceneSideTab | null>(null)
  sideTabRef.current = sideTab?.tab ?? null
  /** Um objeto só, do tipo da aba aberta: os campos dele aparecem na lista da aba. */
  const editsInTab = (ids: string[]) => {
    const tab = sideTabRef.current
    // Uma ou várias do tipo da aba: os campos ficam na lista dela (ou, várias, nas alças do grupo).
    return Boolean(tab) && ids.length > 0 && ids.every((id) => listedInTab(tab!, store.get(id)))
  }
  const [ownPropertiesOpen, setOwnPropertiesOpen] = useState(false)
  const propertiesOpen = properties ? properties.open : ownPropertiesOpen
  // Os callbacks da vista guardam este setter do primeiro render: `properties.setOpen` precisa ser estável (um setState).
  const setPropertiesOpen = (next: boolean | ((open: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(propertiesOpen) : next
    if (properties) properties.setOpen(value)
    else setOwnPropertiesOpen(value)
  }
  const [freePlacement, setFreePlacement] = useState(false)
  const [context, setContext] = useState<{ id: string; x: number; y: number } | null>(null)
  const [tool, setTool] = useState<SceneTool>("select")
  const [wallKind, setWallKind] = useState<WallKind>("wall")
  const [regionShape, setRegionShape] = useState<RegionShape>("rectangle")
  const [preview, setPreview] = useState(false)
  // 1.9: a régua do mestre aparece para jogadores e espectadores (opção da sala, também no painel Sala).
  const [shareRuler, setShareRuler] = useState(true)
  useEffect(() => {
    let mounted = true
    void vtt.player.state().then((state) => { if (mounted) setShareRuler(state.shareRuler ?? true) }).catch(() => undefined)
    const unsubscribe = vtt.player.onState((state) => setShareRuler(state.shareRuler ?? true))
    return () => { mounted = false; unsubscribe() }
  }, [])
  const [drawOptions, setDrawOptions] = useState<DrawOptions>({ shape: "rectangle", strokeColor: "#f3ece8", fillColor: "#82aaa6", fillAlpha: 0, strokeWidth: 4 })
  const [selection, setSelection] = useState<string[]>([])
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const [, setHistoryVersion] = useState(0)
  const [history] = useState(() => new SceneHistory({
    get: (id) => store.get(id), put: (input) => store.put(input),
    remove: async (id) => { await store.remove(id); store.apply({ kind: "delete", ids: [id] }) },
  }, () => setHistoryVersion(value => value + 1)))
  const pendingEdits = useRef(new Map<string, SceneEdit>())
  const tileInput = useRef<HTMLInputElement>(null)
  const reportTimer = useRef<number | null>(null)
  const latest = useRef({ sceneId, selection })
  const mountedAt = useRef(Date.now())
  const shownFloats = useRef(new Set<string>())
  latest.current = { sceneId, selection }

  /** Informa à ponte (sites da suíte) a cena, a seleção e o centro da vista. */
  const scheduleReport = () => {
    if (reportTimer.current !== null) window.clearTimeout(reportTimer.current)
    reportTimer.current = window.setTimeout(() => {
      reportTimer.current = null
      const view = viewRef.current
      void vtt.table.report({ sceneId: latest.current.sceneId, selection: latest.current.selection, center: view ? view.viewCenter() : null, zoom: view ? view.viewZoom() : null })
    }, 120)
  }
  /** Régua da mesa para os jogadores, no máximo ~20 vezes por segundo (a última sempre chega). */
  const sendRuler = (ruler: PlayerRuler | null) => {
    const sender = rulerSender.current
    sender.pending = ruler
    if (sender.timer !== null) return
    void vtt.player.ruler(ruler)
    sender.timer = window.setTimeout(() => {
      sender.timer = null
      if (sender.pending !== ruler) void vtt.player.ruler(sender.pending)
    }, 50)
  }
  const scene = sceneId ? store.get<SceneData>(sceneId) : null
  const reportError = (reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason))
  const vault = useOptionalVault()
  // A nota da Wiki do token aberta no painel, no lugar das propriedades (19/12); vale enquanto o token estiver selecionado.
  const [noteView, setNoteView] = useState<{ tokenId: string; path: string } | null>(null)
  const openTokenNote = useRef<(tokenId: string) => void>(() => undefined)
  openTokenNote.current = (tokenId) => {
    const token = store.get<TokenData>(tokenId)
    const path = token?.type === "token" ? token.data.notePath : undefined
    if (!path || !vault?.index?.note(path)) return
    setNoteView({ tokenId, path })
    setPropertiesOpen(true)
  }
  const edit = (change: SceneEdit) => {
    const first = pendingEdits.current.size === 0
    pendingEdits.current.set(change.id, change)
    if (first) queueMicrotask(() => {
      const changes = [...pendingEdits.current.values()]; pendingEdits.current.clear()
      void history.apply(changes).catch(reportError)
    })
  }
  const put = (input: DocumentInput) => edit({ id: input.id, value: input })
  useEffect(() => { history.clear(); setContext(null); setSelection([]); setPropertiesOpen(false) }, [sceneId, history])

  useEffect(() => {
    const element = host.current
    if (!element) return
    let disposed = false
    let created: SceneView | null = null
    void SceneView.create(element, {
      onSelectionChange: (ids) => { setNoteView(null); setSelection(ids); setPropertiesOpen(ids.length > 0 && !editsInTab(ids)); setContext(null); latest.current = { ...latest.current, selection: ids }; scheduleReport() },
      onViewChange: scheduleReport,
      onToolChange: setTool,
      onContextMenu: (id, point) => { setContext({ id, ...point }); setPropertiesOpen(false) },
      onPut: put,
      onRemove: (ids) => { for (const id of ids) edit({ id, value: null }) },
      onOpenTokenNote: (id) => openTokenNote.current(id),
      onOpenNote: (note) => { if (note.notePath) onOpenUrl(`#${noteRoute(note.notePath)}`); else if (note.url) onOpenUrl(note.url) },
      onStatus: setStatus,
      onRulerChange: sendRuler,
    }, { editable: true }).then((view) => {
      if (disposed) { view.destroy(); return }
      created = view
      viewRef.current = view
      setReady(true)
    })
    return () => {
      disposed = true
      created?.destroy()
      viewRef.current = null
    }
    // A cena é recriada só ao montar; mudanças chegam pelos efeitos abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Toda mudança nos documentos redesenha o que mudou (e só então).
  useEffect(() => {
    const view = viewRef.current
    if (!view || !ready) return
    const current = sceneId ? store.get<SceneData>(sceneId) : null
    view.setScene(current, current ? store.children(current.id) : null)
    view.consumePendingSelection()
  }, [version, sceneId, ready, store])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { scheduleReport() }, [sceneId, ready])
  useEffect(() => () => { void vtt.table.report({ sceneId: null, selection: [], center: null }) }, [])

  // Danos e testes enviados pelos sites sobem sobre o token (só os novos).
  useEffect(() => {
    const view = viewRef.current
    if (!view || !ready) return
    for (const entry of store.logs().slice(0, 20)) {
      if (entry.createdAt < mountedAt.current || shownFloats.current.has(entry.id)) continue
      shownFloats.current.add(entry.id)
      if (entry.data.tokenId && entry.data.floatingText) view.floatText(entry.data.tokenId, entry.data.floatingText, FLOAT_COLORS[entry.data.kind])
    }
  }, [version, ready, store])

  useEffect(() => { viewRef.current?.setTool(tool) }, [tool, ready])
  useEffect(() => { viewRef.current?.setSideKinds(sideTab?.tab ? TAB_KINDS[sideTab.tab] : []) }, [sideTab?.tab, ready])
  useEffect(() => { viewRef.current?.setFreePlacement(freePlacement) }, [freePlacement, ready])
  useEffect(() => { viewRef.current?.setDrawOptions(drawOptions) }, [drawOptions, ready])
  useEffect(() => { viewRef.current?.setPanSpeed(settings.panSpeed) }, [settings.panSpeed, ready])
  useEffect(() => { viewRef.current?.setWallKind(wallKind) }, [wallKind, ready])
  useEffect(() => { viewRef.current?.setRegionShape(regionShape) }, [regionShape, ready])

  // Luz e névoa calculadas aqui mesmo, com as mesmas funções da projeção dos jogadores.
  useEffect(() => {
    const view = viewRef.current
    if (!view || !ready) return
    const current = sceneId ? store.get<SceneData>(sceneId) : null
    if (!current) { view.setVision(null); return }
    const children = store.children(current.id)
    const vision = computeVision(current.data, children.tokens.map(({ id, data }) => ({ id, data })), children.walls.map((wall) => wall.data), children.lights.map((light) => light.data), fogAreas(children.regions))
    view.setVision(renderVision(vision, null, preview), preview ? 1 : MASTER_DARKNESS)
  }, [version, sceneId, ready, store, preview])

  const keyboard = useSceneKeyboard(viewRef, settings.keyBindings, (action) => {
    const view = viewRef.current
    if (!view) return
    if (action === "deleteSelection") view.deleteSelection()
    else if (action === "cancel") { view.cancel(); setTool("select") }
    else if (action === "toggleHidden") view.toggleHiddenSelection()
    else if (action === "flipToken") view.flipSelection()
    else {
      const next = TOOLS.find((candidate) => candidate.action === action)
      if (next) setTool(next.id)
    }
  }, true)
  const shortcutOf = (action: KeyAction) => settings.keyBindings[action].map(keyLabel).join(" / ")

  async function addTile(file: File, at?: { x: number; y: number }) {
    const view = viewRef.current
    if (!view || !scene) return
    try {
      const image = await importImage("tiles", file)
      // Limita o tile inicial a metade da cena, mantendo a proporção.
      const scale = Math.min(1, (scene.data.width / 2) / image.width, (scene.data.height / 2) / image.height)
      const width = Math.round(image.width * scale)
      const height = Math.round(image.height * scale)
      const center = at ?? view.viewCenter()
      put({ id: newId(), type: "tile", parentId: scene.id, data: { image: image.path, x: center.x - width / 2, y: center.y - height / 2, width, height } })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível importar a imagem.")
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    const view = viewRef.current
    const rect = host.current?.getBoundingClientRect()
    if (!view || !rect) return
    const at = view.toScene({ x: event.clientX - rect.left, y: event.clientY - rect.top })
    // Da Biblioteca (U13): um token entra como cópia nova onde foi solto; um mapa vira cena nova.
    const itemId = event.dataTransfer.getData(LIBRARY_DRAG_TYPE)
    if (itemId && library && scene) {
      void library.list().then(async (items) => {
        const item = items.find((candidate) => candidate.id === itemId)
        if (!item) return
        if (item.kind === "token") await placeToken(store, item, scene.id, at)
        else onLibraryScene?.(await placeScene(store, item))
      }).catch(reportError)
      return
    }
    // Da Wiki (U22): a nota vira um token ligado a ela, onde foi solto.
    const notePath = event.dataTransfer.getData(WIKI_TOKEN_DRAG_TYPE)
    if (notePath && scene) {
      const source = vault?.index ? wikiTokenSource(vault.index, notePath) : null
      if (source) void placeWikiToken(store, source, scene.id, at).catch(reportError)
      else reportError(new Error("Essa nota não tem imagem de token nem retrato."))
      return
    }
    for (const file of Array.from(event.dataTransfer.files).filter((candidate) => candidate.type.startsWith("image/"))) void addTile(file, at)
  }
  const keep = (tokenId: string) => void saveTokenToLibrary(store, tokenId).then((name) => setStatus(`“${name}” guardado na biblioteca.`), reportError)

  const selected = selection.length === 1 ? store.get(selection[0]!) : null

  /** Ctrl+A e “Selecionar todas”: tudo o que a aba aberta (ou a ferramenta) seleciona; o mapa leva a seleção junto. */
  const selectAll = (accept?: (document: WorldDocument) => boolean) => {
    const view = viewRef.current
    if (!view) return
    if (sideTab?.tab && tool !== "select") setTool("select")
    if (sideTab?.tab) view.setTool("select")
    // Com uma aba aberta, “todas” são as da lista dela (em Luz e névoa, as luzes e as áreas de névoa).
    const tab = sideTab?.tab
    const count = view.selectAll(accept ?? (tab ? (document) => listedInTab(tab, document) : undefined))
    setStatus(count ? `${count} ${count === 1 ? "selecionada" : "selecionadas"}.` : "Nada para selecionar.")
  }

  /** Conteúdo da aba da cena aberta no menu da direita. */
  function sidePanel(tab: SceneSideTab) {
    if (!scene) return <section className="scene-side-panel"><p className="hint">Abra uma cena na aba <b>Cenas</b> para ver as portas, as áreas e as luzes dela.</p></section>
    const children = store.children(scene.id)
    const current = selection.length === 1 ? selection[0]! : null
    // Tocar de novo na linha aberta fecha os campos (e solta a seleção).
    const focus = (id: string) => { if (current === id) viewRef.current?.cancel(); else viewRef.current?.focusItem(id) }
    const editor = (document: WorldDocument) => <ObjectFields document={document} scene={scene} store={store} put={put} />
    if (tab === "walls") return <WallsPanel walls={children.walls} cell={scene.data.grid.type === "none" ? 100 : scene.data.grid.size} put={put} selected={current} onFocus={focus} editor={editor} onSelectAll={() => selectAll()} />
    if (tab === "regions") return <RegionsPanel regions={children.regions} put={put} selected={current} onFocus={focus} editor={editor} sceneName={(id) => (id ? store.get<SceneData>(id)?.data.name ?? null : null)} onSelectAll={() => selectAll()} />
    const createFog = () => {
      const view = viewRef.current
      const id = newId()
      put(newFogArea(id, scene.id, view ? view.viewCenter() : { x: scene.data.width / 2, y: scene.data.height / 2 }, scene.data.grid.type === "none" ? 100 : scene.data.grid.size))
      // O mapa recebe a área no próximo desenho; então leva até ela e abre os campos.
      window.setTimeout(() => viewRef.current?.focusItem(id), 150)
    }
    return <LightingPanel scene={scene} lights={children.lights} put={put} selected={current} onFocus={focus} editor={editor} onSelectAll={() => selectAll((document) => document.type === "light")}>
      <FogAreasSection regions={children.regions} selected={current} onFocus={focus} onCreate={createFog} editor={editor} />
    </LightingPanel>
  }

  return <TokenNoteContext.Provider value={(tokenId) => openTokenNote.current(tokenId)}><div className={`scene-canvas ${propertiesOpen && selection.length ? "properties-open" : ""}`} tabIndex={0} onKeyDown={(event) => {
    if (!(event.target as HTMLElement).closest("input,select,textarea") && (event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())) {
      event.preventDefault()
      void (event.shiftKey || event.key.toLowerCase() === "y" ? history.redo() : history.undo()).catch(reportError)
    } else if (!(event.target as HTMLElement).closest("input,select,textarea") && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault()
      selectAll()
    } else keyboard.onKeyDown(event)
  }} onKeyUp={keyboard.onKeyUp} onBlur={keyboard.onBlur} onPointerDown={(event) => { if ((event.target as HTMLElement).tagName === "CANVAS") event.currentTarget.focus() }} onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
    <div ref={host} className="scene-host" />
    {!scene && <div className="canvas-placeholder floating"><strong>Nenhuma cena aberta</strong><p>Crie ou abra uma cena na aba <b>Cenas</b> do painel lateral.</p></div>}
    {scene && <>
      <button className="scene-tools-toggle ghost" aria-label="Mostrar ferramentas" aria-expanded={toolsOpen} onClick={() => setToolsOpen(value => !value)}><Wrench size={18} /> Ferramentas</button>
      <nav className={`scene-tools ${toolsOpen ? "open" : ""}`} aria-label="Ferramentas">
        {TOOLS.map(({ id, label, action, icon: Icon }) => <button key={id} className={tool === id ? "active" : ""} title={keyboardHints && shortcutOf(action) ? `${label} (${shortcutOf(action)})` : label} aria-label={label} aria-pressed={tool === id} onClick={() => { setTool(id); setToolsOpen(false); setContext(null) }}><Icon size={17} /></button>)}
        <span className="divider" />
        <button className={preview ? "active" : ""} title={scene.data.vision.enabled ? "Ver como os jogadores (névoa e escuridão)" : "Ver a escuridão como os jogadores (a névoa está desligada nesta cena)"} aria-label="Ver como os jogadores" aria-pressed={preview} onClick={() => setPreview((value) => !value)}><ScanEye size={17} /></button>
        <button title="Adicionar imagem (tile)" aria-label="Adicionar imagem" onClick={() => tileInput.current?.click()}><ImagePlus size={17} /></button>
        <input ref={tileInput} type="file" accept="image/*" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void addTile(file); event.target.value = "" }} />
      </nav>
      {tool === "draw" && <div className="draw-options" aria-label="Opções de desenho">
        {SHAPES.map(({ id, label, icon: Icon }) => <button key={id} className={drawOptions.shape === id ? "active" : ""} title={label} aria-label={label} onClick={() => setDrawOptions({ ...drawOptions, shape: id })}><Icon size={15} /></button>)}
        <label title="Cor do traço"><input type="color" value={drawOptions.strokeColor} onChange={(event) => setDrawOptions({ ...drawOptions, strokeColor: event.target.value })} /></label>
        <label title="Cor do preenchimento"><input type="color" value={drawOptions.fillColor} onChange={(event) => setDrawOptions({ ...drawOptions, fillColor: event.target.value, fillAlpha: drawOptions.fillAlpha || 0.35 })} /></label>
        <label className="range" title="Espessura"><input type="range" min={0} max={24} value={drawOptions.strokeWidth} onChange={(event) => setDrawOptions({ ...drawOptions, strokeWidth: Number(event.target.value) })} /></label>
      </div>}
      {tool === "ruler" && <div className="draw-options" aria-label="Opções da régua">
        <button className={shareRuler ? "active" : ""} aria-pressed={shareRuler} aria-label="Mostrar minha régua a todos" title={shareRuler ? "Jogadores e espectadores veem a sua régua: clique para medir só para você" : "Só você vê a régua: clique para mostrar a todos"} onClick={() => void vtt.player.setShareRuler(!shareRuler).catch(reportError)}><Users size={15} /></button>
        <span className="draw-options-label">{shareRuler ? "Todos veem a régua" : "Régua só para você"}</span>
      </div>}
      {tool === "region" && <div className="draw-options" aria-label="Forma da área">
        {REGION_SHAPES.map((shape) => { const Icon = shape === "rectangle" ? Square : Circle; return <button key={shape} className={regionShape === shape ? "active" : ""} title={REGION_SHAPE_LABELS[shape]} aria-label={REGION_SHAPE_LABELS[shape]} onClick={() => setRegionShape(shape)}><Icon size={15} /></button> })}
        <span className="draw-options-label">{REGION_SHAPE_LABELS[regionShape]}</span>
      </div>}
      {tool === "wall" && <div className="draw-options" aria-label="Tipo de parede">
        {WALL_KINDS.map((kind) => { const Icon = WALL_ICONS[kind]; return <button key={kind} className={wallKind === kind ? "active" : ""} title={WALL_LABELS[kind]} aria-label={WALL_LABELS[kind]} onClick={() => setWallKind(kind)}><Icon size={15} /></button> })}
        <span className="draw-options-label">{WALL_LABELS[wallKind]}</span>
      </div>}
      <nav className="scene-actions" aria-label="Comandos da cena">
        <button aria-label="Desfazer" title={keyboardHints ? "Desfazer (Ctrl+Z)" : "Desfazer"} disabled={!history.canUndo} onClick={() => void history.undo().catch(reportError)}><Undo2 size={18} /></button>
        <button aria-label="Refazer" title={keyboardHints ? "Refazer (Ctrl+Shift+Z)" : "Refazer"} disabled={!history.canRedo} onClick={() => void history.redo().catch(reportError)}><Redo2 size={18} /></button>
        <button aria-label="Afastar mapa" onClick={() => viewRef.current?.zoomBy(1 / 1.2)}><Minus size={18} /></button>
        <button aria-label="Aproximar mapa" onClick={() => viewRef.current?.zoomBy(1.2)}><Plus size={18} /></button>
        <button aria-label="Enquadrar cena" onClick={() => viewRef.current?.fitScene()}><Maximize2 size={18} /></button>
        <button aria-label="Ignorar grade" title={keyboardHints ? "Ignorar grade ao soltar (Alt)" : "Ignorar grade ao soltar"} aria-pressed={freePlacement} className={freePlacement ? "active" : ""} onClick={() => setFreePlacement(value => !value)}><Grid2X2 size={18} /></button>
      </nav>
      {selection.length > 0 && <div className="selection-actions" role="toolbar" aria-label="Comandos da seleção">
        <button aria-label="Propriedades do objeto" aria-expanded={propertiesOpen} onClick={() => setPropertiesOpen(value => !value)}><SlidersHorizontal size={18} /></button>
        <button aria-label="Mover seleção para a esquerda" onClick={() => viewRef.current?.nudgeSelection(-1, 0)}><ArrowLeft size={18} /></button>
        <button aria-label="Mover seleção para cima" onClick={() => viewRef.current?.nudgeSelection(0, -1)}><ArrowUp size={18} /></button>
        <button aria-label="Mover seleção para baixo" onClick={() => viewRef.current?.nudgeSelection(0, 1)}><ArrowDown size={18} /></button>
        <button aria-label="Mover seleção para a direita" onClick={() => viewRef.current?.nudgeSelection(1, 0)}><ArrowRight size={18} /></button>
        <button aria-label="Ocultar ou mostrar seleção" onClick={() => viewRef.current?.toggleHiddenSelection()}><EyeOff size={18} /></button>
        <button aria-label="Espelhar seleção" onClick={() => viewRef.current?.flipSelection()}><UserRound size={18} /></button>
        <button aria-label="Apagar seleção" onClick={() => viewRef.current?.deleteSelection()}><Trash2 size={18} /></button>
        <button aria-label="Soltar seleção" onClick={() => viewRef.current?.cancel()}><X size={18} /></button>
      </div>}
      {context && <div className="scene-context-menu" role="menu" aria-label="Ações do objeto" style={{ left: Math.max(8, Math.min(context.x, (host.current?.clientWidth ?? 320) - 224)), top: Math.max(8, Math.min(context.y, (host.current?.clientHeight ?? 500) - 220)) }}>
        <button role="menuitem" onClick={() => { setPropertiesOpen(true); setContext(null) }}>Editar objeto</button>
        <button role="menuitem" onClick={() => { viewRef.current?.toggleHiddenSelection(); setContext(null) }}>Ocultar / mostrar</button>
        {store.get(context.id)?.type === "token" && library && <button role="menuitem" onClick={() => { keep(context.id); setContext(null) }}>Guardar na biblioteca</button>}
        <button role="menuitem" onClick={() => { viewRef.current?.deleteSelection(); setContext(null) }}>Apagar</button>
        <button role="menuitem" onClick={() => setContext(null)}>Fechar menu</button>
      </div>}
      {(() => {
        const panel = selected && propertiesOpen && noteView?.tokenId === selected.id && properties
          ? <WikiNotePanel key={noteView.path} path={noteView.path} onOpenUrl={onOpenUrl} onShowToken={() => setNoteView(null)} onClose={() => { setNoteView(null); setPropertiesOpen(false) }} />
          : selected && propertiesOpen
          ? <PropertiesPanel key={selected.id} document={selected} scene={scene} store={store} put={put} inRail={Boolean(properties)} onKeep={selected.type === "token" && library ? () => keep(selected.id) : undefined} onRemove={() => viewRef.current?.deleteSelection()} onClose={() => setPropertiesOpen(false)} />
          : selection.length > 1 && propertiesOpen
            ? <div className="properties multi"><strong>{selection.length} objetos selecionados</strong><div className="row-actions"><button className="ghost" onClick={() => viewRef.current?.toggleHiddenSelection()}><EyeOff size={14} /> Ocultar/mostrar</button><button className="ghost danger" onClick={() => viewRef.current?.deleteSelection()}><Trash2 size={14} /> Excluir</button></div>{(() => {
              // U12: um modelo de barra aplicado de uma vez aos tokens selecionados (quem já tem a barra fica como está).
              const tokens = selection.map((id) => store.get<TokenData>(id)).filter((document): document is WorldDocument<TokenData> => document?.type === "token")
              return tokens.length > 1 && <AddBar label={`Acrescentar barra aos ${tokens.length} tokens`} bars={[]} templates={barTemplates(store.tokens().map((token) => token.data))}
                onAdd={(bar) => tokens.forEach((token) => put({ id: token.id, type: "token", parentId: token.parentId, data: { ...token.data, bars: addBar(token.data.bars, bar) } }))} />
            })()}</div>
            : null
        if (!panel || !properties) return panel
        return properties.host ? createPortal(panel, properties.host) : null
      })()}
      <footer className="scene-status">
        <span>{status || (!keyboardHints ? "Arraste para mover o mapa · use dois dedos para aproximar · escolha ferramentas e ações nos botões" : TOOL_HINTS[tool] || "Botão direito ou WASD/setas movem o mapa · roda do mouse aproxima · Shift + direção move a seleção · Alt ao soltar um token ignora a grade")}</span>
        <button className="link" onClick={() => viewRef.current?.fitScene()}>Enquadrar cena</button>
      </footer>
    </>}
    {error && <button className="scene-error" onClick={() => setError("")}>{error} ✕</button>}
    {sideTab?.tab && sideTab.host && createPortal(sidePanel(sideTab.tab), sideTab.host)}
  </div></TokenNoteContext.Provider>

}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

/** Número que só grava ao sair do campo ou apertar Enter. */
/** `label` só fora de um `Field` (que já dá o nome ao campo). */
function NumberInput({ value, onCommit, step = 1, min, label }: { value: number; onCommit: (value: number) => void; step?: number; min?: number; label?: string }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => { const parsed = Number(draft.replace(",", ".")); if (Number.isFinite(parsed) && parsed !== value) onCommit(parsed); else setDraft(String(value)) }
  return <input inputMode="decimal" aria-label={label} value={draft} step={step} min={min} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") commit() }} />
}

function TextInput({ value, onCommit, placeholder, label }: { value: string; onCommit: (value: string) => void; placeholder?: string; label?: string }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const commit = () => { if (draft !== value) onCommit(draft) }
  return <input aria-label={label} value={draft} placeholder={placeholder} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") commit() }} />
}

function PropertiesPanel({ document, scene, store, put, inRail, onKeep, onRemove, onClose }: { document: WorldDocument; scene: WorldDocument<SceneData>; store: DocumentStore; put: (input: DocumentInput) => void; inRail: boolean; onKeep?: () => void; onRemove: () => void; onClose: () => void }) {
  const update = (patch: Record<string, unknown>) => put({ id: document.id, type: document.type, parentId: document.parentId, data: { ...(document.data as object), ...patch } })
  const data = document.data as { hidden?: boolean; locked?: boolean }
  const title = { token: "Token", tile: "Imagem", drawing: "Desenho", note: "Nota", wall: "Parede", light: "Luz", sound: "Som", region: "Área" }[document.type as "token"] ?? "Objeto"
  const body = <>
    <header>
      <strong>{title}</strong>
      <div className="row-actions">
        {"hidden" in data && <button className={`icon-toggle ${data.hidden ? "active" : ""}`} title={document.type === "light" ? (data.hidden ? "Apagada (H)" : "Acesa (H)") : document.type === "sound" ? (data.hidden ? "Desligado (H)" : "Ligado (H)") : data.hidden ? "Oculto para os jogadores (H)" : "Visível para os jogadores (H)"} aria-label="Ocultar" onClick={() => update({ hidden: !data.hidden })}>{data.hidden ? <EyeOff size={15} /> : <Eye size={15} />}</button>}
        {"locked" in data && <button className={`icon-toggle ${data.locked ? "active" : ""}`} title={data.locked ? "Travado" : "Travar posição"} aria-label="Travar" onClick={() => update({ locked: !data.locked })}><Lock size={15} /></button>}
        {onKeep && <button className="icon-toggle" title="Guardar na biblioteca (para usar em qualquer mesa)" aria-label="Guardar na biblioteca" onClick={onKeep}><BookmarkPlus size={15} /></button>}
        <button className="icon-toggle danger" title="Excluir (Delete)" aria-label="Excluir" onClick={onRemove}><Trash2 size={15} /></button>
        <button className="icon-toggle" aria-label="Fechar propriedades" onClick={onClose}><X size={15} /></button>
      </div>
    </header>
    <ObjectFields document={document} scene={scene} store={store} put={put} />
  </>
  // No trilho da mesa a largura é a do trilho; sozinho sobre o mapa, o painel tem a própria alça.
  return inRail
    ? <section className="properties rail" aria-label={`Propriedades: ${title}`}>{body}</section>
    : <ResizablePanel id="vtt-properties" label={`Propriedades: ${title}`} width={290} className="properties">{body}</ResizablePanel>
}

/** Os campos de cada tipo de objeto: nas propriedades e nas listas das abas da cena. */
function ObjectFields({ document, scene, store, put }: { document: WorldDocument; scene: WorldDocument<SceneData>; store: DocumentStore; put: (input: DocumentInput) => void }) {
  const update = (patch: Record<string, unknown>) => put({ id: document.id, type: document.type, parentId: document.parentId, data: { ...(document.data as object), ...patch } })
  return <>
    {document.type === "token" && <TokenFields tokenId={document.id} data={document.data as TokenData} scene={scene} store={store} update={update} />}
    {document.type === "tile" && <TileFields data={document.data as TileData} update={update} />}
    {document.type === "drawing" && <DrawingFields data={document.data as DrawingData} update={update} />}
    {document.type === "note" && <NoteFields data={document.data as NoteData} update={update} />}
    {document.type === "wall" && <WallFields data={document.data as WallData} update={update} />}
    {document.type === "light" && <LightFields data={document.data as LightData} update={update} />}
    {document.type === "sound" && <SoundFields data={document.data as SoundData} update={update} />}
    {document.type === "region" && <RegionFields id={document.id} data={document.data as RegionData} store={store} update={update} />}
    {document.type === "region" && <RegionFogFields sceneId={scene.id} scene={scene.data} data={document.data as RegionData} update={update} />}
  </>
}

function ImagePicker({ kind, path, onChange }: { kind: AssetKind; path: string | null; onChange: (path: string | null, size?: { width: number; height: number }) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  return <div className="image-picker">
    {path ? <img src={resolveAssetUrl(path)} alt="" /> : <span className="empty">Sem imagem</span>}
    <div>
      <button className="ghost" disabled={busy} onClick={() => input.current?.click()}><ImagePlus size={14} /> {path ? "Trocar" : "Escolher"}</button>
      {path && <button className="link" onClick={() => onChange(null)}>Remover</button>}
    </div>
    <input ref={input} type="file" accept="image/*" hidden onChange={(event) => {
      const file = event.target.files?.[0]
      event.target.value = ""
      if (!file) return
      setBusy(true)
      void importImage(kind, file).then((image) => onChange(image.path, image)).finally(() => setBusy(false))
    }} />
  </div>
}

/** Assentos da sala (`player-1`…): o jogador daquele assento pode mover este token. */
const PLAYER_SLOTS = Array.from({ length: 12 }, (_, index) => `player-${index + 1}`)

function TokenFields({ tokenId, data, scene, store, update }: { tokenId: string; data: TokenData; scene: WorldDocument<SceneData>; store: DocumentStore; update: (patch: Partial<TokenData>) => void }) {
  const vault = useOptionalVault()
  const [choosing, setChoosing] = useState(false)
  const [reimporting, setReimporting] = useState(false)
  const [noteError, setNoteError] = useState("")
  const openNote = useContext(TokenNoteContext)
  const toast = useToast()
  // Desfazer volta só o que a nota mudou; se o token sumiu ou já foi mexido, avisa em vez de recriar ou apagar edições.
  const undoToast = async (before: TokenData, after: TokenData) => {
    if (!await undoTokenEdit(store, tokenId, before, after)) toast("Nada para desfazer: o token foi removido ou já mudou.")
  }
  // O mestre remoto não tem o cofre: lá o token mostra a nota só pelo nome.
  const local = Boolean(vault?.index) && Boolean(library)
  const source = data.notePath && vault?.index ? wikiTokenSource(vault.index, data.notePath) : null
  const act = (work: Promise<void>) => { setNoteError(""); void work.catch((reason: unknown) => setNoteError(reason instanceof Error ? reason.message : String(reason))) }
  return <>
    <Field label="Nota">
      {data.notePath
        ? <div className="note-token-link">
          {source ? <a href={href(noteRoute(data.notePath))}>{source.name}</a> : <span className="small">{noteName(data.notePath)}: nota não encontrada</span>}
          {source && vault?.index?.note(data.notePath) && openNote && <button className="ghost" type="button" onClick={() => openNote(tokenId)}>Ver nota</button>}
          {local && <OverflowMenu label="Mais ações da nota" items={[
            { label: "Trocar nota…", onSelect: () => setChoosing(true) },
            ...(source ? [{ label: "Importar de novo da nota…", onSelect: () => setReimporting(true) }] : []),
            { label: "Desvincular", onSelect: () => update({ notePath: undefined }) },
          ]} />}
          {/* U47: sem o cofre, o mestre remoto não troca nem reimporta a nota, mas pode desvincular (só muda o token). */}
          {!local && remoteMaster && <OverflowMenu label="Mais ações da nota" items={[{ label: "Desvincular", onSelect: () => update({ notePath: undefined }) }]} />}
        </div>
        : <div className="note-token-link">
          <span className="small muted">Token sem nota da Wiki.</span>
          {local && <button className="ghost" type="button" onClick={() => setChoosing(true)}>Ligar a uma nota…</button>}
        </div>}
      {noteError && <small className="hint danger" role="alert">{noteError}</small>}
    </Field>
    {choosing && vault?.index && <WikiTokenPicker sources={listWikiTokens(vault.index, "Wikis/")} current={data.notePath} onClose={() => setChoosing(false)} onPick={(picked) => {
      setChoosing(false)
      // U94: a nota só preenche o que o token ainda tem no padrão; o aviso diz o que veio dela e deixa desfazer.
      act(linkWikiToken(store, tokenId, picked, source).then(({ before, after, filled }) => toast(linkedTokenMessage(picked.name, filled), { label: "Desfazer", run: () => undoToast(before, after) })))
    }} />}
    {reimporting && source && <ConfirmDialog title="Importar de novo da nota?" confirmLabel="Importar de novo" onClose={() => setReimporting(false)} onConfirm={async () => {
      const { before, after } = await reimportWikiToken(store, tokenId, source)
      toast(`Token atualizado com os dados de ${source.name}.`, { label: "Desfazer", run: () => undoToast(before, after) })
    }}>
      Nome, imagem, tamanho, disposição e barras deste token voltam a ser os da nota <strong>{source.name}</strong>; o que você mudou neles se perde. O valor atual das barras de mesmo nome fica.
    </ConfirmDialog>}
    <ImagePicker kind="tokens" path={data.image} onChange={(image) => update({ image })} />
    <Field label="Nome"><TextInput value={data.name} onCommit={(name) => update({ name })} /></Field>
    <div className="field-row">
      <Field label="Posição X"><NumberInput value={data.x} onCommit={(x) => update({ x })} /></Field>
      <Field label="Posição Y"><NumberInput value={data.y} onCommit={(y) => update({ y })} /></Field>
    </div>
    <div className="field token-size-field"><span aria-hidden="true">Tamanho (células)</span><TokenSizeField value={data.size} onCommit={(size) => update({ size, ...snapTokenCenter({ x: data.x, y: data.y }, size, scene.data.grid) })} /></div>
    <div className="field-row">
      <Field label="Elevação"><NumberInput value={data.elevation} onCommit={(elevation) => update({ elevation })} /></Field>
      <Field label="Rotação"><NumberInput value={data.rotation} step={15} onCommit={(rotation) => update({ rotation })} /></Field>
    </div>
    <Field label="Disposição"><select value={data.disposition} onChange={(event) => update({ disposition: event.target.value as TokenDisposition })}>{TOKEN_DISPOSITIONS.map((disposition) => <option key={disposition} value={disposition}>{DISPOSITION_LABELS[disposition]}</option>)}</select></Field>
    <Field label="Controlado por"><select aria-label="Jogador que controla o token" value={data.playerSlotId ?? ""} onChange={(event) => update({ playerSlotId: event.target.value || undefined, ...(event.target.value ? { disposition: "player" as TokenDisposition } : {}) })}><option value="">Ninguém (só o mestre)</option>{PLAYER_SLOTS.map((slot, index) => <option key={slot} value={slot}>Jogador {index + 1}</option>)}</select></Field>
    <label className="check"><input type="checkbox" checked={data.showName} onChange={(event) => update({ showName: event.target.checked })} /> Mostrar nome</label>
    <label className="check"><input type="checkbox" checked={data.mirror} onChange={(event) => update({ mirror: event.target.checked })} /> Espelhar a imagem (F)</label>
    <div className="bars">
      <span className="field-label">Visão e luz</span>
      <label className="check"><input type="checkbox" checked={data.vision.enabled} onChange={(event) => update({ vision: { ...data.vision, enabled: event.target.checked } })} /> Tem visão (aliados revelam o mapa aos jogadores)</label>
      <div className="field-row">
        <Field label="Enxerga no escuro (células)"><NumberInput value={data.vision.range} step={1} min={0} onCommit={(range) => update({ vision: { ...data.vision, range: Math.max(0, range) } })} /></Field>
      </div>
      <label className="check" title="Enxerga dentro da escuridão em toda a linha de visão. Paredes continuam bloqueando, e a névoa de guerra continua valendo."><input type="checkbox" checked={data.vision.ignoreDarkness} onChange={(event) => update({ vision: { ...data.vision, ignoreDarkness: event.target.checked } })} /> Ignorar Escuridão (não atravessa paredes nem a névoa)</label>
      <div className="field-row">
        <Field label="Luz plena (células)"><NumberInput value={data.light.bright} step={1} min={0} onCommit={(bright) => update({ light: { ...data.light, bright: Math.max(0, bright), dim: Math.max(data.light.dim, bright) } })} /></Field>
        <Field label="Penumbra (células)"><NumberInput value={data.light.dim} step={1} min={0} onCommit={(dim) => update({ light: { ...data.light, dim: Math.max(0, dim) } })} /></Field>
        <Field label="Cor"><input type="color" value={data.light.color} onChange={(event) => update({ light: { ...data.light, color: event.target.value } })} /></Field>
      </div>
      {!isAlly(data.disposition) && <small className="hint">Só tokens Jogador e Aliado revelam o mapa. A luz vale para qualquer token visível.</small>}
      {data.disposition === "player" && <small className="hint">Jogador: quem está na sala pode mover este token (se permitido no painel Sala).</small>}
    </div>
    <TokenBars bars={data.bars} templates={barTemplates(store.tokens().map((token) => token.data))} onChange={(bars) => update({ bars })} />
  </>
}

/**
 * Barras do token (U12): quantas o mestre quiser, com nome, cor, valor, máximo e quem vê na sala; sobe, desce e remove.
 * “Acrescentar barra” oferece os nomes já usados nesta mesa (modelos), para não redigitar em cada token.
 */
function TokenBars({ bars, templates, onChange }: { bars: TokenBar[]; templates: TokenBar[]; onChange: (bars: TokenBar[]) => void }) {
  const setBar = (index: number, patch: Partial<TokenBar>) => onChange(bars.map((bar, current) => current === index ? { ...bar, ...patch } : bar))
  const free = templates.filter((template) => !bars.some((bar) => bar.label.trim().toLocaleLowerCase("pt-BR") === template.label.trim().toLocaleLowerCase("pt-BR")))
  return <div className="bars">
    <span className="field-label">Barras{bars.length ? ` · ${bars.length}` : ""}</span>
    {bars.map((bar, index) => <div key={index} className="bar-card" role="group" aria-label={`Barra ${bar.label}`}>
      <div className="bar-row">
        <input type="color" aria-label={`Cor de ${bar.label}`} value={bar.color} onChange={(event) => setBar(index, { color: event.target.value })} />
        <TextInput label="Nome da barra" value={bar.label} onCommit={(label) => label.trim() && setBar(index, { label: label.trim().slice(0, 24) })} />
        <button className="icon-toggle" aria-label={`Subir ${bar.label}`} disabled={index === 0} onClick={() => onChange(moveBar(bars, index, -1))}><ArrowUp size={14} /></button>
        <button className="icon-toggle" aria-label={`Descer ${bar.label}`} disabled={index === bars.length - 1} onClick={() => onChange(moveBar(bars, index, 1))}><ArrowDown size={14} /></button>
        <button className="icon-toggle danger" aria-label={`Remover ${bar.label}`} onClick={() => onChange(bars.filter((_, current) => current !== index))}><X size={14} /></button>
      </div>
      <div className="bar-row">
        <NumberInput label={`${bar.label} atual`} value={bar.value} onCommit={(value) => setBar(index, { value })} />
        <span aria-hidden="true">/</span>
        <NumberInput label={`${bar.label} máximo`} value={bar.max} min={0} onCommit={(max) => setBar(index, { max })} />
        <select aria-label={`Quem vê ${bar.label}`} value={bar.visibility ?? "padrao"} onChange={(event) => { const visibility = event.target.value as BarVisibility; setBar(index, { visibility: visibility === "padrao" ? undefined : visibility }) }}>
          {BAR_VISIBILITIES.map((visibility) => <option key={visibility} value={visibility}>{BAR_VISIBILITY_LABELS[visibility]}</option>)}
        </select>
      </div>
    </div>)}
    {bars.length < MAX_TOKEN_BARS && <AddBar templates={free} bars={bars} onAdd={(bar) => onChange(addBar(bars, bar))} />}
  </div>
}

/** Seletor “Acrescentar barra…”: um modelo da mesa ou uma barra nova em branco. */
function AddBar({ templates, bars, onAdd, label = "Acrescentar barra" }: { templates: TokenBar[]; bars: TokenBar[]; onAdd: (bar: TokenBar) => void; label?: string }) {
  return <select aria-label={label} value="" onChange={(event) => {
    const value = event.target.value
    if (!value) return
    const template = templates.find((bar) => bar.label === value)
    const name = newBarLabel(bars)
    onAdd(template ?? { label: name, value: 10, max: 10, color: barColor(name) })
  }}>
    <option value="">+ {label}…</option>
    {templates.map((bar) => <option key={bar.label} value={bar.label}>{bar.label} (máx. {bar.max})</option>)}
    <option value="__nova__">Nova barra</option>
  </select>
}

function TileFields({ data, update }: { data: TileData; update: (patch: Partial<TileData>) => void }) {
  const aspect = data.height / data.width
  return <>
    <ImagePicker kind="tiles" path={data.image} onChange={(image, size) => update(size ? { image, height: Math.round(data.width * (size.height / size.width)) } : { image })} />
    <div className="field-row">
      <Field label="Largura"><NumberInput value={data.width} onCommit={(width) => update({ width, height: Math.round(width * aspect) })} /></Field>
      <Field label="Altura"><NumberInput value={data.height} onCommit={(height) => update({ height })} /></Field>
      <Field label="Rotação"><NumberInput value={data.rotation} step={15} onCommit={(rotation) => update({ rotation })} /></Field>
    </div>
    <Field label="Camada"><select value={data.layer} onChange={(event) => update({ layer: event.target.value as TileData["layer"] })}><option value="below">Abaixo dos tokens</option><option value="above">Acima dos tokens (telhados, copas)</option></select></Field>
    <Field label={`Opacidade: ${Math.round(data.alpha * 100)}%`}><input type="range" min={0.1} max={1} step={0.05} value={data.alpha} onChange={(event) => update({ alpha: Number(event.target.value) })} /></Field>
  </>
}

function DrawingFields({ data, update }: { data: DrawingData; update: (patch: Partial<DrawingData>) => void }) {
  return <>
    {data.shape === "text" && <>
      <Field label="Texto"><TextInput value={data.text} onCommit={(text) => update({ text })} /></Field>
      <Field label="Tamanho da fonte"><NumberInput value={data.fontSize} onCommit={(fontSize) => update({ fontSize })} /></Field>
    </>}
    <div className="field-row">
      <Field label={data.shape === "text" ? "Cor" : "Traço"}><input type="color" value={data.strokeColor} onChange={(event) => update({ strokeColor: event.target.value })} /></Field>
      {data.shape !== "text" && <Field label="Espessura"><NumberInput value={data.strokeWidth} onCommit={(strokeWidth) => update({ strokeWidth })} /></Field>}
      {(data.shape === "rectangle" || data.shape === "ellipse") && <Field label="Preenchimento"><input type="color" value={data.fillColor} onChange={(event) => update({ fillColor: event.target.value, fillAlpha: data.fillAlpha || 0.35 })} /></Field>}
    </div>
    {(data.shape === "rectangle" || data.shape === "ellipse") && <Field label={`Opacidade do preenchimento: ${Math.round(data.fillAlpha * 100)}%`}><input type="range" min={0} max={1} step={0.05} value={data.fillAlpha} onChange={(event) => update({ fillAlpha: Number(event.target.value) })} /></Field>}
  </>
}

function WallFields({ data, update }: { data: WallData; update: (patch: Partial<WallData>) => void }) {
  return <>
    <Field label="Tipo"><select value={data.kind} onChange={(event) => update({ kind: event.target.value as WallKind })}>{WALL_KINDS.map((kind) => <option key={kind} value={kind}>{WALL_LABELS[kind]}</option>)}</select></Field>
    {data.kind !== "wall" && <label className="check"><input type="checkbox" checked={data.open} onChange={(event) => update({ open: event.target.checked })} /> Aberta (deixa ver através)</label>}
    {data.kind === "door" && <label className="check"><input type="checkbox" checked={data.doorLocked} onChange={(event) => update({ doorLocked: event.target.checked })} /> Trancada (só o mestre abre)</label>}
    {data.kind === "door" && <small className="hint">{data.doorLocked ? "Os jogadores veem o cadeado e não abrem." : "Os jogadores abrem e fecham clicando no ícone da porta, quando a veem."}</small>}
    {data.kind === "secret" && <small className="hint">Os jogadores não veem a porta secreta: só o mestre abre.</small>}
    <small className="hint">Paredes e portas fechadas bloqueiam visão e luz. Porta secreta aparece para os jogadores como parede comum. Arraste as pontas para ajustar.</small>
  </>
}

function LightFields({ data, update }: { data: LightData; update: (patch: Partial<LightData>) => void }) {
  return <>
    <div className="field-row">
      <Field label="Luz plena (células)"><NumberInput value={data.bright} step={1} min={0} onCommit={(bright) => update({ bright: Math.max(0, bright), dim: Math.max(data.dim, bright) })} /></Field>
      <Field label="Penumbra (células)"><NumberInput value={data.dim} step={1} min={0} onCommit={(dim) => update({ dim: Math.max(0, dim) })} /></Field>
    </div>
    <div className="field-row">
      <Field label="Cor"><input type="color" value={data.color} onChange={(event) => update({ color: event.target.value })} /></Field>
      <Field label={`Intensidade da cor: ${Math.round(data.alpha * 100)}%`}><input type="range" min={0} max={1} step={0.05} value={data.alpha} onChange={(event) => update({ alpha: Number(event.target.value) })} /></Field>
    </div>
    <label className="check"><input type="checkbox" checked={data.hidden} onChange={(event) => update({ hidden: event.target.checked })} /> Apagada</label>
  </>
}

function SoundFields({ data, update }: { data: SoundData; update: (patch: Partial<SoundData>) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState("")
  return <>
    <div className="row-actions">
      <button className="ghost" disabled={busy} onClick={() => input.current?.click()}><AudioLines size={14} /> {data.audio ? "Trocar áudio" : "Escolher áudio"}</button>
      {data.audio && <button className="link" onClick={() => update({ audio: null })}>Remover</button>}
    </div>
    <small className="hint">{busy ? "Importando…" : name || (data.audio ? "Áudio escolhido." : "Sem áudio: o som não toca.")}</small>
    <input ref={input} type="file" accept="audio/*,.mp3,.ogg,.wav,.m4a,.flac,.webm,.opus" hidden onChange={(event) => {
      const file = event.target.files?.[0]
      event.target.value = ""
      if (!file) return
      setBusy(true)
      void file.arrayBuffer().then((bytes) => vtt.assets.import("audio", file.name, new Uint8Array(bytes))).then((audio) => { setName(file.name); update({ audio }) }).finally(() => setBusy(false))
    }} />
    <div className="field-row">
      <Field label="Alcance (células)"><NumberInput value={data.radius} step={1} min={0.5} onCommit={(radius) => update({ radius })} /></Field>
      <Field label={`Volume: ${Math.round(data.volume * 100)}%`}><input type="range" min={0} max={1} step={0.05} value={data.volume} onChange={(event) => update({ volume: Number(event.target.value) })} /></Field>
    </div>
    <label className="check"><input type="checkbox" checked={data.walls} onChange={(event) => update({ walls: event.target.checked })} /> Paredes abafam o som</label>
    <label className="check"><input type="checkbox" checked={data.hidden} onChange={(event) => update({ hidden: event.target.checked })} /> Desligado</label>
    <small className="hint">Toca em loop, no canal Ambiente, mais alto quanto mais perto o aliado mais próximo estiver.</small>
  </>
}

function RegionFields({ id, data, store, update }: { id: string; data: RegionData; store: DocumentStore; update: (patch: Partial<RegionData>) => void }) {
  const targetScene = data.teleport.sceneId ?? (data.teleport.regionId ? store.get(data.teleport.regionId)?.parentId ?? null : null)
  const targets = targetScene ? store.children(targetScene).regions.filter((region) => region.id !== id) : []
  return <>
    <Field label="Nome"><TextInput value={data.name} onCommit={(name) => update({ name })} /></Field>
    <div className="field-row">
      <Field label="Forma"><select value={data.shape} onChange={(event) => update({ shape: event.target.value as RegionShape })}>{REGION_SHAPES.map((shape) => <option key={shape} value={shape}>{REGION_SHAPE_LABELS[shape]}</option>)}</select></Field>
      <Field label="Largura"><NumberInput value={data.width} onCommit={(width) => update({ width })} /></Field>
      <Field label="Altura"><NumberInput value={data.height} onCommit={(height) => update({ height })} /></Field>
      <Field label="Cor"><input type="color" value={data.color} onChange={(event) => update({ color: event.target.value })} /></Field>
    </div>
    <label className="check"><input type="checkbox" checked={data.enabled} onChange={(event) => update({ enabled: event.target.checked })} /> Ativa (os comportamentos disparam)</label>
    <label className="check"><input type="checkbox" checked={data.visible} onChange={(event) => update({ visible: event.target.checked })} /> Visível aos jogadores</label>
    <Field label="Dispara com"><select value={data.trigger} onChange={(event) => update({ trigger: event.target.value as RegionTrigger })}>{REGION_TRIGGERS.map((trigger) => <option key={trigger} value={trigger}>{REGION_TRIGGER_LABELS[trigger]}</option>)}</select></Field>

    <div className="bars">
      <label className="check"><input type="checkbox" checked={data.teleport.enabled} onChange={(event) => update({ teleport: { ...data.teleport, enabled: event.target.checked } })} /> <strong>Teleporte</strong></label>
      {data.teleport.enabled && <>
        <Field label="Cena de destino"><select value={targetScene ?? ""} onChange={(event) => update({ teleport: { ...data.teleport, sceneId: event.target.value || null, regionId: null } })}><option value="">Escolha…</option>{store.scenes().map((scene) => <option key={scene.id} value={scene.id}>{scene.data.name}</option>)}</select></Field>
        {targetScene && <Field label="Área de destino"><select value={data.teleport.regionId ?? ""} onChange={(event) => update({ teleport: { ...data.teleport, sceneId: targetScene, regionId: event.target.value || null } })}><option value="">Escolha…</option>{targets.map((region) => <option key={region.id} value={region.id}>{region.data.name}</option>)}</select></Field>}
        {targetScene && targets.length === 0 && <small className="hint">Crie uma área na cena de destino para o token chegar nela.</small>}
      </>}
    </div>

    <div className="bars">
      <label className="check"><input type="checkbox" checked={data.text.enabled} onChange={(event) => update({ text: { ...data.text, enabled: event.target.checked } })} /> <strong>Texto ao entrar</strong></label>
      {data.text.enabled && <>
        <Field label="Mensagem (vai aos Acontecimentos das Notas e sobe sobre o token)"><TextInput value={data.text.message} placeholder="O chão range sob seus pés…" onCommit={(message) => update({ text: { ...data.text, message } })} /></Field>
        <label className="check"><input type="checkbox" checked={data.text.once} onChange={(event) => update({ text: { ...data.text, once: event.target.checked } })} /> Só uma vez (desliga depois de mostrar)</label>
      </>}
    </div>

    <div className="bars">
      <label className="check"><input type="checkbox" checked={data.terrain.enabled} onChange={(event) => update({ terrain: { ...data.terrain, enabled: event.target.checked } })} /> <strong>Terreno difícil</strong></label>
      {data.terrain.enabled && <Field label="Cada célula conta como"><NumberInput value={data.terrain.multiplier} step={0.5} min={1} onCommit={(multiplier) => update({ terrain: { ...data.terrain, multiplier: Math.max(1, multiplier) } })} /></Field>}
      {data.terrain.enabled && <small className="hint">A régua conta o trecho dentro da área multiplicado. Os jogadores só contam se a área estiver visível para eles.</small>}
    </div>
  </>
}

function NoteFields({ data, update }: { data: NoteData; update: (patch: Partial<NoteData>) => void }) {
  return <>
    <Field label="Rótulo"><TextInput value={data.label} onCommit={(label) => update({ label })} /></Field>
    <Field label="Nota do cofre (opcional)"><TextInput value={data.notePath} placeholder="Wikis/Locais/Porto.md" onCommit={(notePath) => update({ notePath, url: notePath ? "" : data.url })} /></Field>
    <Field label="Página ligada (duplo clique abre no navegador)"><TextInput value={data.url} placeholder="https://runas-dm.pages.dev/wiki" onCommit={(url) => update({ url })} /></Field>
    <Field label="Cor"><input type="color" value={data.color} onChange={(event) => update({ color: event.target.value })} /></Field>
  </>
}
