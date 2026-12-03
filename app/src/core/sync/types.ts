/**
 * Sincronização entre aparelhos (ADR 0040). Tipos do núcleo: o que cada aparelho sabe de cada arquivo e o que viaja
 * entre eles. Nada aqui toca disco ou rede; a casca de cada sistema implementa `SyncVault` e `SyncPeer` (engine.ts).
 */

/** Id de um aparelho: o SHA-256 do certificado dele, em 64 caracteres hexadecimais minúsculos. */
export type DeviceId = string

/** Quantas vezes cada aparelho mudou o arquivo (vetor de versões, como no Syncthing). Ausente = 0. */
export type VersionVector = Readonly<Record<DeviceId, number>>

/** Tamanho e data de um arquivo neste disco, como a casca devolve ao listar e ao gravar. */
export interface FileStat { size: number; mtime: number }
export interface SyncFile extends FileStat { path: string }

/** O que um aparelho sabe de um caminho. É o que viaja entre os aparelhos. */
export interface WireRecord {
  path: string
  /** SHA-256 do conteúdo, em hexadecimal; `null` quando o arquivo foi apagado (lápide). */
  hash: string | null
  size: number
  /** Data do arquivo no aparelho que fez a mudança; só desempata conflitos (o relógio não decide versões). */
  mtime: number
  version: VersionVector
  /** Aparelho que fez a última mudança (dá o nome da cópia de conflito). */
  origin: DeviceId
  /** Quando virou lápide (ms). As lápides vencem depois de `TOMBSTONE_TTL`. */
  deletedAt?: number
  /** Número de sequência no índice de quem enviou: o par pede “o que mudou desde o número X”. */
  seq: number
}

/** No índice local, o registro guarda também como o arquivo estava no disco quando o hash foi calculado. */
export interface SyncRecord extends WireRecord {
  /** `null` quando o arquivo não existe neste disco (lápide). */
  stat: FileStat | null
}

/** Índice de sincronização de um aparelho para um cofre. Fica fora do cofre (não viaja, não aparece no Obsidian). */
export interface SyncIndex {
  /** Muda quando o índice é recriado; o par que guardava outro id volta a pedir tudo. */
  id: string
  device: DeviceId
  seq: number
  records: Map<string, SyncRecord>
  /** Até onde já se puxou de cada par: o id do índice dele e o número de sequência. */
  peers: Map<DeviceId, { index: string; seq: number }>
}

/** Um arquivo que não viaja, com o motivo, para a tela mostrar. */
export interface SyncProblem { path: string; reason: string }

/** Lápides ficam 180 dias; depois disso o arquivo pode voltar de um aparelho sumido, mas nunca some. */
export const TOMBSTONE_TTL = 180 * 24 * 60 * 60 * 1000
/** O mesmo teto por arquivo das transferências (ADR 0037, U80). */
export const SYNC_MAX_FILE = 512 * 1024 * 1024
