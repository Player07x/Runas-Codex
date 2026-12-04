import { createSocket, type Socket } from "node:dgram"
import { networkInterfaces } from "node:os"
import { addressKind } from "../../../../app/src/core/sync/addresses"
import { SYNC_BEACON_PORT } from "../../../../app/src/core/sync/protocol"

/**
 * O farol da sincronização (U126, ADR 0040): um datagrama UDP em broadcast na rede local, a cada 30 s, para os
 * aparelhos pareados se acharem sem configurar nada. A mensagem vem pronta do núcleo (`beaconMessage`), que só põe o
 * nome do aparelho enquanto “Adicionar aparelho” está aberto. Aqui só se manda, se ouve e se descarta o que não presta.
 */

const MAX_MESSAGE = 1024
/** Mais do que isto por segundo é barulho (ou ataque): o resto se descarta. */
const MAX_PER_SECOND = 50

/** Para onde mandar: o broadcast geral e o dirigido de cada interface IPv4 da rede local ou da VPN. */
export function broadcastTargets(interfaces = networkInterfaces()): string[] {
  const targets = new Set(["255.255.255.255"])
  for (const list of Object.values(interfaces)) {
    for (const item of list ?? []) {
      if (item.family !== "IPv4" || item.internal || !item.netmask) continue
      const kind = addressKind(item.address)
      if (kind !== "lan" && kind !== "vpn") continue
      const address = item.address.split(".").map(Number), mask = item.netmask.split(".").map(Number)
      if (address.length !== 4 || mask.length !== 4) continue
      targets.add(address.map((part, i) => (part | (~mask[i]! & 255)) & 255).join("."))
    }
  }
  return [...targets]
}

export interface BeaconOptions {
  /** Onde ouvir (e de onde mandar): `SYNC_BEACON_PORT`. */
  port?: number
  /** Para que porta mandar (a mesma, fora dos testes). */
  targetPort?: number
  targets?: () => string[]
  interval?: number
  onMessage(text: string, host: string): void
  /** O farol não conseguiu ouvir (porta ocupada por outro programa): só manda. */
  onDeaf?(error: Error): void
}

export class SyncBeacon {
  private socket: Promise<Socket> | null = null
  private hearing = false
  private message: string | null = null
  private timer: NodeJS.Timeout | null = null
  private window = { start: 0, count: 0 }

  constructor(private readonly options: BeaconOptions) {}

  private get port(): number { return this.options.port ?? SYNC_BEACON_PORT }

  private open(): Promise<Socket> {
    this.socket ??= new Promise<Socket>((resolve, reject) => {
      const bound = (socket: Socket, failed: (error: Error) => void) => () => {
        socket.removeListener("error", failed)
        // Depois de ligado, erro de envio (interface que caiu) não derruba o farol.
        socket.on("error", () => undefined)
        socket.setBroadcast(true)
        resolve(socket)
      }
      const socket = createSocket({ type: "udp4", reuseAddr: true })
      socket.on("message", (message, info) => this.received(message, info.address))
      const deaf = (error: Error) => {
        // Porta ocupada por um programa sem `SO_REUSEADDR`: manda de uma porta qualquer e avisa que não ouve.
        try { socket.close() } catch { /* não chegou a abrir */ }
        this.options.onDeaf?.(error)
        const fallback = createSocket({ type: "udp4" })
        fallback.once("error", reject)
        fallback.bind(0, bound(fallback, reject))
      }
      socket.once("error", deaf)
      socket.bind(this.port, bound(socket, deaf))
    })
    this.socket.catch(() => { this.socket = null })
    return this.socket
  }

  private received(message: Buffer, host: string): void {
    if (!this.hearing || message.length > MAX_MESSAGE) return
    const now = Date.now()
    if (now - this.window.start >= 1000) this.window = { start: now, count: 0 }
    if (++this.window.count > MAX_PER_SECOND) return
    this.options.onMessage(message.toString("utf8"), host)
  }

  /** Liga ou desliga o ouvido. */
  async hear(on: boolean): Promise<void> {
    this.hearing = on
    if (on) await this.open()
    else await this.closeIfIdle()
  }

  /** Mensagem a repetir a cada 30 s (manda já); `null` para de anunciar. */
  async announce(message: string | null): Promise<void> {
    if (message !== null && Buffer.byteLength(message) > MAX_MESSAGE) throw new Error("Mensagem do farol grande demais.")
    this.message = message
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    if (message === null) return this.closeIfIdle()
    await this.send()
    this.timer = setInterval(() => void this.send(), this.options.interval ?? 30_000)
    this.timer.unref()
  }

  private async send(): Promise<void> {
    const message = this.message
    if (message === null) return
    const socket = await this.open()
    const bytes = Buffer.from(message, "utf8")
    for (const target of (this.options.targets ?? broadcastTargets)()) {
      // Interface que caiu ou rede sem broadcast: tenta de novo na próxima vez.
      socket.send(bytes, this.options.targetPort ?? this.port, target, () => undefined)
    }
  }

  private async closeIfIdle(): Promise<void> {
    if (this.hearing || this.message !== null || !this.socket) return
    const socket = this.socket
    this.socket = null
    try { (await socket).close() } catch { /* não chegou a abrir */ }
  }

  async close(): Promise<void> {
    this.hearing = false
    await this.announce(null)
  }
}
