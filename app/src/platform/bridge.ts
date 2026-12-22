import type { UpdateInfo, UpdateInstallResult } from "../core/updates"
import type { VttApi } from "../vtt/shared/ipc"
import type { BackupInfo, SystemShortcutStatus, VaultChange, VaultEntry, VaultInfo, WriteCheck } from "./platform"
import type { DesktopBackground } from "./platform"
import type { BackupSchedule } from "../core/backup-schedule"
import type { SyncConflict } from "../core/sync-conflicts"
import type { IncomingRequest, SyncIdentity, SyncReply, SyncRequest, SyncResponse } from "../core/sync/protocol"
import type { RemoteFile, StateScope, SyncTarget } from "../core/sync/shell"
import type { FileStat, SyncFile } from "../core/sync/types"
import type { ProbeResult } from "../core/sync/shell"

/** Esquema dos anexos do cofre na interface do desktop: `vault-file://cofre/<caminho>`. */
export const VAULT_FILE_SCHEME = "vault-file"

/**
 * O que o preload do desktop expõe em `window.runasCodex` (desktop/src/preload/index.ts).
 * Só tipos: o desktop importa este arquivo para os dois lados concordarem.
 */
export interface RunasCodexBridge {
  readonly platform: "electron"
  readonly vault: {
    current(): Promise<VaultInfo | null>
    choose(): Promise<VaultInfo | null>
    create(): Promise<VaultInfo | null>
    setWritable(writable: boolean): Promise<VaultInfo | null>
    list(prefix?: string): Promise<VaultEntry[]>
    read(paths: string[]): Promise<Record<string, string>>
    write(path: string, content: string, expected?: { mtime: number; size: number } | null): Promise<VaultEntry>
    createFolder(path: string): Promise<void>
    rename(from: string, to: string): Promise<void>
    trash(path: string): Promise<void>
    /** Liga a observação de mudanças externas; devolve a função que desliga. */
    onChange(listener: (changes: VaultChange[]) => void): () => void
    backup(): Promise<BackupInfo>
    listBackups(): Promise<BackupInfo[]>
    backupSchedule(): Promise<BackupSchedule>
    setBackupSchedule(schedule: Partial<BackupSchedule>): Promise<BackupSchedule>
    listSyncConflicts(): Promise<SyncConflict[]>
    archiveSyncConflict(path: string): Promise<string>
    revealBackups(): Promise<void>
    /** Abre um anexo (PDF, imagem, áudio, vídeo) no programa padrão do sistema. */
    openFile(path: string): Promise<void>
    /** Grava `.obsidian/snippets/runas-codex.css` (o snippet que faz o Obsidian mostrar o dialeto como o app). */
    installSnippet(css: string): Promise<string>
    readBinary(path: string): Promise<Uint8Array>
    writeBinary(path: string, bytes: Uint8Array, expected?: { mtime: number; size: number } | null): Promise<VaultEntry>
    listTrash(): Promise<VaultEntry[]>
    restoreTrash(path: string, target: string): Promise<VaultEntry>
    listTransferFiles?(includeWorlds?: boolean): Promise<VaultEntry[]>
    writeManagedTransfer?(path: string, bytes: Uint8Array, expected: { size: number; mtime: number } | null): Promise<VaultEntry>
    /** Runas-Tome (ADR 0041): o auxiliar de um capítulo, na área confinada `.runas/tome`. */
    readTomeAux?(path: string): Promise<{ text: string; entry: VaultEntry } | null>
    writeTomeAux?(path: string, content: string, expected: { size: number; mtime: number } | null): Promise<VaultEntry>
  }
  /** Lembretes da Agenda (notificações do sistema, agendadas no processo principal). */
  readonly agenda: {
    schedule(reminders: { id: string; at: number; title: string; body: string; path: string }[]): Promise<number>
    /** Clique numa notificação de lembrete: o caminho da nota do evento. */
    onOpen(listener: (path: string) => void): () => void
  }
  /** Salva um arquivo onde o usuário escolher (exportações). Devolve o caminho, ou `null` se cancelou. */
  saveFile(name: string, content: string): Promise<string | null>
  /** A mesa (VTT): mesas do cofre, documentos, sala dos jogadores e áudio. */
  readonly vtt: VttApi
  /** Salva bytes onde o usuário escolher (exportações). Devolve o caminho, ou `null` se cancelou. */
  saveBytes(name: string, bytes: Uint8Array): Promise<string | null>
  /** PDF das páginas prontas da prévia do livro (`printToPDF`); devolve o caminho, ou `null` se cancelou. */
  exportPdf(name: string): Promise<string | null>
  /** Versão instalada e "Verificar atualizações" (ADR 0017). */
  readonly updates: {
    version(): Promise<string>
    check(): Promise<UpdateInfo>
    install(): Promise<UpdateInstallResult>
    onProgress(listener: (progress: { received: number; total: number }) => void): () => void
  }
  /** Atalho global de captura rápida (Ctrl+Alt+N), mesmo com o app em segundo plano. */
  onQuickCapture(listener: () => void): () => void
  /** Abre uma nota (`/notas/<caminho>`) numa janela extra. */
  openWindow(route: string): Promise<void>
  setTrayEnabled?(enabled:boolean):Promise<boolean>
  readonly systemShortcut: {
    status(): Promise<SystemShortcutStatus>
    create(): Promise<SystemShortcutStatus>
    remove(): Promise<SystemShortcutStatus>
  }
  /** U50 (ADR 0037): exportação em pedaços. `start` abre o diálogo; o arquivo só ganha o nome final no `finish`. */
  saveStream?: {
    start(name: string): Promise<{ id: number; path: string } | null>
    write(id: number, bytes: Uint8Array): Promise<void>
    finish(id: number): Promise<string>
    abort(id: number): Promise<void>
  }
  /** Notificação nativa; páginas não recebem permissão de notificações do Chromium. */
  notify?(title: string, body: string): Promise<void>
  /** U91: “Testar gravação” no cofre aberto e a proteção contra ransomware do Windows. */
  checkWrite?(): Promise<WriteCheck>
  openSecuritySettings?(): Promise<void>
  /** 1.10 (U126, ADR 0040): a sincronização com os aparelhos pareados, feita no processo principal. */
  sync?: SyncBridge
  /** Sincronização em segundo plano no PC: estado e menu da bandeja, abrir com o sistema. */
  background?: DesktopBackground
}

/**
 * A casca da sincronização no processo principal (rede, farol, disco, estado fora do cofre). `session` vem de
 * `forVault` e prende os pedidos ao cofre aberto naquela hora; `0` = o cofre aberto agora.
 */
export interface SyncBridge {
  identity(): Promise<SyncIdentity>
  forVault(): Promise<number>
  loadState(session: number, scope: StateScope, name: string): Promise<string | null>
  saveState(session: number, scope: StateScope, name: string, text: string): Promise<void>
  list(session: number): Promise<SyncFile[]>
  hash(session: number, paths: string[]): Promise<Record<string, string>>
  download(session: number, file: RemoteFile, target: string, expected: FileStat | null): Promise<FileStat>
  copy(session: number, from: string, to: string, hash: string, expectedFrom: FileStat, expected: FileStat | null): Promise<FileStat>
  trash(session: number, path: string, expected: FileStat): Promise<void>
  keep(session: number, file: RemoteFile): Promise<void>
  listen(session: number): Promise<{ port: number }>
  close(session: number): Promise<void>
  announce(message: string | null): Promise<void>
  /** Liga o ouvido do farol; devolve a função que desliga. */
  onBeacon(listener: (message: string, host: string) => void): () => void
  /** Atende os pedidos que chegam dos pares (o processo principal espera a resposta). */
  /**
   * Mais de um ouvinte pode estar ligado (a casca da tela, o `--smoke`): cada um responde só pelas sessões que são
   * dele e devolve `undefined` para as outras. Se ninguém responder, o processo principal fecha o pedido com 503.
   */
  serve(handler: (session: number, request: IncomingRequest) => Promise<SyncReply | undefined>): () => void
  request(target: SyncTarget, request: SyncRequest): Promise<SyncResponse>
  addresses(): Promise<string[]>
  /** Relógio do processo principal: não desacelera com a janela escondida. */
  setTimer(id: number, ms: number): Promise<void>
  clearTimer(id: number): Promise<void>
  onTimer(listener: (id: number) => void): () => void
  /** U130: a impressão digital de quem está no endereço, sem mandar pedido (“Testar conexão”, parear pelo endereço). */
  probe?(address: string): Promise<ProbeResult>
  /** U130: os IPs de um nome digitado, pelo resolvedor do sistema. */
  resolve?(name: string): Promise<string[]>
  /** 1.11 (D2): só os arquivos em cada caminho ou dentro dele. */
  listPaths?(session: number, paths: string[]): Promise<SyncFile[]>
  /** 1.11 (C4): o texto de notas, para juntar conflitos e guardar a base. */
  readTexts?(session: number, paths: string[]): Promise<Record<string, string>>
  writeText?(session: number, path: string, text: string, expected: FileStat): Promise<FileStat>
}
