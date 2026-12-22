/** Canais entre o preload e o processo principal. */
export const IPC = {
  vaultCurrent: "vault:current",
  vaultChoose: "vault:choose",
  vaultCreate: "vault:create",
  vaultSetWritable: "vault:set-writable",
  vaultList: "vault:list",
  vaultRead: "vault:read",
  vaultWrite: "vault:write",
  vaultCreateFolder: "vault:create-folder",
  vaultRename: "vault:rename",
  vaultTrash: "vault:trash",
  vaultBackup: "vault:backup",
  vaultListBackups: "vault:list-backups",
  vaultBackupSchedule: "vault:backup-schedule",
  vaultSetBackupSchedule: "vault:set-backup-schedule",
  vaultListSyncConflicts: "vault:list-sync-conflicts",
  vaultArchiveSyncConflict: "vault:archive-sync-conflict",
  vaultRevealBackups: "vault:reveal-backups",
  vaultOpenFile: "vault:open-file",
  vaultInstallSnippet: "vault:install-snippet",
  /** Do processo principal para a janela: mudanças feitas fora do app. */
  vaultChanged: "vault:changed",
  agendaSchedule: "agenda:schedule",
  /** Do processo principal para a janela: clicaram num lembrete. */
  agendaOpen: "agenda:open",
  saveFile: "files:save",
  vaultReadBinary: "vault:read-binary",
  vaultWriteBinary: "vault:write-binary",
  saveBytes: "files:save-bytes",
  booksPdf: "books:pdf",
  appVersion: "app:version",
  updatesCheck: "updates:check",
  updatesInstall: "updates:install",
  /** Do processo principal para a janela: andamento do download da atualização. */
  updatesProgress: "updates:progress",
  /** Do processo principal para a janela: o atalho global de captura rápida. */
  quickCapture: "app:quick-capture",
  /** Abre uma nota numa janela extra (segundo monitor). */
  openWindow: "app:open-window",
  vaultListTrash: "vault:list-trash",
  vaultRestoreTrash: "vault:restore-trash",
  trayEnabled: "desktop:tray-enabled",
  systemShortcutStatus: "desktop:system-shortcut-status",
  systemShortcutCreate: "desktop:system-shortcut-create",
  systemShortcutRemove: "desktop:system-shortcut-remove",
  vaultTransferList: "vault:transfer-list",
  vaultTransferWrite: "vault:transfer-write",
  saveStreamStart: "files:save-stream-start",
  saveStreamWrite: "files:save-stream-write",
  saveStreamFinish: "files:save-stream-finish",
  saveStreamAbort: "files:save-stream-abort",
  appNotify: "app:notify",
  /** U91: “Testar gravação” e a página de proteção contra ransomware do Windows. */
  vaultCheckWrite: "vault:check-write",
  openSecuritySettings: "desktop:open-security-settings",
  /** 1.10 (U126, ADR 0040): a casca da sincronização com os aparelhos pareados (só a janela principal). */
  syncIdentity: "sync:identity",
  syncForVault: "sync:for-vault",
  syncLoadState: "sync:load-state",
  syncSaveState: "sync:save-state",
  syncList: "sync:list",
  syncHash: "sync:hash",
  syncDownload: "sync:download",
  syncCopy: "sync:copy",
  syncTrash: "sync:trash",
  syncKeep: "sync:keep",
  syncListen: "sync:listen",
  syncClose: "sync:close",
  syncAnnounce: "sync:announce",
  syncHear: "sync:hear",
  /** Do processo principal para a janela: um farol ouvido na rede local. */
  syncBeacon: "sync:beacon",
  /** Do processo principal para a janela: pedido de um par; a janela responde por `syncReply`. */
  syncIncoming: "sync:incoming",
  syncReply: "sync:reply",
  syncRequest: "sync:request",
  syncAddresses: "sync:addresses",
  syncTimerSet: "sync:timer-set",
  syncTimerClear: "sync:timer-clear",
  /** Do processo principal para a janela: um relógio da sincronização venceu (não desacelera na bandeja). */
  syncTimer: "sync:timer",
  /** U130: lê o certificado de quem está num endereço (“Testar conexão”, parear pelo endereço) e procura um nome. */
  syncProbe: "sync:probe",
  syncResolve: "sync:resolve",
  /** 1.11 (D2): só os arquivos dos caminhos que o app gravou, sem listar o cofre inteiro. */
  syncListPaths: "sync:list-paths",
  /** 1.11 (C4): ler e gravar o texto de notas, para juntar conflitos com a base. */
  syncReadTexts: "sync:read-texts",
  syncWriteText: "sync:write-text",
  /** Runas-Tome (ADR 0041): ler e gravar o auxiliar de um capítulo (`.runas/tome/<id>.json`). */
  vaultTomeRead: "vault:tome-read",
  vaultTomeWrite: "vault:tome-write",
  /** Sincronização em segundo plano no PC: o estado que a bandeja mostra (vem da janela) e o “Sincronizar agora” dela. */
  trayStatus: "desktop:tray-status",
  /** Do processo principal para a janela: clicaram em “Sincronizar agora” no menu da bandeja. */
  traySyncNow: "desktop:tray-sync-now",
  /** “Abrir com o sistema, já na bandeja” (`.desktop` em ~/.config/autostart no Linux; login do Windows). */
  autostartStatus: "desktop:autostart-status",
  autostartSet: "desktop:autostart-set",
} as const

export type { RunasCodexBridge } from "../../../app/src/platform/bridge"
export type { BackupInfo, VaultChange, VaultEntry, VaultInfo } from "../../../app/src/platform/platform"
