import type { VttApi } from "../vtt/shared/ipc"
import type { Reminder } from "../core/agenda"
import type { UpdateInfo, UpdateInstallResult } from "../core/updates"
import type { BackupSchedule } from "../core/backup-schedule"
import type { SyncConflict } from "../core/sync-conflicts"
import type { SyncShell } from "../core/sync/shell"

/**
 * Fronteira entre o app (igual nas três plataformas) e a casca nativa.
 * Electron (Windows/Linux) implementa esta interface em `electron-platform.ts`; o Capacitor (Android) vem num
 * próximo bloco da etapa 2. No navegador, o app usa a versão em memória de `memory-platform.ts`.
 *
 * Regra do projeto: toda lógica fica em TypeScript; a casca só faz E/S de arquivos em lote,
 * sockets e integração com o sistema.
 */
export interface VaultEntry {
  /** Caminho relativo à pasta do cofre, sempre com `/`, como o Obsidian vê. */
  path: string
  size: number
  mtime: number
}

export interface VaultInfo {
  name: string
  /** Pasta no disco (ou um rótulo, na plataforma em memória). */
  path: string
  /**
   * Um cofre que já existia abre em somente leitura até o usuário liberar a gravação (docs/02, seção 5).
   * Um cofre criado pelo app já nasce gravável.
   */
  readOnly: boolean
}

/** Mudança feita fora do app (Obsidian, sincronização) ou pelo próprio app em outra janela. */
export type VaultChange = { type: "changed"; entry: VaultEntry } | { type: "deleted"; path: string } | { type: "conflict"; conflict: SyncConflict }
  /** 1.11 (D2): o observador perdeu eventos (fila cheia no sistema, erro); não se sabe o que mudou. */
  | { type: "rescan" }

export interface BackupInfo {
  id: string
  createdAt: number
  /** Arquivos no backup (0 quando a contagem não está à mão). */
  files: number
  size: number
}

export interface RoomHostInfo {
  lanUrl: string
  internetUrl?: string
  code: string
}

export interface SystemShortcutStatus { supported: boolean; registered: boolean; desktop: "gnome" | "kde" | null }

export interface Platform {
  /** Autoridade nativa da sala no Android (X7). */
  vtt?: VttApi

  readonly kind: "electron" | "capacitor" | "memory"
  /** Cofre aberto agora, ou `null` se nenhum foi escolhido. */
  vault(): Promise<VaultInfo | null>
  /** Pede ao usuário uma pasta de cofre; devolve o cofre aberto depois da escolha (o anterior, se cancelar). */
  chooseVault(): Promise<VaultInfo | null>
  /** Cria um cofre novo (pastas dos espaços + `.obsidian`) numa pasta escolhida pelo usuário. */
  createVault(): Promise<VaultInfo | null>
  /** Libera (ou volta a bloquear) a gravação no cofre aberto. */
  setWritable(writable: boolean): Promise<VaultInfo | null>
  /** Lista arquivos do cofre de uma vez (o SAF do Android é lento arquivo a arquivo). */
  listVault(prefix?: string): Promise<VaultEntry[]>
  readTexts(paths: string[]): Promise<Record<string, string>>
  /**
   * Grava um texto. `expected` é a versão que o app leu: se o arquivo mudou desde então, recusa. `null` cria e recusa
   * se já existir. Conteúdo igual ao do disco não é regravado.
   */
  writeText(path: string, content: string, expected?: VaultEntry | null): Promise<VaultEntry>
  createFolder(path: string): Promise<void>
  /** Renomeia ou move arquivo ou pasta (os links são atualizados antes, pelo app). */
  rename(from: string, to: string): Promise<void>
  /** Manda para a lixeira do cofre (`.trash`). */
  trash(path: string): Promise<void>
  /** Avisa de mudanças feitas fora do app. Devolve a função que para de observar. */
  watch(listener: (changes: VaultChange[]) => void): () => void
  backup(): Promise<BackupInfo>
  listBackups(): Promise<BackupInfo[]>
  /** Agenda persistida no processo principal; a tela de Configurações será entregue no rework. */
  backupSchedule?(): Promise<BackupSchedule>
  setBackupSchedule?(schedule: Partial<BackupSchedule>): Promise<BackupSchedule>
  /** 1.11.1, sem agenda (celular): o backup leva também imagens e outros anexos. No desktop vale `BackupSchedule.attachments`. */
  backupAttachments?(): Promise<boolean>
  setBackupAttachments?(on: boolean): Promise<boolean>
  listSyncConflicts?(): Promise<SyncConflict[]>
  archiveSyncConflict?(path: string): Promise<string>
  /** Abre a pasta dos backups no gerenciador de arquivos. */
  revealBackups(): Promise<void>
  /** Endereço que a interface carrega para um anexo do cofre (imagem, áudio, vídeo); `null` se não dá para mostrar. */
  fileUrl(path: string): string | null
  /** Abre um anexo (PDF, mídia) no programa padrão do sistema. */
  openFile(path: string): Promise<void>
  /** Instala o snippet `runas-codex.css` no `.obsidian/snippets` do cofre; devolve o caminho gravado. */
  installSnippet(css: string): Promise<string>
  notify(title: string, body: string, at?: Date): Promise<void>
  /** Agenda os lembretes da Agenda (substitui os anteriores). */
  scheduleReminders(reminders: Reminder[]): Promise<void>
  /** Chama `listener` com o caminho da nota quando tocam num lembrete. */
  onReminderOpen(listener: (path: string) => void): () => void
  /** Salva um arquivo onde o usuário escolher (exportar `.ics`); devolve o nome, ou `null` se cancelou. */
  saveFile(name: string, content: string, mime: string): Promise<string | null>
  hostRoom(mesaId: string): Promise<RoomHostInfo>
  stopRoom(): Promise<void>
  /** Abre o diálogo de impressão do documento atual. */
  printDocument?(name?: string): void | Promise<void>
  /** Lê um arquivo do cofre como bytes (imagem, PDF…). */
  readBinary(path: string): Promise<Uint8Array>
  /** Grava bytes no cofre com as mesmas regras do `writeText` (versão esperada, `null` só cria, nada oculto). */
  writeBinary(path: string, bytes: Uint8Array, expected?: VaultEntry | null): Promise<VaultEntry>
  /** Salva bytes onde o usuário escolher (exportações); devolve o nome, ou `null` se cancelou. */
  saveBytes(name: string, bytes: Uint8Array, mime: string): Promise<string | null>
  /** PDF das páginas prontas da prévia (desktop). */
  exportPdf?(name: string): Promise<string | null>
  /** Versão instalada do app (desktop). */
  appVersion?(): Promise<string>
  /** "Verificar atualizações" (ADR 0017): consulta as releases do GitHub, só quando o usuário clica. */
  checkUpdate?(): Promise<UpdateInfo>
  /** Baixa, confere pelo SHA-256 e instala a versão encontrada na última consulta. */
  installUpdate?(onProgress: (received: number, total: number) => void): Promise<UpdateInstallResult>
  /** Atalho global de captura rápida (desktop): pede uma nota nova, mesmo com o app em segundo plano. */
  onQuickCapture?(listener: () => void): () => void
  /** Abre uma rota de nota (`/notas/<caminho>`) numa janela extra (desktop: segundo monitor). */
  openWindow?(route: string): Promise<void>
  listTrash?(): Promise<VaultEntry[]>
  restoreTrash?(path: string, target: string): Promise<VaultEntry>
  setTrayEnabled?(enabled:boolean):Promise<boolean>
  systemShortcut?: {
    status(): Promise<SystemShortcutStatus>
    create(): Promise<SystemShortcutStatus>
    remove(): Promise<SystemShortcutStatus>
  }
  /** Arquivos transportáveis: notas/anexos e, opcionalmente, dados internos das mesas. Não inclui preferências. */
  listTransferFiles?(includeWorlds?: boolean): Promise<VaultEntry[]>
  /** Importa somente a área interna autorizada das mesas, com versão obrigatória; usada pelo VaultProvider. */
  writeManagedTransfer?(path: string, bytes: Uint8Array, expected: VaultEntry | null): Promise<VaultEntry>
  /** U50 (ADR 0037): salva em pedaços onde o usuário escolher; `null` se cancelou. Sem isso, use `saveBytes`. */
  openSave?(name: string, mime: string): Promise<SaveTarget | null>
  /** U91: grava, troca e apaga um arquivo de teste no cofre e diz o que falhou (ausente: o sistema não oferece). */
  checkWrite?(): Promise<WriteCheck>
  /** U91: abre a Proteção contra ransomware do Windows (endereço local do sistema, sem rede). */
  openSecuritySettings?(): Promise<void>
  /** Android (U91): o sistema tirou a permissão da pasta; o seletor abre já na pasta do cofre para devolvê-la. */
  regrantVault?(): Promise<VaultInfo | null>
  /** Android (U91), opção avançada: abrir a pasta com “acesso a todos os arquivos” (mais rápido em cofres grandes). */
  chooseVaultAllFiles?(): Promise<VaultInfo | null>
  /**
   * U109 (Android): grava um binário de `size` bytes que chega em pedaços (`produce` chama `write` para cada um), sem
   * juntá-lo inteiro na memória da tela. `managed` grava nos dados internos das mesas, como `writeManagedTransfer`.
   */
  writeBinaryStream?(path: string, size: number, expected: VaultEntry | null | undefined, produce: (write: (bytes: Uint8Array) => Promise<void>) => Promise<void>, managed?: boolean): Promise<VaultEntry>
  /** U86: endereço da miniatura de uma imagem do cofre (`width` é uma das larguras de `core/thumbnails`). */
  thumbnailUrl?(path: string, width: number): string | null
  /** Lê um binário do cofre em pedaços, aguardando o consumo de cada um. */
  readBinaryStream?(path: string, write: (chunk: Uint8Array) => Promise<void>): Promise<void>
  /**
   * 1.10 (U125, ADR 0040): a casca da sincronização com os aparelhos pareados, para o cofre aberto (conexão TLS, farol
   * na rede local, disco). Ausente onde ainda não existe (desktop no PR C, Android no PR D).
   */
  syncShell?(): Promise<SyncShell>
  /**
   * Runas-Tome (ADR 0041): lê o auxiliar de um capítulo (`.runas/tome/<id>.json`, sem as cópias de conflito) pela área
   * confinada, como a das mesas; `null` se ele não existe. O `.md` do capítulo continua no `readTexts`.
   */
  readTomeAux?(path: string): Promise<{ text: string; entry: VaultEntry } | null>
  /** Grava o auxiliar com a versão lida (`null` só cria; se mudou desde a leitura, recusa), como o `writeText`. */
  writeTomeAux?(path: string, content: string, expected: VaultEntry | null): Promise<VaultEntry>
  /** Sincronização em segundo plano no PC (bandeja e abrir com o sistema); ausente fora do desktop. */
  desktopBackground?: DesktopBackground
}

/** O estado da sincronização no ícone da bandeja: o da linha de estado, e se o “Sincronizar agora” vale. */
export interface TrayStatus { title: string; detail: string; syncNow: boolean }

/** “Abrir com o sistema”: `reason` diz por que não dá (app em desenvolvimento, arquivo de outra pessoa na pasta). */
export interface AutostartStatus { supported: boolean; enabled: boolean; reason?: string }

export interface DesktopBackground {
  /** `null`: a bandeja deixa de mostrar a sincronização (sem par, sem cofre). */
  setTrayStatus(status: TrayStatus | null): Promise<void>
  /** “Sincronizar agora” no menu da bandeja. */
  onTraySyncNow(listener: () => void): () => void
  autostart(): Promise<AutostartStatus>
  setAutostart(enabled: boolean): Promise<AutostartStatus>
}

/** Destino de uma exportação em pedaços. `abort` apaga o que já foi escrito. */
export interface SaveTarget {
  write(bytes: Uint8Array): Promise<void>
  /** Fecha e devolve o nome ou caminho salvo. */
  close(): Promise<string>
  abort(): Promise<void>
}

/** Resultado do “Testar gravação” (U91): em que passo a pasta recusou e a mensagem do sistema. */
export type WriteCheck = { ok: true } | { ok: false; step: "criar" | "trocar" | "apagar"; message: string }
