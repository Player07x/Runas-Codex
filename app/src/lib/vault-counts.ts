import { useEffect, useMemo, useState } from "react"
import { leftVtt, vaultCounts } from "../core/vault-counts"
import { useVault } from "../platform/VaultProvider"
import { vtt } from "../vtt/api"

/**
 * Mesas são manifestos, não notas: a mesma fonte usada por Criar Sala. A lista é lida ao abrir o cofre e ao sair do VTT
 * (onde as mesas mudam), não a cada troca de rota nem a cada gravação de nota (1.11, D3).
 */
export function useVaultCounts() {
  const vault = useVault(), [worlds, setWorlds] = useState(0)
  const ready = Boolean(vault.info && vault.index)
  useEffect(() => {
    let disposed = false
    setWorlds(0)
    if (!ready) return
    const refresh = () => { void vtt.listWorlds().then(list => { if (!disposed) setWorlds(list.length) }, () => { if (!disposed) setWorlds(0) }) }
    let last = location.hash
    const routed = () => {
      const now = location.hash
      if (leftVtt(last, now)) refresh()
      last = now
    }
    refresh(); window.addEventListener("hashchange", routed)
    return () => { disposed = true; window.removeEventListener("hashchange", routed) }
  }, [vault.info?.path, vault.index, ready])
  return useMemo(() => vaultCounts(vault.index, worlds), [vault.index, vault.version, worlds])
}
