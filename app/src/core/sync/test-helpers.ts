import type { SyncStore, SyncVault } from "./engine"
import { MemorySyncVault, sha256Hex } from "./memory"
import { engineVault } from "./service"
import type { DeviceId } from "./types"

export { MemorySyncVault, sha256Hex }

/** Cofre em memória dos testes do motor: baixa direto do cofre do outro aparelho (`network`), sem protocolo. */
export function memoryVault(device: DeviceId, network: Map<DeviceId, MemorySyncVault>, clock: () => number): MemorySyncVault {
  const vault = new MemorySyncVault(device, clock, async file => {
    const found = network.get(file.device)?.files.get(file.path)
    if (!found) throw new Error(`${file.path} não está mais no outro aparelho.`)
    return found.bytes.slice()
  })
  network.set(device, vault)
  return vault
}

/** O cofre em memória visto pelo motor, sem rede: o “endereço” é só o id do par. */
export function directVault(vault: MemorySyncVault): SyncVault {
  return engineVault(vault, (peer, source) => ({ device: peer, address: "direto", request: { method: "GET", path: "" }, path: source.path, hash: source.hash!, size: source.size }))
}

export class MemorySyncStore implements SyncStore {
  text: string | null = null
  async load() { return this.text }
  async save(text: string) { this.text = text }
}
