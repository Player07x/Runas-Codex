/**
 * As últimas varreduras da sincronização nesta sessão (1.11, D1): quanto tempo cada uma levou, quantos arquivos viu e
 * se o índice foi gravado. Vai no “Relatório de problema” (Configurações › Privacidade), para a pessoa mandar os números
 * do aparelho dela. Fica só na memória; nomes de arquivo não entram.
 */

export interface SyncScanEntry {
  /** Quando terminou (ms). */
  at: number
  ms: number
  /** `full`: a lista inteira do cofre; `paths`: só os caminhos que o app gravou (D2). */
  kind: "full" | "paths"
  /** Arquivos vistos na varredura. */
  files: number
  /** Arquivos que ganharam versão nova. */
  changed: number
}

export interface SyncScanTotals { full: number; paths: number; saves: number }

const MAX_SCANS = 10
const scans: SyncScanEntry[] = []
const totals: SyncScanTotals = { full: 0, paths: 0, saves: 0 }

export function recordSyncScan(entry: SyncScanEntry): void {
  scans.push(entry)
  if (scans.length > MAX_SCANS) scans.splice(0, scans.length - MAX_SCANS)
  totals[entry.kind]++
}

export function recordSyncIndexSave(): void {
  totals.saves++
}

export function recentSyncScans(): readonly SyncScanEntry[] {
  return scans
}

export function syncScanTotals(): SyncScanTotals {
  return { ...totals }
}

/** Esquece tudo (testes). */
export function resetSyncScanLog(): void {
  scans.length = 0
  totals.full = totals.paths = totals.saves = 0
}

const clock = (at: number) => new Date(at).toLocaleTimeString("pt-BR", { hour12: false })
const count = (n: number) => n.toLocaleString("pt-BR")

/** Linhas do relatório; vazio quando a sincronização não varreu nada nesta sessão. */
export function syncScanReport(entries: readonly SyncScanEntry[] = scans, sum: SyncScanTotals = totals): string[] {
  if (!entries.length) return []
  return [
    `Desde que o app abriu: ${count(sum.full)} varredura(s) do cofre inteiro, ${count(sum.paths)} só dos arquivos gravados, índice gravado ${count(sum.saves)} vez(es).`,
    "",
    ...entries.map(scan => `- ${clock(scan.at)} — ${scan.kind === "full" ? "cofre inteiro" : "arquivos gravados"}: ${count(scan.files)} arquivo(s) em ${count(Math.round(scan.ms))} ms, ${count(scan.changed)} mudaram`),
  ]
}
