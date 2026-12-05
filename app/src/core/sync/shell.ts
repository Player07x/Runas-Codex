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

/**
 * Por que a conexão com um endereço não abriu (U130), como a casca vê: `address` = fora das faixas aceitas; `refused` =
 * nada escuta na porta; `timeout` = ninguém respondeu (firewall, aparelho desligado); `unreachable` = a rede não chega
 * lá; `closed` = o outro lado fechou antes do certificado; `tls` = responde, mas não com TLS 1.3 (outro programa);
 * `network` = outra falha (`detail` diz o código).
 */
export type ConnectFailure = "address" | "refused" | "timeout" | "unreachable" | "closed" | "tls" | "network"
export const CONNECT_FAILURES: readonly ConnectFailure[] = ["address", "refused", "timeout", "unreachable", "closed", "tls", "network"]

/** O que a sonda achou: a impressão digital do certificado de quem está no endereço, ou por que não conectou. */
export type ProbeResult = { ok: true; device: DeviceId } | { ok: false; failure: ConnectFailure; detail?: string }

/** O cofre aberto, visto pela sincronização. Mesmas regras de `SyncVault` (engine.ts), com o download pela rede. */
export interface ShellVault {
  /** Todos os arquivos do cofre, inclusive os ocultos (o núcleo escolhe o que viaja). */
  list(): Promise<SyncFile[]>
  /** Opcional (1.11, D2): só os arquivos em cada caminho ou dentro dele (`SyncVault.listPaths`). */
  listPaths?(paths: string[]): Promise<SyncFile[]>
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
  /** Opcional (1.11, C4): o texto (UTF-8) de notas; o que não deu para ler fica de fora. */
  readTexts?(paths: string[]): Promise<Record<string, string>>
  /** Opcional (1.11, C4): grava o texto de uma nota juntada, se ela ainda está como `expected`. Avisa a interface. */
  writeText?(path: string, text: string, expected: FileStat): Promise<FileStat>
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
  /**
   * Opcional (U130): abre a conexão TLS 1.3 com `address` só para ler a impressão digital do certificado do outro lado e
   * fecha, sem mandar nenhum pedido. Não fixa nada: serve ao “Testar conexão” (o núcleo compara com o par) e a parear
   * digitando o endereço, quando ainda não se sabe o id (o código de 6 dígitos autentica depois). Nunca lança.
   */
  probe?(address: string): Promise<ProbeResult>
  /** Opcional (U130): os IPs de um nome (`notebook.local`, o nome na VPN), pelo resolvedor do sistema; `[]` se não achou. */
  resolve?(name: string): Promise<string[]>
}
