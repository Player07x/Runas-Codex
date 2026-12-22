import { contextBridge, ipcRenderer } from "electron"
import { IPC, type RunasCodexBridge, type VaultChange } from "../shared/ipc"
import { IPC as VTT, type DocumentChange, type PlayerState } from "../../../app/src/vtt/shared/ipc"
import { HOST_RELAY } from "../../../app/src/vtt/shared/host-services"
import type { AudioState } from "../../../app/src/vtt/shared/audio"
import { MASTER_IPC, type MasterState } from "../../../app/src/vtt/shared/master"

/** O Electron embrulha erros como "Error invoking remote method 'canal': Error: motivo"; a interface recebe só o motivo. */
function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke(channel, ...args).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(message.replace(/^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/, ""))
  })
}

const bridge: RunasCodexBridge = {
  platform: "electron",
  vault: {
    current: () => invoke(IPC.vaultCurrent),
    choose: () => invoke(IPC.vaultChoose),
    create: () => invoke(IPC.vaultCreate),
    setWritable: (writable) => invoke(IPC.vaultSetWritable, writable),
    list: (prefix) => invoke(IPC.vaultList, prefix),
    read: (paths) => invoke(IPC.vaultRead, paths),
    write: (path, content, expected) => invoke(IPC.vaultWrite, path, content, expected === undefined ? undefined : expected && { mtime: expected.mtime, size: expected.size }),
    createFolder: (path) => invoke(IPC.vaultCreateFolder, path),
    rename: (from, to) => invoke(IPC.vaultRename, from, to),
    trash: (path) => invoke(IPC.vaultTrash, path),
    onChange: (listener) => {
      const handler = (_event: unknown, changes: VaultChange[]) => listener(changes)
      ipcRenderer.on(IPC.vaultChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC.vaultChanged, handler)
      }
    },
    backup: () => invoke(IPC.vaultBackup),
    listBackups: () => invoke(IPC.vaultListBackups),
    backupSchedule: () => invoke(IPC.vaultBackupSchedule),
    setBackupSchedule: (schedule) => invoke(IPC.vaultSetBackupSchedule, schedule),
    listSyncConflicts: () => invoke(IPC.vaultListSyncConflicts),
    archiveSyncConflict: (path) => invoke(IPC.vaultArchiveSyncConflict, path),
    revealBackups: () => invoke(IPC.vaultRevealBackups),
    openFile: (path) => invoke(IPC.vaultOpenFile, path),
    installSnippet: (css) => invoke(IPC.vaultInstallSnippet, css),
    readBinary: (path) => invoke(IPC.vaultReadBinary, path),
    writeBinary: (path, bytes, expected) => invoke(IPC.vaultWriteBinary, path, bytes, expected === undefined ? undefined : expected && { mtime: expected.mtime, size: expected.size }),
    listTrash: () => invoke(IPC.vaultListTrash),
    restoreTrash: (path, target) => invoke(IPC.vaultRestoreTrash, path, target),
    listTransferFiles: includeWorlds => invoke(IPC.vaultTransferList, includeWorlds),
    writeManagedTransfer: (path, bytes, expected) => invoke(IPC.vaultTransferWrite, path, bytes, expected && { mtime: expected.mtime, size: expected.size }),
    readTomeAux: (path) => invoke(IPC.vaultTomeRead, path),
    writeTomeAux: (path, content, expected) => invoke(IPC.vaultTomeWrite, path, content, expected && { mtime: expected.mtime, size: expected.size }),
  },
  agenda: {
    schedule: (reminders) => invoke(IPC.agendaSchedule, reminders),
    onOpen: (listener) => {
      const handler = (_event: unknown, path: string) => listener(path)
      ipcRenderer.on(IPC.agendaOpen, handler)
      return () => {
        ipcRenderer.removeListener(IPC.agendaOpen, handler)
      }
    },
  },
  saveFile: (name, content) => invoke(IPC.saveFile, name, content),
  exportPdf: (name) => invoke(IPC.booksPdf, name),
  vtt: {
    listWorlds: () => invoke(VTT.listWorlds),
    createWorld: (input) => invoke(VTT.createWorld, input),
    openWorld: (id) => invoke(VTT.openWorld, id),
    closeWorld: () => invoke(VTT.closeWorld),
    documents: {
      list: (type, parentId) => invoke(VTT.documentsList, type, parentId),
      put: (input) => invoke(VTT.documentsPut, input),
      remove: (id) => invoke(VTT.documentsDelete, id),
      clearLog: () => invoke(VTT.documentsClearLog),
      onChange: (listener) => {
        const handler = (_event: unknown, change: DocumentChange) => listener(change)
        ipcRenderer.on(VTT.documentsChanged, handler)
        return () => {
          ipcRenderer.removeListener(VTT.documentsChanged, handler)
        }
      },
    },
    table: {
      report: (state) => invoke(VTT.tableReport, state),
    },
    player: {
      state: () => invoke(VTT.playerState),
      onState: (listener) => {
        const handler = (_event: unknown, state: PlayerState) => listener(state)
        ipcRenderer.on(VTT.playerStateChanged, handler)
        return () => {
          ipcRenderer.removeListener(VTT.playerStateChanged, handler)
        }
      },
      displays: () => invoke(VTT.playerDisplays),
      start: (port, seatCount) => invoke(VTT.playerStart, port, seatCount),
      stop: () => invoke(VTT.playerStop),
      rotateSeatCode: (slotId) => invoke(VTT.playerRotateSeatCode, slotId),
      clearSeat: (slotId) => invoke(VTT.playerClearSeat, slotId),
      addSeat: () => invoke(VTT.playerAddSeat),
      removeSeat: () => invoke(VTT.playerRemoveSeat),
      reconnect: () => invoke(VTT.playerReconnect),
      openWindow: () => invoke(VTT.playerOpenWindow),
      join: (url) => invoke(VTT.playerJoin, url),
      setScene: (sceneId) => invoke(VTT.playerSetScene, sceneId),
      ruler: (ruler) => invoke(VTT.playerRuler, ruler),
      pullCamera: () => invoke(VTT.playerPullCamera),
      setBars: (bars) => invoke(VTT.playerSetBars, bars),
      setAudio: (enabled) => invoke(VTT.playerSetAudio, enabled),
      setMoves: (enabled) => invoke(VTT.playerSetMoves, enabled),
      publicLink: (exit) => invoke(VTT.playerPublicLink, exit),
      publicExits: () => invoke(VTT.playerPublicExits),
      testPublicLink: () => invoke(VTT.playerTestPublicLink),
      downloadCloudflared: () => invoke(VTT.playerDownloadCloudflared),
      setCamera: (rules) => invoke(VTT.playerSetCamera, rules),
      setShareRuler: (enabled) => invoke(VTT.playerSetShareRuler, enabled),
    },
    audio: {
      state: () => invoke(VTT.audioState),
      onState: (listener) => {
        const handler = (_event: unknown, state: AudioState) => listener(state)
        ipcRenderer.on(VTT.audioStateChanged, handler)
        return () => {
          ipcRenderer.removeListener(VTT.audioStateChanged, handler)
        }
      },
      playPlaylist: (id) => invoke(VTT.audioPlayPlaylist, id),
      stopPlaylist: (id) => invoke(VTT.audioStopPlaylist, id),
      playTrack: (id) => invoke(VTT.audioPlayTrack, id),
      stopTrack: (id) => invoke(VTT.audioStopTrack, id),
      stopAll: () => invoke(VTT.audioStopAll),
      ended: (key) => invoke(VTT.audioEnded, key),
    },
    vision: {
      resetExploration: (sceneId) => invoke(VTT.visionResetExploration, sceneId),
    },
    assets: {
      import: (kind, fileName, bytes) => invoke(VTT.assetsImport, kind, fileName, bytes),
    },
    master: {
      state: () => invoke(MASTER_IPC.state),
      onState: (listener) => {
        const handler = (_event: unknown, state: MasterState) => listener(state)
        ipcRenderer.on(MASTER_IPC.stateChanged, handler)
        return () => {
          ipcRenderer.removeListener(MASTER_IPC.stateChanged, handler)
        }
      },
      rotate: () => invoke(MASTER_IPC.rotate),
      disconnect: () => invoke(MASTER_IPC.disconnect),
    },
    // U47: o processo principal repassa os pedidos do cofre do mestre remoto; a interface responde.
    serveHost: (handler) => {
      const listener = (_event: unknown, request: { id: number; channel: string; args: unknown[] }) => {
        void handler(request.channel, request.args).then(
          (result) => ipcRenderer.invoke(HOST_RELAY.reply, { id: request.id, result }),
          (error: unknown) => ipcRenderer.invoke(HOST_RELAY.reply, { id: request.id, error: error instanceof Error ? error.message : String(error) }),
        )
      }
      ipcRenderer.on(HOST_RELAY.request, listener)
      void ipcRenderer.invoke(HOST_RELAY.ready, true)
      return () => {
        ipcRenderer.removeListener(HOST_RELAY.request, listener)
        void ipcRenderer.invoke(HOST_RELAY.ready, false)
      }
    },
    renameWorld: (id, title) => invoke(VTT.renameWorld, id, title),
    deleteWorld: (id) => invoke(VTT.deleteWorld, id),
    setWorldCover: (id, cover) => invoke(VTT.worldsCover, id, cover),
  },
  saveBytes: (name, bytes) => invoke(IPC.saveBytes, name, bytes),
  updates: {
    version: () => invoke(IPC.appVersion),
    check: () => invoke(IPC.updatesCheck),
    install: () => invoke(IPC.updatesInstall),
    onProgress: (listener) => {
      const handler = (_event: unknown, progress: { received: number; total: number }) => listener(progress)
      ipcRenderer.on(IPC.updatesProgress, handler)
      return () => {
        ipcRenderer.removeListener(IPC.updatesProgress, handler)
      }
    },
  },
  onQuickCapture: (listener) => {
    const handler = () => listener()
    ipcRenderer.on(IPC.quickCapture, handler)
    return () => {
      ipcRenderer.removeListener(IPC.quickCapture, handler)
    }
  },
  openWindow: (route) => invoke(IPC.openWindow, route),
  setTrayEnabled: enabled=>invoke(IPC.trayEnabled,enabled),
  systemShortcut: {
    status: () => invoke(IPC.systemShortcutStatus),
    create: () => invoke(IPC.systemShortcutCreate),
    remove: () => invoke(IPC.systemShortcutRemove),
  },
  checkWrite: () => invoke(IPC.vaultCheckWrite),
  openSecuritySettings: () => invoke(IPC.openSecuritySettings),
}

bridge.saveStream = {
  start: name => invoke(IPC.saveStreamStart, name),
  write: (id, bytes) => invoke(IPC.saveStreamWrite, id, bytes),
  finish: id => invoke(IPC.saveStreamFinish, id),
  abort: id => invoke(IPC.saveStreamAbort, id),
}

bridge.vtt.collaboration = {state:()=>invoke(VTT.collaborationState),command:command=>invoke(VTT.collaborationCommand,command)}

bridge.notify = (title, body) => invoke(IPC.appNotify, title, body)

// 1.10 (U126, ADR 0040): a sincronização com os aparelhos pareados. A rede e o disco ficam no processo principal.
bridge.sync = {
  identity: () => invoke(IPC.syncIdentity),
  forVault: () => invoke(IPC.syncForVault),
  loadState: (session, scope, name) => invoke(IPC.syncLoadState, session, scope, name),
  saveState: (session, scope, name, text) => invoke(IPC.syncSaveState, session, scope, name, text),
  list: (session) => invoke(IPC.syncList, session),
  hash: (session, paths) => invoke(IPC.syncHash, session, paths),
  download: (session, file, target, expected) => invoke(IPC.syncDownload, session, file, target, expected),
  copy: (session, from, to, hash, expectedFrom, expected) => invoke(IPC.syncCopy, session, from, to, hash, expectedFrom, expected),
  trash: (session, path, expected) => invoke(IPC.syncTrash, session, path, expected),
  keep: (session, file) => invoke(IPC.syncKeep, session, file),
  listen: (session) => invoke(IPC.syncListen, session),
  close: (session) => invoke(IPC.syncClose, session),
  announce: (message) => invoke(IPC.syncAnnounce, message),
  onBeacon: (listener) => {
    const handler = (_event: unknown, message: string, host: string) => listener(message, host)
    ipcRenderer.on(IPC.syncBeacon, handler)
    void invoke(IPC.syncHear, true)
    return () => {
      ipcRenderer.removeListener(IPC.syncBeacon, handler)
      void invoke(IPC.syncHear, false)
    }
  },
  serve: (handler) => {
    const listener = (_event: unknown, incoming: { id: number; session: number; request: Parameters<typeof handler>[1] }) => {
      void handler(incoming.session, incoming.request).then(
        (reply) => (reply === undefined ? undefined : invoke(IPC.syncReply, incoming.id, reply)),
        () => invoke(IPC.syncReply, incoming.id, null),
      ).catch(() => undefined)
    }
    ipcRenderer.on(IPC.syncIncoming, listener)
    return () => {
      ipcRenderer.removeListener(IPC.syncIncoming, listener)
    }
  },
  request: (target, request) => invoke(IPC.syncRequest, target, request),
  addresses: () => invoke(IPC.syncAddresses),
  setTimer: (id, ms) => invoke(IPC.syncTimerSet, id, ms),
  clearTimer: (id) => invoke(IPC.syncTimerClear, id),
  onTimer: (listener) => {
    const handler = (_event: unknown, id: number) => listener(id)
    ipcRenderer.on(IPC.syncTimer, handler)
    return () => {
      ipcRenderer.removeListener(IPC.syncTimer, handler)
    }
  },
}

// 1.10 (U130): “Testar conexão” e parear digitando o endereço do outro aparelho.
bridge.sync.probe = (address) => invoke(IPC.syncProbe, address)
bridge.sync.resolve = (name) => invoke(IPC.syncResolve, name)
// 1.11 (D2): a varredura só dos caminhos que o app gravou.
bridge.sync.listPaths = (session, paths) => invoke(IPC.syncListPaths, session, paths)
// 1.11 (C4): o texto das notas, para juntar conflitos com a base.
bridge.sync.readTexts = (session, paths) => invoke(IPC.syncReadTexts, session, paths)
bridge.sync.writeText = (session, path, text, expected) => invoke(IPC.syncWriteText, session, path, text, expected)

// Sincronização em segundo plano no PC: o estado na bandeja, o “Sincronizar agora” dela e abrir com o sistema.
bridge.background = {
  setTrayStatus: (status) => invoke(IPC.trayStatus, status),
  onTraySyncNow: (listener) => {
    const handler = () => listener()
    ipcRenderer.on(IPC.traySyncNow, handler)
    return () => {
      ipcRenderer.removeListener(IPC.traySyncNow, handler)
    }
  },
  autostart: () => invoke(IPC.autostartStatus),
  setAutostart: (enabled) => invoke(IPC.autostartSet, enabled),
}

contextBridge.exposeInMainWorld("runasCodex", bridge)
