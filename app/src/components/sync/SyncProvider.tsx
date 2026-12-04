import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { parseDevices } from "../../core/sync/devices"
import { parsePairingLink } from "../../core/sync/pairing"
import { SyncService, type SyncStatus } from "../../core/sync/service"
import type { SyncShell } from "../../core/sync/shell"
import { navigate } from "../../lib/router"
import { useVault } from "../../platform/VaultProvider"
import { reasonText, useToast } from "../ui"
import { useHeldWorld, type HeldWorld } from "./held-world"

/** Opções deste aparelho (não viajam): “Sincronizar sozinho”, “Incluir as mesas do VTT” e a VPN pessoal. */
export interface SyncPrefs { auto: boolean; includeWorlds: boolean; vpn: boolean }
const PREFS_KEY = "runas-codex:sincronizacao"
/** S2 e S3: mesas incluídas e rodadas sozinhas depois de parear. A VPN fica desligada até a pessoa ligar. */
const DEFAULT_PREFS: SyncPrefs = { auto: true, includeWorlds: true, vpn: false }

function readPrefs(): SyncPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Record<string, unknown>
    const flag = (key: keyof SyncPrefs) => (typeof saved[key] === "boolean" ? saved[key] : DEFAULT_PREFS[key])
    return { auto: flag("auto"), includeWorlds: flag("includeWorlds"), vpn: flag("vpn") }
  } catch {
    return DEFAULT_PREFS
  }
}

/** Evento que a casca dispara com um link `runas://parear?…` (o QR lido pela câmera do sistema). */
export const SYNC_LINK_EVENT = "runas-codex:parear"

export interface SyncState {
  /** O aparelho tem a casca da sincronização e há um cofre aberto. */
  supported: boolean
  service: SyncService | null
  status: SyncStatus | null
  prefs: SyncPrefs
  setPref<K extends keyof SyncPrefs>(key: K, value: SyncPrefs[K]): void
  /** A sincronização não abriu (chave, porta, disco). */
  error: string | null
  /** Abre o serviço. Sem aparelho pareado ele só abre quando a pessoa entra em Configurações › Sincronização. */
  start(): Promise<SyncService | null>
  /** Pareia como convidado a partir de um link `runas://parear`. */
  pairLink(link: string): Promise<void>
  /** U129: a mesa do VTT aberta agora (na tela ou com a sala ligada); os arquivos dela chegam ao fechar. */
  openWorld: HeldWorld | null
}

const SyncContext = createContext<SyncState | null>(null)

/**
 * U128: liga a sincronização ao cofre aberto. Com aparelho pareado, abre logo (servidor, farol, rodadas); sem pareado,
 * nada escuta a rede até a pessoa abrir a tela. Trocar de cofre fecha o serviço e abre o do cofre novo.
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const vault = useVault()
  const toast = useToast()
  const platform = vault.platform
  const vaultKey = vault.info?.path ?? null
  const [service, setService] = useState<SyncService | null>(null)
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [prefs, setPrefs] = useState(readPrefs)
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const shellRef = useRef<Promise<SyncShell> | null>(null)
  const current = useRef<SyncService | null>(null)
  /** Abrir e fechar em fila: dois serviços nunca disputam a mesma casca (servidor, farol). */
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const waiters = useRef<((service: SyncService | null) => void)[]>([])
  /** Para qual cofre alguém pediu a sincronização aberta (a tela, um link, ou já haver par). */
  const [wantedFor, setWantedFor] = useState<string | null>(null)
  const supported = Boolean(platform.syncShell) && vaultKey !== null
  const wanted = supported && wantedFor === vaultKey

  // U129: a mesa aberta (ou com a sala ligada) só recebe as mudanças depois de fechar. Fechada, a rodada de novo.
  const again = useCallback(() => { if (prefsRef.current.auto) void current.current?.syncNow() }, [])
  const { held, open } = useHeldWorld(supported, status, again)
  const heldRef = useRef<HeldWorld | null>(held)
  heldRef.current = held

  const shell = useCallback((): Promise<SyncShell> => (shellRef.current ??= platform.syncShell!()), [platform])
  const settle = (value: SyncService | null) => { for (const resolve of waiters.current.splice(0)) resolve(value) }

  const start = useCallback((): Promise<SyncService | null> => {
    if (!platform.syncShell || !vaultKey) return Promise.resolve(null)
    if (current.current) return Promise.resolve(current.current)
    setWantedFor(vaultKey)
    return new Promise((resolve) => { waiters.current.push(resolve) })
  }, [platform, vaultKey])

  // Este aparelho já tem par: abre logo (servidor, farol, rodadas). Sem par, nada escuta a rede até a pessoa pedir.
  useEffect(() => {
    if (!platform.syncShell || !vaultKey) return
    let cancelled = false
    shell()
      .then((syncShell) => syncShell.loadState("device", "aparelhos"))
      .then((text) => { if (!cancelled && parseDevices(text).size) setWantedFor(vaultKey) })
      .catch((reason: unknown) => { if (!cancelled) setError(reasonText(reason)) })
    return () => { cancelled = true }
  }, [platform, vaultKey, shell])

  useEffect(() => {
    if (!wanted) return
    let cancelled = false
    let opened: SyncService | null = null
    chain.current = chain.current.then(async () => {
      if (cancelled) return
      try {
        const [syncShell, version] = await Promise.all([shell(), platform.appVersion?.().catch(() => "") ?? Promise.resolve("")])
        const options = prefsRef.current
        const busy = (path: string) => { const world = heldRef.current; return world !== null && path.startsWith(world.folder) }
        const service = await SyncService.open(syncShell, { app: version || "navegador", includeWorlds: options.includeWorlds, auto: options.auto, vpn: options.vpn, busy })
        if (cancelled) { await service.close(); return }
        opened = service
        current.current = service
        setService(service)
        setError(null)
        settle(service)
      } catch (reason) {
        if (!cancelled) { setError(reasonText(reason)); settle(null) }
      }
    })
    return () => {
      cancelled = true
      current.current = null
      setService(null)
      setStatus(null)
      chain.current = chain.current.then(() => opened?.close())
    }
  }, [wanted, platform, shell])

  useEffect(() => {
    if (!service) return
    let timer: number | undefined
    const update = () => {
      const next = service.status()
      // Mesmo estado (um aviso que não mudou nada na tela): as telas não redesenham (D3).
      setStatus((previous) => (previous && JSON.stringify(previous) === JSON.stringify(next) ? previous : next))
      // “Fora da rede” depende do tempo: relê só quando algum par ou aparelho vai mudar sozinho.
      window.clearTimeout(timer)
      const wait = service.statusChangesIn()
      timer = wait === null ? undefined : window.setTimeout(update, wait + 100)
    }
    const stop = service.subscribe(update)
    update()
    return () => { stop(); window.clearTimeout(timer) }
  }, [service])

  // O cofre mudou (gravação do app ou de fora): a próxima varredura olha só esses caminhos (1.11, D2) e os pares ficam
  // sabendo. Sem a lista de caminhos (telas de teste), cada mudança do índice vale como “mudou qualquer coisa”.
  const onChanged = vault.onChanged
  useEffect(() => {
    if (!service || !onChanged) return
    return onChanged((paths) => service.vaultChanged(paths ?? undefined))
  }, [service, onChanged])
  useEffect(() => { if (!onChanged) service?.vaultChanged() }, [service, onChanged, vault.version])

  // Android: ao voltar para o app, a lista inteira (o que mudou com o app em segundo plano, por outro app de arquivos).
  useEffect(() => {
    if (!service || platform.kind !== "capacitor") return
    const visible = () => { if (document.visibilityState === "visible") service.vaultChanged() }
    document.addEventListener("visibilitychange", visible)
    return () => document.removeEventListener("visibilitychange", visible)
  }, [service, platform])

  const setPref = useCallback(<K extends keyof SyncPrefs>(key: K, value: SyncPrefs[K]) => {
    setPrefs((previous) => {
      const next = { ...previous, [key]: value }
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)) } catch { /* armazenamento cheio ou bloqueado: vale só nesta sessão */ }
      return next
    })
    current.current?.setOptions({ [key]: value })
  }, [])

  const pairLink = useCallback(async (link: string) => {
    const parsed = parsePairingLink(link, { vpn: prefsRef.current.vpn })
    if (!parsed) throw new Error("Este link de pareamento não vale: está incompleto ou aponta para fora da rede local.")
    const opened = await start()
    if (!opened) throw new Error("A sincronização não está disponível neste aparelho.")
    navigate("/config/sincronizacao")
    for (const address of parsed.addresses) {
      await opened.pair({ device: parsed.device, address, token: parsed.token, name: parsed.name })
      if (opened.status().pairing?.stage !== "failed") return
    }
  }, [start])

  useEffect(() => {
    const listener = (event: Event) => {
      const link = (event as CustomEvent<string>).detail
      if (typeof link === "string") pairLink(link).catch((reason: unknown) => toast.error(reason))
    }
    window.addEventListener(SYNC_LINK_EVENT, listener)
    return () => window.removeEventListener(SYNC_LINK_EVENT, listener)
  }, [pairLink, toast])

  const openWorld = open ? held : null
  // A mesa fechou: o VTT gravou nos arquivos dela sem passar pelo cofre, então a pasta dela entra na próxima varredura.
  const lastWorld = useRef<string | null>(null)
  useEffect(() => {
    const folder = openWorld?.folder ?? null
    if (lastWorld.current && lastWorld.current !== folder) service?.vaultChanged([lastWorld.current])
    lastWorld.current = folder
  }, [openWorld, service])
  const value = useMemo<SyncState>(() => ({ supported, service, status, prefs, setPref, error, start, pairLink, openWorld }), [supported, service, status, prefs, setPref, error, start, pairLink, openWorld])
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
}

const OUTSIDE: SyncState = {
  supported: false,
  service: null,
  status: null,
  prefs: DEFAULT_PREFS,
  setPref: () => undefined,
  error: null,
  start: () => Promise.resolve(null),
  pairLink: () => Promise.reject(new Error("A sincronização não está disponível aqui.")),
  openWorld: null,
}

/** Fora do provedor (telas isoladas nos testes, janela de nota extra), a sincronização simplesmente não existe. */
export function useSync(): SyncState {
  return useContext(SyncContext) ?? OUTSIDE
}
