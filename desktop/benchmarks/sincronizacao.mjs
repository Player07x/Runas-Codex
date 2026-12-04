// Orçamento da sincronização com um cofre de 10 mil notas (1.10, U131, ADR 0040), no estilo do run.mjs: dois apps de
// verdade na mesma máquina (o harness de desktop/tests/sync-e2e), pareados pelas telas, e o tempo de cada etapa medido
// na janela, pelo mesmo `SyncService` que a tela usa. O “completo” tem as 10 mil notas; o “parcial”, 8 mil delas (o
// cofre copiado antes, o caso comum), e recebe as outras 2 mil:
// - varredura: a prévia no completo, a primeira de todas: ele calcula o SHA-256 das 10 mil e, para responder com os
//   registros, o parcial calcula o das suas 8 mil;
// - prévia: o parcial pede os 10 mil registros do completo e monta o plano, sem gravar nada;
// - transferência: a primeira rodada do parcial (2 mil arquivos baixados, conferidos e publicados; 8 mil adotados);
// - confirmação: a primeira rodada do completo (tudo igual);
// - sem mudanças: “Sincronizar agora” sem nada novo, com a varredura das 10 mil (só tamanho e data; nada a calcular);
// - digitação (1.11, D1): ~30 s digitando numa nota do completo, em rajadas com pausas (o salvamento automático grava
//   em cada pausa), com “Sincronizar sozinho” ligado nos dois: tarefas longas da janela, o atraso de cada tecla e
//   quantas varreduras e gravações do índice a sincronização fez nos dois apps até o outro receber o texto.
// Por que não as 10 mil pela rede: o ritmo das gravações em lote (U91, write-pace.ts) segura cada arquivo uns 40 ms, e
// a transferência das 10 mil levou 470 s numa medição local, mais do que cabe no `--hold` do smoke (600 s) com folga.
// O teto de cada número é base × fator + folga (sincronizacao-orcamento.json), como no orçamento de desempenho.
//
// Uso: npm run desktop:build; node desktop/benchmarks/sincronizacao.mjs <saída> [--record] [--ci-no-sandbox]
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { cpus, tmpdir, totalmem } from "node:os"
import { dirname, join, resolve } from "node:path"
import { generateLargeVault } from "../../app/src/core/large-vault.ts"
import { deliverToWindow, desktopDir, difference, launchDesktop, pairByLink, previewTiles, sleep, waitFor } from "../tests/sync-e2e/harness.mjs"

const output = resolve(process.argv[2] ?? "sincronizacao-desempenho")
const record = process.argv.includes("--record"), budgetFile = join(desktopDir, "benchmarks/sincronizacao-orcamento.json")
const NOTES = 10_000, SHARED = 8_000, MISSING = NOTES - SHARED
// Tetos da digitação: os tempos como os outros; as contagens (varreduras, listas, gravações) com folga de poucas rodadas.
const TYPING_FACTORS = { digitacaoTarefasLongasMs: 3, digitacaoMaiorTarefaMs: 3, digitacaoAtrasoTeclaMs: 3, digitacaoVarreduras: 1.5, digitacaoListasCompletas: 1.5, digitacaoGravacoesIndice: 1.5 }
const TYPING_ALLOWANCES = { digitacaoTarefasLongasMs: 1000, digitacaoMaiorTarefaMs: 300, digitacaoAtrasoTeclaMs: 200, digitacaoVarreduras: 3, digitacaoListasCompletas: 3, digitacaoGravacoesIndice: 3 }

/**
 * Digita ~30 s numa nota em modo Editar, como uma pessoa: rajadas de 8 teclas e pausas de 2,2 s (o salvamento
 * automático grava 0,8 s depois da última tecla). Mede na janela as tarefas longas e o atraso de cada tecla (a volta do
 * `Input.insertText` só chega depois de a janela tratar a tecla), e conta as varreduras e gravações do índice nos dois
 * apps até o texto chegar ao disco do outro.
 */
async function typeInNote(app, peer, path, peerRoot) {
  await app.js(`location.hash = "#/notas/" + encodeURIComponent(${JSON.stringify(path)}), true`)
  await app.until("nota aberta", `document.querySelector(".editor-status") && document.querySelector(".editor-status").getAttribute("title") === ${JSON.stringify(path)}`)
  await app.js(`(() => { const tab = [...document.querySelectorAll(".editor-bar [role=tab]")].find(item => item.textContent.includes("Editar")); if (tab) tab.click(); return true })()`)
  await app.until("editor aberto", `Boolean(document.querySelector(".cm-content") && document.querySelector(".cm-content").cmTile && document.querySelector(".cm-content").cmTile.view)`)
  await app.js(`(() => { const view = document.querySelector(".cm-content").cmTile.view; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length } }); return true })()`)
  // Espera assentar o que abrir a nota disparou, para contar só a digitação.
  await sleep(4000)
  const metrics = target => target.js("e2e.service().metrics()")
  const [appBefore, peerBefore] = await Promise.all([metrics(app), metrics(peer)])
  await app.js(`(window.__longas = [], new PerformanceObserver(list => window.__longas.push(...list.getEntries().map(entry => entry.duration))).observe({ type: "longtask" }), true)`)
  const delays = [], started = Date.now()
  for (let burst = 0; burst < 10; burst++) {
    for (const letter of `runas ${burst} `) {
      const sent = performance.now()
      await app.page.send("Input.insertText", { text: letter })
      delays.push(performance.now() - sent)
      await sleep(70)
    }
    await sleep(2200)
  }
  const typingMs = Date.now() - started
  const arrived = Date.now()
  await waitFor("o outro aparelho recebeu o texto digitado", async () => (await readFile(join(peerRoot, path), "utf8").catch(() => "")).includes("runas 9"), 60_000)
  const arrivalMs = Date.now() - arrived
  // O que a chegada ainda dispara (aviso de volta, varredura do outro) entra na conta.
  await sleep(4000)
  const [appAfter, peerAfter] = await Promise.all([metrics(app), metrics(peer)])
  const longs = await app.js("window.__longas")
  const delta = (after, before) => Object.fromEntries(Object.keys(after).map(key => [key, Math.round(after[key] - before[key])]))
  const mine = delta(appAfter, appBefore), theirs = delta(peerAfter, peerBefore)
  const sorted = delays.toSorted((a, b) => a - b)
  return {
    numbers: {
      digitacaoTarefasLongasMs: Math.round(longs.reduce((sum, value) => sum + value, 0)),
      digitacaoMaiorTarefaMs: Math.round(Math.max(0, ...longs)),
      digitacaoAtrasoTeclaMs: Math.round(sorted.at(-1) ?? 0),
      digitacaoVarreduras: mine.fullScans + mine.pathScans,
      digitacaoListasCompletas: mine.fullScans,
      digitacaoGravacoesIndice: mine.saves,
    },
    detail: { keys: delays.length, typingMs, arrivalAfterTypingMs: arrivalMs, longTasks: longs.length, keyP95Ms: Math.round(sorted[Math.floor(sorted.length * 0.95)] ?? 0), typist: mine, peer: theirs },
  }
}
await mkdir(output, { recursive: true })
const work = await mkdtemp(join(tmpdir(), "runas-sync-10000-"))
const apps = []
let failure = null, report = null
try {
  // Os dois têm o cofre de exemplo; o completo, as 10 mil notas; o parcial, as 8 mil primeiras, iguais byte a byte.
  const roots = { completo: join(work, "completo", "cofre"), parcial: join(work, "parcial", "cofre") }
  for (const root of Object.values(roots)) await cp(join(desktopDir, "tests/cofre-exemplo"), root, { recursive: true })
  const notes = Object.entries(generateLargeVault(NOTES).texts).sort(([a], [b]) => a.localeCompare(b))
  let bytes = 0
  for (const [n, [path, text]] of notes.entries()) {
    for (const name of n < SHARED ? ["completo", "parcial"] : ["completo"]) {
      await mkdir(join(roots[name], dirname(path)), { recursive: true })
      await writeFile(join(roots[name], path), text)
    }
    bytes += Buffer.byteLength(text)
  }

  const [big, empty] = await Promise.all(["completo", "parcial"].map(name => launchDesktop({ name, vault: roots[name], profile: join(work, name, "perfil"), log: join(output, `${name}.log`) })))
  apps.push(big, empty)
  if (big.smoke.sync?.ok !== true || empty.smoke.sync?.ok !== true) throw Error("O smoke da casca da sincronização falhou: " + JSON.stringify({ completo: big.smoke.sync, parcial: empty.smoke.sync }))
  await Promise.all([big.prepare(), empty.prepare()])
  await pairByLink(big, empty, deliverToWindow(empty))
  // “Agora não” nos dois: pareados, nada trocado. Ninguém pediu registros a ninguém ainda, então a primeira prévia varre
  // os dois cofres de verdade.
  for (const app of [empty, big]) {
    await app.click("Agora não", { inDialog: true })
    await app.until("janelas fechadas", `!e2e.dialog()`)
  }
  const [{ identity: bigId }, { identity: emptyId }] = await Promise.all([big.status(), empty.status()])

  /** Roda na janela e mede ali (o DevTools não segura uma chamada longa aberta). */
  const measure = async (app, name, expression) => {
    await app.js(`(window.__medidas = window.__medidas || {}, window.__medidas[${JSON.stringify(name)}] = null, (async () => {
      const service = e2e.service(), started = performance.now()
      try { const value = await (${expression}); window.__medidas[${JSON.stringify(name)}] = { ms: performance.now() - started, value: value === undefined ? null : value } }
      catch (error) { window.__medidas[${JSON.stringify(name)}] = { error: String(error && error.message || error) } }
    })(), true)`)
    const result = await app.until(`medida “${name}”`, `window.__medidas[${JSON.stringify(name)}]`, 600_000)
    if (result.error) throw Error(`${name}: ${result.error}`)
    console.log(JSON.stringify({ [name]: Math.round(result.ms) }))
    return result
  }
  const lastOf = async app => (await app.status()).peers[0]

  const scan = await measure(big, "varreduraMs", `service.preview(${JSON.stringify(emptyId.device)})`)
  const preview = await measure(empty, "previaMs", `service.preview(${JSON.stringify(bigId.device)})`)
  if (preview.value.receive.files !== MISSING || preview.value.equal < SHARED || preview.value.conflicts.length) throw Error("Prévia inesperada: " + JSON.stringify({ receive: preview.value.receive, equal: preview.value.equal, conflicts: preview.value.conflicts.length }))
  // A mesma prévia pela tela (o botão da lista de aparelhos): os números que a pessoa vê antes de aceitar.
  const tiles = await previewTiles(empty, { inDialog: false })
  if (tiles.receive !== MISSING || tiles.equal < SHARED || tiles.conflicts !== 0) throw Error("A prévia na tela não mostra as 2 mil notas chegando e as 8 mil iguais: " + JSON.stringify(tiles))
  await empty.click("Agora não", { inDialog: true })
  await empty.until("janela fechada", `!e2e.dialog()`)
  const transfer = await measure(empty, "transferenciaMs", `service.firstSync(${JSON.stringify(bigId.device)})`)
  const received = await lastOf(empty)
  if (received.error || received.last?.failed.length || received.last?.applied < MISSING) throw Error("A primeira rodada não trouxe tudo: " + JSON.stringify({ error: received.error, last: received.last && { applied: received.last.applied, failed: received.last.failed.slice(0, 5) } }))
  const confirm = await measure(big, "confirmacaoMs", `service.firstSync(${JSON.stringify(emptyId.device)})`)
  const confirmed = await lastOf(big)
  if (confirmed.error || confirmed.last?.failed.length) throw Error("A primeira rodada do outro lado falhou: " + JSON.stringify({ error: confirmed.error, last: confirmed.last }))
  const diff = await difference(roots.completo, roots.parcial)
  if (diff.length) throw Error("Os dois cofres não ficaram iguais: " + JSON.stringify(diff.slice(0, 20)))
  // Espera o observador do cofre e os avisos das 10 mil notas novas assentarem antes da rodada sem mudanças.
  await Promise.all([big.idle(300_000), empty.idle(300_000)])
  const idle = await measure(empty, "semMudancasMs", `(service.vaultChanged(), service.syncNow())`)
  const after = await lastOf(empty)
  if (after.error || after.last?.applied !== 0) throw Error("A rodada sem mudanças mudou algo: " + JSON.stringify({ error: after.error, last: after.last }))

  const typing = await typeInNote(big, empty, notes[SHARED][0], roots.parcial)
  console.log(JSON.stringify({ digitacao: typing }))

  const numbers = { varreduraMs: scan.ms, previaMs: preview.ms, transferenciaMs: transfer.ms, confirmacaoMs: confirm.ms, semMudancasMs: idle.ms, ...typing.numbers }
  report = {
    numbers: Object.fromEntries(Object.entries(numbers).map(([key, value]) => [key, Math.round(value)])),
    fixture: { notes: NOTES, shared: SHARED, bytes, files: preview.value.receive.files + preview.value.equal, transferredFiles: preview.value.receive.files, transferredBytes: preview.value.receive.bytes },
    environment: { electron: (await big.js("navigator.userAgent")).match(/Electron\/([\d.]+)/)?.[1] ?? null, node: process.version, platform: process.platform, cpu: cpus()[0]?.model ?? null, cpuCount: cpus().length, ramBytes: totalmem() },
    typing: typing.detail,
    method: "Uma execução por perfil novo; os dois apps na mesma máquina (TLS no loopback); medido na janela, pelo SyncService da tela; 8 mil notas já iguais nos dois, 2 mil transferidas.",
  }
  let regressions = []
  if (record) {
    await writeFile(join(output, "orcamento-candidato.json"), JSON.stringify({ baseline: report.numbers, factors: { varreduraMs: 3, previaMs: 3, transferenciaMs: 2, confirmacaoMs: 3, semMudancasMs: 3, ...TYPING_FACTORS }, allowances: { varreduraMs: 3000, previaMs: 2000, transferenciaMs: 10000, confirmacaoMs: 3000, semMudancasMs: 1500, ...TYPING_ALLOWANCES }, reference: report }, null, 2))
  } else {
    const budget = JSON.parse(await readFile(budgetFile, "utf8"))
    regressions = Object.entries(report.numbers).flatMap(([key, value]) => {
      const ceiling = budget.baseline[key] * budget.factors[key] + budget.allowances[key]
      return value > ceiling ? [`${key}: ${value} ms > teto ${Math.round(ceiling)} ms (base ${budget.baseline[key]} × ${budget.factors[key]} + ${budget.allowances[key]})`] : []
    })
  }
  report.regressions = regressions
  console.log(JSON.stringify(report))
  if (regressions.length) failure = "Acima do orçamento da sincronização:\n" + regressions.join("\n")
} catch (error) {
  failure = String(error?.stack ?? error)
  for (const app of apps) console.error(app.name, await app.js(`JSON.stringify({ url: location.hash, status: e2e.status(), dialog: e2e.text(e2e.dialog()) })`).catch(error => String(error)))
} finally {
  for (const app of apps) await app.close().catch(() => undefined)
  await writeFile(join(output, "sincronizacao.json"), JSON.stringify(report ?? { failure }, null, 2))
  await rm(work, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 })
}
if (failure) { console.error(failure); process.exit(1) }
process.exit(0)
