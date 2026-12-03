import type { IncomingRequest, SyncIdentity, SyncReply, SyncRequest, SyncResponse } from "./protocol"
import type { Timers } from "./service"
import type { DeviceId, FileStat, SyncFile } from "./types"

/**
 * O que a casca de cada sistema oferece à sincronização (U125; Electron no PR C, Android no PR D, memória para o
 * navegador e os testes). Só transporte e disco: quem decide o que pedir, o que responder e o que gravar é o núcleo.
 */

/** Um aparelho num endereço. A conexão só fecha se o certificado do outro lado tiver a impressão digital `device`. */
export interface SyncTarget { device: DeviceId; address: string }

/** Um arquivo para baixar de um par: a requisição já montada (`syncRequests.file`) e o que conferir depois. */
export interface RemoteFile extends SyncTarget { request: SyncRequest; path: string; hash: string; size: number }

/** O cofre aberto, visto pela sincronização. Mesmas regras de `SyncVault` (engine.ts), com o download pela rede. */
export interface ShellVault {
  /** Todos os arquivos do cofre, inclusive os ocultos (o núcleo escolhe o que viaja). */
  list(): Promise<SyncFile[]>
  hash(paths: string[]): Promise<Record<string, string>>
  /**
   * Baixa para um `.parcial` fora do cofre (retomando com `Range` se cair), confere tamanho e SHA-256 e publica em
   * `target` com a versão esperada; `null` = só cria. Avisa a interface como uma mudança de fora.
   */
  download(file: RemoteFile, target: string, expected: FileStat | null): Promise<FileStat>
  copy(from: string, to: string, hash: string, expectedFrom: FileStat, expected: FileStat | null): Promise<FileStat>
  /** Para a `.trash` do cofre, se o arquivo ainda está como o plano viu. Aceita os dados das mesas. */
  trash(path: string, expected: FileStat): Promise<void>
  /** Baixa direto para a `.trash` do cofre (versão que perdeu um conflito nos dados das mesas). */
  keep(file: RemoteFile): Promise<void>
}

/** Quem guarda: `vault` é do cofre aberto neste aparelho (índice, pasta); `device`, do aparelho (pares). */
export type StateScope = "vault" | "device"

export interface SyncShell {
  /** Este aparelho. Na primeira vez, cria a chave e o certificado (fora do cofre). */
  identity(): Promise<SyncIdentity>
  loadState(scope: StateScope, name: string): Promise<string | null>
  saveState(scope: StateScope, name: string, text: string): Promise<void>
  readonly vault: ShellVault
  /**
   * Liga o servidor HTTPS (TLS 1.3 mútuo). Aceita qualquer certificado e diz ao núcleo qual chegou: o núcleo recusa
   * quem não está pareado. Devolve a porta (tenta `SYNC_PORT` e as seguintes).
   */
  listen(handler: (request: IncomingRequest) => Promise<SyncReply>): Promise<{ port: number }>
  /** Para o servidor e o farol. */
  close(): Promise<void>
  /** Mensagem do farol (`beaconMessage`), repetida pela casca a cada 30 s; `null` para de anunciar. */
  announce(message: string | null): Promise<void>
  /** Faróis ouvidos na rede local: o texto como chegou e o IP de quem mandou. */
  onBeacon(listener: (message: string, host: string) => void): () => void
  /** Requisição a outro aparelho. Falha de rede ou certificado que não confere viram erro. */
  request(target: SyncTarget, request: SyncRequest): Promise<SyncResponse>
  /** IPs deste aparelho na rede local e na VPN, para o QR. */
  addresses(): Promise<string[]>
  /**
   * Opcional (desktop, PR C): uma casca presa ao cofre aberto agora. O serviço de cada cofre usa a sua; depois de trocar
   * de cofre, o que o serviço do cofre anterior ainda pedir é recusado, para nada dele cair no cofre novo.
   */
  forVault?(): Promise<SyncShell>
  /**
   * Opcional (desktop, PR C): o relógio das esperas e da rodada periódica. No desktop é o do processo principal, que não
   * desacelera com a janela escondida na bandeja.
   */
  readonly timers?: Timers
}
