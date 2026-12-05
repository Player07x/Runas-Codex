// Sincronização de ponta a ponta com o Android (1.10, U131, ADR 0040): o app de verdade no emulador do CI contra um
// desktop de verdade (o Electron do harness), na mesma máquina e com TLS de verdade. O desktop do `--smoke` escuta só no
// loopback; o emulador chega a ele pelo `adb reverse` da porta do QR, e ele ao emulador pelo `adb forward` da 30210
// (os dois veem o outro como 127.0.0.1, que a sincronização aceita como rede local).
// Roteiro, pelas telas: “Adicionar aparelho” no desktop, o link do QR entra no Android como a câmera o entregaria
// (`am start` com `runas://parear`), os dois confirmam o código, prévia e “Fazer o backup e sincronizar” dos dois lados;
// depois uma rodada sozinha em cada sentido (editar, criar e apagar de cada lado), até os dois cofres ficarem iguais e
// o apagado estar na `.trash` do outro.
//
// Uso: node desktop/tests/sync-e2e/android.mjs <saída> <cofre no aparelho> [--modo=direto|saf] [--ci-no-sandbox]
// Antes: o emulador com o APK de depuração aberto e gravável no cofre (extras `runasVault`/`runasWritable`, ou o SAF
// escolhido por mobile/tests/vault-saf.cdp.mjs), o DevTools em 127.0.0.1:9224 (mobile/tests/android-devtools.sh) e
// `npm run desktop:build`. No fim, o Android esquece o desktop, para a próxima execução começar sem pareamento.
import { execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { connectDevtools } from "../../../mobile/tests/devtools-client.mjs"
import { checker, desktopDir, driver, launchDesktop, pairByLink, previewTiles, sha256, snapshot, travels, waitFor } from "./harness.mjs"

const output = resolve(process.argv[2] ?? "sincronizacao-android")
const remote = process.argv[3] ?? "/sdcard/Documents/cofre-sync"
const mode = process.argv.find(arg => arg.startsWith("--modo="))?.slice(7) ?? "direto"
const endpoint = process.env.RUNAS_ANDROID_DEVTOOLS ?? "http://127.0.0.1:9224"
await mkdir(output, { recursive: true })
const { result, check, failed } = checker()
result.info.mode = mode
const started = Date.now(), mark = name => { result.timings[name] = Date.now() - started }
const adb = (...args) => execFileSync("adb", args, { timeout: 60_000, maxBuffer: 64 * 1024 * 1024 }).toString()
const quote = text => `'${text.replaceAll("'", "'\\''")}'`

/** Os arquivos do cofre no aparelho, com o SHA-256 de cada um (pelo shell do adb, sem passar pelo app). */
function androidSnapshot(filter = () => true) {
  const files = new Map()
  // O app pode apagar um temporário seu (`.runas-tmp`) ou mover um arquivo entre o `find` e o `sha256sum`: o que sumiu
  // fica de fora desta vez, e quem espera torna a olhar (como no `snapshot` do desktop).
  const listing = adb("shell", `cd ${quote(remote)} && find . -type f -exec sha256sum {} + 2>/dev/null; true`)
  for (const line of listing.split("\n")) {
    const match = /^([0-9a-f]{64})\s+\.\/(.+?)\r?$/.exec(line)
    if (match && filter(match[2])) files.set(match[2], match[1])
  }
  return files
}
/** O WebView do app pelo DevTools; se não achar, diz o que viu (alvos, atividade na frente, PID, encaminhamentos). */
async function connectAndroid() {
  try {
    return await connectDevtools(endpoint, target => target.url?.startsWith("https://localhost"))
  } catch (error) {
    const seen = await fetch(endpoint + "/json").then(response => response.json()).then(list => list.map(target => ({ type: target.type, url: target.url, description: target.description }))).catch(problem => "sem resposta: " + problem.message)
    const shell = (...args) => { try { return adb(...args).trim() } catch (problem) { return "falhou: " + String(problem.message).split("\n")[0] } }
    const front = shell("shell", "dumpsys", "activity", "activities").split("\n").filter(line => /ResumedActivity/.test(line)).map(line => line.trim()).join(" | ")
    throw new Error(`${error.message}\nAlvos vistos: ${JSON.stringify(seen)}\nNa frente: ${front}\nPID do app: ${shell("shell", "pidof", "-s", "dev.runas.codex")}\nEncaminhamentos: ${shell("forward", "--list")}`)
  }
}
const compare = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter(path => a.get(path) !== b.get(path)).sort().map(path => ({ path, desktop: a.get(path)?.slice(0, 12) ?? null, android: b.get(path)?.slice(0, 12) ?? null }))

const work = await mkdtemp(join(tmpdir(), "runas-sync-android-"))
const root = join(work, "desktop", "cofre"), dir = "Sincronização E2E"
let desktop = null, android = null, reversed = null
try {
  // ---------- Cofres: o de exemplo dos dois lados, mais o que só um deles tem ----------
  const text = (who, what) => `# ${what}\n\nCriada no ${who} para o teste de ponta a ponta da sincronização com o Android.\n`
  const desktopOnly = {
    [`${dir}/Do desktop.md`]: text("desktop", "Do desktop"),
    [`${dir}/Editar no desktop.md`]: text("desktop", "Editar no desktop"),
    [`${dir}/Apagar no desktop.md`]: text("desktop", "Apagar no desktop"),
    "Anexos/E2E/mapa-desktop.png": randomBytes(200_000),
  }
  const androidOnly = {
    [`${dir}/Do celular.md`]: text("celular", "Do celular"),
    [`${dir}/Editar no celular.md`]: text("celular", "Editar no celular"),
    [`${dir}/Apagar no celular.md`]: text("celular", "Apagar no celular"),
    "Anexos/E2E/foto-celular.png": randomBytes(150_000),
  }
  await cp(join(desktopDir, "tests/cofre-exemplo"), root, { recursive: true })
  for (const [path, content] of Object.entries(desktopOnly)) { await mkdir(join(root, dirname(path)), { recursive: true }); await writeFile(join(root, path), content) }
  // O que só o Android tem vai pelo adb (no SAF também: é a mesma pasta compartilhada), antes da primeira varredura.
  const staged = join(work, "android")
  for (const [path, content] of Object.entries(androidOnly)) { await mkdir(join(staged, dirname(path)), { recursive: true }); await writeFile(join(staged, path), content) }
  adb("push", `${staged}/.`, `${remote}/`)

  // ---------- O desktop: a 30210 do host já é o encaminhamento para o Android, então ele fica com a seguinte ----------
  adb("forward", "tcp:30210", "tcp:30210")
  desktop = await launchDesktop({ name: "desktop", vault: root, profile: join(work, "desktop", "perfil"), log: join(output, "desktop.log") })
  check("smoke do desktop com a casca da sincronização", desktop.smoke.sync?.ok === true, desktop.smoke.sync)
  await desktop.prepare()

  // ---------- O Android: o app já aberto no cofre, gravável ----------
  const page = await connectAndroid()
  android = driver(page, "android")
  const opened = await android.until("cofre aberto e gravável", `(() => { const vault = e2e.vault(); return vault && vault.info && vault.info.readOnly === false && vault.info })()`, 120_000)
  result.info.androidVault = opened
  await android.openSettings()
  const before = await android.status()
  check("Android começa sem aparelho pareado", before.peers.length === 0, before.peers.map(peer => peer.name))
  mark("abrir")

  // ---------- Pareamento pelo link do QR ----------
  const pairing = await pairByLink(desktop, android, async link => {
    const address = new URL(link).searchParams.get("a") ?? ""
    const port = Number(/^127\.0\.0\.1:(\d+)$/.exec(address)?.[1])
    check("o QR do desktop leva só o loopback, numa porta que não é a do encaminhamento", port > 30210 && port < 30230, address)
    adb("reverse", `tcp:${port}`, `tcp:${port}`)
    reversed = port
    adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", quote(link), "dev.runas.codex")
  })
  check("os dois mostram o mesmo código de 6 dígitos", /^\d{6}$/.test(pairing.codes[0].code) && pairing.codes[0].code === pairing.codes[1].code && pairing.codes.every(item => item.screen.replace(/\D/g, "") === item.code), pairing.codes)
  const [{ identity: desktopId }, { identity: androidId }] = await Promise.all([desktop.status(), android.status()])
  result.info.identities = { desktop: desktopId, android: androidId }
  check("o Android se apresenta como Android", androidId.platform === "android", androidId)
  mark("pareamento")

  // ---------- Prévia e primeira rodada dos dois lados ----------
  const tiles = { desktop: await previewTiles(desktop), android: await previewTiles(android) }
  result.info.preview = tiles
  const sides = Object.keys(androidOnly).length
  check("prévia no desktop: o que só o Android tem chega, o dele vai, nenhum conflito", tiles.desktop.receive >= sides && tiles.desktop.send >= sides && tiles.desktop.conflicts === 0, tiles.desktop)
  check("prévia no Android: o espelho da do desktop", tiles.android.receive === tiles.desktop.send && tiles.android.send === tiles.desktop.receive && tiles.android.conflicts === 0, tiles)
  for (const app of [desktop, android]) {
    await app.click("Fazer o backup e sincronizar", { inDialog: true, ms: 120_000 })
    await app.idle(300_000)
  }
  /** Espera os dois cofres (o que viaja) ficarem iguais; devolve a diferença que sobrou, se não ficarem. */
  const settle = async (what, ms = 180_000) => {
    let diff = null, failure = null
    await waitFor(what, async () => {
      // Uma leitura que falhou no meio de uma rodada não encerra a espera: conta como “ainda não” e olha de novo.
      try { diff = compare(await snapshot(root, travels), androidSnapshot(travels)) } catch (error) { failure = error; return false }
      return diff.length === 0
    }, ms, 1000).catch(() => undefined)
    return diff ?? [{ path: "(nenhuma leitura dos dois cofres deu certo)", error: String(failure?.message ?? failure) }]
  }
  let diff = await settle("primeira rodada nos dois sentidos")
  check("primeira rodada: os dois cofres iguais (o do desktop chegou ao Android e o do Android ao desktop)", diff.length === 0, diff.slice(0, 20))
  const desktopFiles = await snapshot(root, travels)
  check("primeira rodada: os anexos binários atravessaram inteiros", desktopFiles.get("Anexos/E2E/foto-celular.png") === sha256(androidOnly["Anexos/E2E/foto-celular.png"]) && androidSnapshot(travels).get("Anexos/E2E/mapa-desktop.png") === sha256(desktopOnly["Anexos/E2E/mapa-desktop.png"]))
  mark("primeira rodada")

  // ---------- Uma rodada sozinha em cada sentido: editar, criar e apagar de cada lado ----------
  const edited = {
    [`${dir}/Editar no celular.md`]: text("celular", "Editar no celular") + "\nEditada no celular depois da primeira rodada.\n",
    [`${dir}/Novo no celular.md`]: text("celular", "Novo no celular"),
    [`${dir}/Editar no desktop.md`]: text("desktop", "Editar no desktop") + "\nEditada no desktop depois da primeira rodada.\n",
    [`${dir}/Novo no desktop.md`]: text("desktop", "Novo no desktop"),
  }
  // As notas que o adb pôs no cofre entram no índice do app quando ele relê a pasta; sem isso o app recusa editá-las.
  const known = `(() => { const index = e2e.vault() && e2e.vault().index; return !!index && ${JSON.stringify([`${dir}/Editar no celular.md`, `${dir}/Apagar no celular.md`])}.every(path => index.allFiles().some(file => file.path === path)) })()`
  if (!(await android.until("o app conhece as notas postas pelo adb", known, 15_000).catch(() => false))) {
    await android.js("e2e.vault().reload().then(() => true)")
    await android.until("o app conhece as notas postas pelo adb depois de reler a pasta", known, 60_000)
  }
  // No Android, pelo app (o mesmo caminho de quem edita a nota na tela); no desktop, no disco, como outro editor faria.
  await android.js(`(async () => {
    const vault = e2e.vault()
    await vault.save(${JSON.stringify(`${dir}/Editar no celular.md`)}, ${JSON.stringify(edited[`${dir}/Editar no celular.md`])})
    // Nota nova pelo “Nova nota” do app (o save só grava nota que já existe).
    const created = await vault.createNote(${JSON.stringify(dir)}, "Novo no celular", ${JSON.stringify(edited[`${dir}/Novo no celular.md`])})
    if (created !== ${JSON.stringify(`${dir}/Novo no celular.md`)}) throw new Error("A nota nova foi para outro caminho: " + created)
    await vault.trash(${JSON.stringify(`${dir}/Apagar no celular.md`)})
    return true
  })()`)
  await writeFile(join(root, dir, "Editar no desktop.md"), edited[`${dir}/Editar no desktop.md`])
  await writeFile(join(root, dir, "Novo no desktop.md.tmp"), edited[`${dir}/Novo no desktop.md`])
  await rename(join(root, dir, "Novo no desktop.md.tmp"), join(root, dir, "Novo no desktop.md"))
  await rm(join(root, dir, "Apagar no desktop.md"))
  diff = await settle("a rodada sozinha nos dois sentidos")
  check("rodada sozinha: os dois cofres iguais de novo", diff.length === 0, diff.slice(0, 20))
  const [here, there] = [await snapshot(root, travels), androidSnapshot(travels)]
  check("rodada sozinha: as edições e as notas novas dos dois lados chegaram aos dois", Object.entries(edited).every(([path, content]) => here.get(path) === sha256(content) && there.get(path) === sha256(content)), Object.keys(edited).map(path => ({ path, desktop: here.get(path) === sha256(edited[path]), android: there.get(path) === sha256(edited[path]) })))
  check("rodada sozinha: o apagado de cada lado sumiu dos dois", ![`${dir}/Apagar no celular.md`, `${dir}/Apagar no desktop.md`].some(path => here.has(path) || there.has(path)))
  const desktopTrash = [...(await snapshot(join(root, ".trash"))).values()], androidTrash = [...androidSnapshot(path => path.startsWith(".trash/")).values()]
  check("nada some: o que o Android apagou está na .trash do desktop, e o que o desktop apagou, na do Android", desktopTrash.includes(sha256(androidOnly[`${dir}/Apagar no celular.md`])) && androidTrash.includes(sha256(desktopOnly[`${dir}/Apagar no desktop.md`])), { desktopTrash: desktopTrash.length, androidTrash: androidTrash.length })
  mark("rodada sozinha")

  // ---------- 1.11.1: exclusão em massa no desktop. No Android só as exclusões esperam; o resto chega, e depois da
  // resposta (“Mandar para a lixeira”) os dois cofres ficam iguais (o caso do João: o celular ficava para trás) ----------
  const mass = `${dir}/Em massa`
  await mkdir(join(root, mass), { recursive: true })
  for (let i = 0; i < 60; i++) await writeFile(join(root, mass, `Cópia ${i}.md`), text("desktop", `Cópia ${i}`))
  diff = await settle("as 60 notas novas do desktop chegam ao Android")
  check("exclusão em massa: as 60 notas chegaram antes", diff.length === 0, diff.slice(0, 20))
  const during = text("desktop", "Editar no desktop") + "\nMarcada no desktop durante a pausa.\n"
  for (let i = 0; i < 60; i++) await rm(join(root, mass, `Cópia ${i}.md`))
  await writeFile(join(root, dir, "Editar no desktop.md"), during)
  const pausedNow = `(() => { const peer = e2e.status().peers[0]; return peer && peer.paused && peer.paused.length })()`
  const held = await android.until("o Android pausa as 60 exclusões", pausedNow, 180_000).catch(() => 0)
  check("exclusão em massa: o Android pausa com as 60 na lista", held === 60, held)
  await waitFor("a edição feita no desktop chega ao Android durante a pausa", async () => androidSnapshot(travels).get(`${dir}/Editar no desktop.md`) === sha256(during), 120_000, 1000).catch(() => undefined)
  check("exclusão em massa: durante a pausa, a edição do desktop chegou ao Android", androidSnapshot(travels).get(`${dir}/Editar no desktop.md`) === sha256(during))
  check("exclusão em massa: durante a pausa, nada foi apagado no Android", androidSnapshot(travels).has(`${mass}/Cópia 7.md`))
  await android.js(`(async () => { const service = e2e.service(); await service.allowDeletions(service.status().peers[0].device); return true })()`)
  diff = await settle("depois de mandar para a lixeira, os dois cofres iguais")
  check("exclusão em massa: depois de mandar para a lixeira, os dois cofres iguais", diff.length === 0, diff.slice(0, 20))
  check("exclusão em massa: as 60 estão na .trash do Android", androidSnapshot(path => path.startsWith(".trash/") && path.includes("Cópia ")).size >= 60)
  mark("exclusão em massa")

  // ---------- Fim: ninguém com erro, nada que falhou, sem exceções nas janelas ----------
  const final = { desktop: await desktop.status(), android: await android.status() }
  const problems = Object.fromEntries(Object.entries(final).map(([name, status]) => [name, status.peers.map(peer => ({ error: peer.error, failed: peer.last?.failed ?? [], paused: peer.paused }))]))
  check("nenhum par com erro, arquivo que falhou ou pausa", Object.values(problems).flat().every(peer => !peer.error && !peer.failed.length && !peer.paused), problems)
  check("sem exceções nas janelas", desktop.errors.length === 0 && android.errors.length === 0, { desktop: desktop.errors, android: android.errors })
} catch (error) {
  check("roteiro sem exceção", false, String(error?.stack ?? error))
  for (const app of [desktop, android].filter(Boolean)) result.info[`estado-${app.name}`] = await app.js(`({ url: location.hash, status: e2e.status(), dialog: e2e.text(e2e.dialog()) })`).catch(error => String(error))
} finally {
  // O Android esquece o desktop (que vai embora com o perfil temporário), para a próxima execução começar sem pareamento.
  if (android) await android.js(`(async () => { const service = e2e.service(); for (const peer of service ? service.status().peers : []) await service.forget(peer.device); return true })()`).catch(error => { result.info.forget = String(error) })
  if (desktop) await desktop.close().catch(() => undefined)
  if (android) android.page.close()
  if (reversed) try { adb("reverse", "--remove", `tcp:${reversed}`) } catch { /* já sem o encaminhamento */ }
  try { adb("forward", "--remove", "tcp:30210") } catch { /* idem */ }
  result.timings.total = Date.now() - started
  await writeFile(join(output, "android.json"), JSON.stringify(result, null, 2))
  await rm(work, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 })
}
const failures = failed()
if (failures.length) { console.error(`\n${failures.length} conferência(s) falharam.`); process.exit(1) }
console.log(`\nSincronização com o Android (${mode}) conferida.`)
process.exit(0)
