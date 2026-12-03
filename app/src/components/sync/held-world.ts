import { useEffect, useRef, useState } from "react"
import { WORLDS_PREFIX, worldFolder } from "../../core/sync/paths"
import type { SyncStatus } from "../../core/sync/service"
import { worldWaiting, type OpenWorld } from "../../core/sync/summary"
import { useRoute } from "../../lib/router"
import { vtt } from "../../vtt/api"

/** A mesa que a tela do VTT abriu por último nesta janela (o selo “Sala aberta” usa a mesma chave). */
const OPEN_KEY = "runas-codex:mesa-aberta"

function lastOpened(): string | null {
  try { return sessionStorage.getItem(OPEN_KEY) } catch { return null }
}

export interface HeldWorld extends OpenWorld { id: string }

/** Enquanto o nome e a pasta não chegam, todas as mesas ficam seguras. */
const pending = (id: string): HeldWorld => ({ id, title: "a mesa aberta", folder: WORLDS_PREFIX })

/**
 * U129: a mesa do VTT cujos arquivos a sincronização deixa para depois. É a aberta na tela (`/vtt/mesa/<id>`) ou a da
 * sala ligada, mesmo com a pessoa em outro espaço. Ao sair dela, o VTT ainda a guarda na memória (reabrir é
 * instantâneo) e, ao gravar, escreveria por cima do que chegou; por isso ela continua segura até chegar algo para ela.
 * Aí, com a pessoa fora da mesa e a sala desligada, a mesa é fechada no VTT e só então os arquivos dela são gravados:
 * reabrir lê do disco o que chegou.
 *
 * `open`: a mesa está aberta agora (na tela ou com a sala), para a linha de estado dizer “recebe ao fechar”.
 */
export function useHeldWorld(enabled: boolean, status: SyncStatus | null, onReleased: () => void): { held: HeldWorld | null; open: boolean } {
  const route = useRoute()
  const [room, setRoom] = useState(false)
  const [held, setHeld] = useState<HeldWorld | null>(() => {
    const id = enabled ? lastOpened() : null
    return id ? pending(id) : null
  })
  const released = useRef(onReleased)
  released.current = onReleased

  useEffect(() => {
    if (!enabled) return
    let active = true
    void vtt.player.state().then((state) => { if (active) setRoom(state.enabled) }, () => undefined)
    const stop = vtt.player.onState((state) => setRoom(state.enabled))
    return () => { active = false; stop() }
  }, [enabled])

  const inTable = route[0] === "vtt" && route[1] === "mesa" && route[2] ? route[2] : null
  const shown = enabled ? inTable ?? (room ? lastOpened() : null) : null
  const heldId = held?.id ?? null

  // Abriu uma mesa (o VTT fecha a anterior sozinho): ela passa a ser a guardada.
  useEffect(() => {
    if (!enabled) setHeld(null)
    else if (shown && shown !== heldId) setHeld(pending(shown))
  }, [enabled, shown, heldId])

  // O nome (para a tela) e a pasta (para segurar só os arquivos dela).
  useEffect(() => {
    if (!heldId) return
    let active = true
    vtt.listWorlds().then((list) => {
      if (!active) return
      const world = list.find((item) => item.id === heldId), folder = world && worldFolder(world.path)
      // Mesa que não existe mais (excluída): o VTT já a fechou, não há o que segurar.
      setHeld((current) => (current?.id !== heldId ? current : world && folder ? { id: heldId, title: world.title, folder } : null))
    }, () => undefined)
    return () => { active = false }
  }, [heldId])

  // Fechada, e algo chegou para ela: sai da memória do VTT antes de a sincronização gravar nos arquivos dela.
  const release = !shown && held !== null && worldWaiting(status, held)
  const [freed, setFreed] = useState(0)
  useEffect(() => {
    if (!release || !heldId) return
    let active = true
    vtt.closeWorld().catch(() => undefined).then(() => {
      if (!active) return
      setHeld((current) => (current?.id === heldId ? null : current))
      setFreed((count) => count + 1)
    })
    return () => { active = false }
  }, [release, heldId])
  // A rodada de novo só depois de a tela já não segurar a mesa: chamada junto do `setHeld`, ela ainda a veria segura.
  useEffect(() => { if (freed) released.current() }, [freed])

  return { held, open: shown !== null && heldId === shown }
}
