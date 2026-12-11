// Dois desktops sincronizando de ponta a ponta (1.10, U131, ADR 0040): o app de verdade, duas vezes na mesma máquina,
// cada um com o seu cofre e o seu perfil (certificado, pares, índice), conversando por TLS 1.3 mútuo no loopback.
// Roteiro: parear pelo link (o do QR, sem câmera) com os dois conferindo o código; a primeira rodada com a prévia;
// editar, renomear e apagar dos dois lados (pelo app num, como um editor de fora no outro); um conflito; uma exclusão
// em massa (pausa, “Manter os arquivos” e depois “Mandar para a lixeira”); um app fechado e reaberto com o mesmo perfil.
// No fim os dois cofres são iguais e nada some: cada versão está no lugar, como cópia de conflito ou na `.trash`.
//
// Uso: npm run desktop:build; node desktop/tests/sync-e2e/dois-aparelhos.mjs <pasta de saída> [--ci-no-sandbox]
// (no Linux sem tela, com `xvfb-run -a`).
import { cp, mkdir, mkdtemp, readFile, rename, rm, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { checker, deliverToWindow, desktopDir, difference, launchDesktop, pairByLink, previewTiles, sha256, sleep, snapshot, travels, waitFor } from "./harness.mjs"

const output = resolve(process.argv[2] ?? "sincronizacao-e2e")
await mkdir(output, { recursive: true })
const work = await mkdtemp(join(tmpdir(), "runas-sync-e2e-"))
const { result, check, failed } = checker()
const started = Date.now()
const mark = name => { result.timings[name] = Date.now() - started }

const E = "Sincronização E2E"
const note = (title, body) => `# ${title}\n\n${body}\n`
const write = async (root, path, content, mtime) => {
  const file = join(root, path)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, content)
  if (mtime) await utimes(file, mtime / 1000, mtime / 1000)
}
const read = (root, path) => readFile(join(root, path), "utf8").catch(() => null)

// ---------- Os dois cofres: o de exemplo nos dois, mais o que é só de um, igual nos dois ou diferente ----------
const common = {}
for (const action of ["Editar", "Renomear", "Apagar"]) for (const device of ["notebook", "desktop"]) common[`${E}/${action} no ${device}.md`] = note(`${action} no ${device}`, `Nota para ${action.toLowerCase()} no ${device}. Versão inicial.`)
common[`${E}/Conflito.md`] = note("Conflito", "Versão inicial, igual nos dois.")
const lote = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`${E}/Lote/Nota ${String(i + 1).padStart(2, "0")}.md`, note(`Nota ${i + 1} do lote`, `Uma das 60 notas que o notebook apaga de uma vez (${i + 1}).`)]))
const image = Buffer.from(Array.from({ length: 200_000 }, (_, i) => (i * 7919 + (i >> 8)) & 255))
const onlyNotebook = {
  [`${E}/Do notebook.md`]: note("Do notebook", "Só existia no notebook."),
  "Anexos/E2E/mapa.png": image,
  ".runas/mesas/mesa-e2e/cenas/porto.json": JSON.stringify({ id: "porto", nome: "Porto de Valdris" }),
  // O auxiliar de um capítulo do Runas-Tome (ADR 0041): viaja pela área própria, como os dados das mesas.
  ".runas/tome/e2e7f3c9a.json": '{\n"formato": "tome-auxiliar/1",\n"md": "00000000",\n"blocos": []\n}\n',
  ...lote,
}
const onlyDesktop = { [`${E}/Do desktop.md`]: note("Do desktop", "Só existia no desktop.") }
const different = { notebook: note("Diferente", "A versão mais antiga, do notebook."), desktop: note("Diferente", "A versão mais nova, do desktop.") }

const roots = { notebook: join(work, "notebook", "cofre"), desktop: join(work, "desktop", "cofre") }
for (const [device, root] of Object.entries(roots)) {
  await cp(join(desktopDir, "tests/cofre-exemplo"), root, { recursive: true })
  for (const [path, content] of Object.entries({ ...common, ...(device === "notebook" ? onlyNotebook : onlyDesktop) })) await write(root, path, content)
  await write(root, `${E}/Diferente.md`, different[device], Date.now() - (device === "notebook" ? 3_600_000 : 600_000))
}
const equalFiles = [...(await snapshot(roots.notebook, travels)).keys()].filter(path => !(path in onlyNotebook) && path !== `${E}/Diferente.md`).length

const apps = {}
try {
  // ---------- Os dois apps abertos, cada um com o seu perfil ----------
  let [notebook, desktop] = await Promise.all(["notebook", "desktop"].map(device => launchDesktop({ name: device, vault: roots[device], profile: join(work, device, "perfil"), log: join(output, `${device}.log`) })))
  Object.assign(apps, { notebook, desktop })
  mark("smoke")
  check("smoke de leitura passou nos dois, com a casca da sincronização", notebook.smoke.sync?.ok === true && desktop.smoke.sync?.ok === true, { notebook: notebook.smoke.sync, desktop: desktop.smoke.sync })
  await Promise.all([notebook.prepare(), desktop.prepare()])
  const [me, other] = await Promise.all([notebook.status(), desktop.status()])
  result.info.devices = { notebook: me.identity, desktop: other.identity }
  check("perfis separados: cada app tem o seu certificado", me.identity.device !== other.identity.device && /^[0-9a-f]{64}$/.test(me.identity.device), result.info.devices)

  // ---------- Parear pelo link do QR, sem câmera; os dois conferem o código ----------
  const { link: open, codes } = await pairByLink(notebook, desktop, deliverToWindow(desktop))
  result.info.link = open.replace(/t=[0-9a-f]+/, "t=…")
  check("o link do QR leva o endereço em que o servidor escuta (loopback no smoke)", /[?&]a=127\.0\.0\.1%3A\d+/.test(open), result.info.link)
  check("os dois mostram o mesmo código de 6 dígitos", codes[0].screen === codes[1].screen && /^\d{3} \d{3}$/.test(codes[0].screen) && codes[0].screen.replace(" ", "") === codes[0].code, codes)
  const paired = await Promise.all([notebook.status(), desktop.status()])
  check("pareados: cada um guardou o outro e a mesma pasta", paired[0].peers[0]?.device === other.identity.device && paired[1].peers[0]?.device === me.identity.device && paired[0].folder !== null && paired[0].folder === paired[1].folder, paired.map(s => ({ folder: s.folder, peers: s.peers.map(p => ({ device: p.device, addresses: p.addresses })) })))
  mark("pareamento")

  // ---------- A primeira rodada, com a prévia dos dois lados antes ----------
  const previews = { notebook: await previewTiles(notebook), desktop: await previewTiles(desktop) }
  check("prévia no notebook: 1 chega, 64 vão, 1 diferente", previews.notebook.receive === 1 && previews.notebook.send === 64 && previews.notebook.conflicts === 1 && previews.notebook.equal === equalFiles, { ...previews.notebook, expectedEqual: equalFiles })
  check("prévia no desktop: 64 chegam, 1 vai, 1 diferente", previews.desktop.receive === 64 && previews.desktop.send === 1 && previews.desktop.conflicts === 1 && previews.desktop.equal === equalFiles, { ...previews.desktop, expectedEqual: equalFiles })
  await notebook.click("Fazer o backup e sincronizar", { inDialog: true })
  await notebook.idle()
  await desktop.click("Fazer o backup e sincronizar", { inDialog: true })
  await desktop.idle()
  const converged = async (what, extra = async () => true, ms = 90_000) => {
    let diff = []
    try {
      await waitFor(what, async () => (diff = await difference(roots.notebook, roots.desktop)).length === 0 && (await extra()), ms, 500)
      return true
    } catch {
      check(`${what}: os dois cofres ficam iguais`, false, diff.slice(0, 30))
      return false
    }
  }
  await converged("primeira rodada")
  mark("primeira rodada")
  const after = { notebook: await snapshot(roots.notebook), desktop: await snapshot(roots.desktop) }
  check("primeira rodada: notas, anexo, mesa e auxiliar do Tome chegam inteiros ao desktop", [`${E}/Do notebook.md`, "Anexos/E2E/mapa.png", ".runas/mesas/mesa-e2e/cenas/porto.json", ".runas/tome/e2e7f3c9a.json", `${E}/Lote/Nota 60.md`].every(path => after.desktop.get(path) === sha256(Buffer.from(onlyNotebook[path]))))
  check("primeira rodada: a nota do desktop chega ao notebook", after.notebook.get(`${E}/Do desktop.md`) === sha256(onlyDesktop[`${E}/Do desktop.md`]))
  const copyName = new RegExp(`^${E}/Diferente\\.sync-conflict-\\d{8}-\\d{6}-${me.identity.device.slice(0, 7).toUpperCase()}\\.md$`)
  const copies = [...after.desktop.keys()].filter(path => copyName.test(path))
  check("primeira rodada: fica a versão mais nova e a outra vira cópia com o aparelho no nome", after.notebook.get(`${E}/Diferente.md`) === sha256(different.desktop) && after.desktop.get(`${E}/Diferente.md`) === sha256(different.desktop) && copies.length === 1 && after.notebook.get(copies[0]) === sha256(different.notebook), { copies, conflictFiles: [...after.desktop.keys()].filter(path => path.includes("sync-conflict")) })
  check("sem .parcial nem temporário dentro dos cofres", ![...after.notebook.keys(), ...after.desktop.keys()].some(path => /\.parcial$|\.tmp$|\.runas-tmp/.test(path)))

  // ---------- Editar, renomear e apagar dos dois lados (o notebook pelo app, o desktop como um editor de fora) ----------
  const edits = { notebook: note("Editar no notebook", "Editada no notebook, pelo app."), desktop: note("Editar no desktop", "Editada no desktop, por outro editor.") }
  await notebook.js(`(async () => {
    const vault = e2e.vault()
    await vault.save(${JSON.stringify(`${E}/Editar no notebook.md`)}, ${JSON.stringify(edits.notebook)})
    await vault.rename(${JSON.stringify(`${E}/Renomear no notebook.md`)}, ${JSON.stringify(`${E}/Renomeada no notebook.md`)})
    await vault.trash(${JSON.stringify(`${E}/Apagar no notebook.md`)})
    return true
  })()`)
  await write(roots.desktop, `${E}/Editar no desktop.md`, edits.desktop)
  await rename(join(roots.desktop, `${E}/Renomear no desktop.md`), join(roots.desktop, `${E}/Renomeada no desktop.md`))
  await rm(join(roots.desktop, `${E}/Apagar no desktop.md`))
  const trashHas = async (root, content) => [...(await snapshot(join(root, ".trash"))).values()].includes(sha256(content))
  await converged("edições dos dois lados", async () =>
    (await read(roots.desktop, `${E}/Editar no notebook.md`)) === edits.notebook && (await read(roots.notebook, `${E}/Editar no desktop.md`)) === edits.desktop &&
    (await trashHas(roots.desktop, common[`${E}/Apagar no notebook.md`])) && (await trashHas(roots.notebook, common[`${E}/Apagar no desktop.md`])))
  await Promise.all([notebook.idle(), desktop.idle()])
  mark("edições")
  for (const [root, side] of [[roots.notebook, "notebook"], [roots.desktop, "desktop"]]) {
    const files = await snapshot(root, travels)
    check(`edições no ${side}: as duas edições, as duas renomeações e as duas exclusões`, (await read(root, `${E}/Editar no notebook.md`)) === edits.notebook && (await read(root, `${E}/Editar no desktop.md`)) === edits.desktop &&
      files.get(`${E}/Renomeada no notebook.md`) === sha256(common[`${E}/Renomear no notebook.md`]) && files.get(`${E}/Renomeada no desktop.md`) === sha256(common[`${E}/Renomear no desktop.md`]) &&
      !files.has(`${E}/Renomear no notebook.md`) && !files.has(`${E}/Renomear no desktop.md`) && !files.has(`${E}/Apagar no notebook.md`) && !files.has(`${E}/Apagar no desktop.md`), [...files.keys()].filter(path => path.startsWith(E) && !path.includes("/Lote/")))
  }
  check("apagado num lado vai para a .trash do outro (e a do notebook guarda o que ele apagou)", (await trashHas(roots.desktop, common[`${E}/Apagar no notebook.md`])) && (await trashHas(roots.notebook, common[`${E}/Apagar no desktop.md`])) && (await trashHas(roots.notebook, common[`${E}/Apagar no notebook.md`])))

  // ---------- Conflito: “Sincronizar sozinho” desligado, a mesma nota editada nos dois, depois “Sincronizar agora” ----------
  const toggle = async (app, on) => {
    const selector = `document.querySelector('[role=switch][aria-label="Sincronizar sozinho"]')`
    await app.until("chave “Sincronizar sozinho”", selector)
    if ((await app.js(`${selector}.getAttribute("aria-checked")`)) !== String(on)) await app.js(`${selector}.click(), true`)
    await app.until(`“Sincronizar sozinho” ${on ? "ligado" : "desligado"}`, `${selector}.getAttribute("aria-checked") === "${on}" && e2e.status().auto === ${on}`)
  }
  await Promise.all([toggle(notebook, false), toggle(desktop, false)])
  // Uma rodada que já estava no ar quando a chave desligou ainda termina; o conflito começa com os dois parados.
  await Promise.all([notebook.idle(), desktop.idle()])
  const conflict = { notebook: note("Conflito", "Editada no notebook enquanto o desktop também editava."), desktop: note("Conflito", "Editada no desktop depois, a versão mais nova.") }
  await notebook.js(`e2e.vault().save(${JSON.stringify(`${E}/Conflito.md`)}, ${JSON.stringify(conflict.notebook)}).then(() => true)`)
  await sleep(1500)
  await write(roots.desktop, `${E}/Conflito.md`, conflict.desktop)
  await sleep(4000)
  check("com “Sincronizar sozinho” desligado nada atravessa sozinho", (await read(roots.notebook, `${E}/Conflito.md`)) === conflict.notebook && (await read(roots.desktop, `${E}/Conflito.md`)) === conflict.desktop)
  const syncNow = async app => {
    const before = (await app.status()).peers[0].lastSync
    await app.click("Sincronizar agora")
    await app.until("“Sincronizar agora” terminou", `(() => { const p = e2e.status().peers[0]; return !p.syncing && p.lastSync > ${before} })()`, 120_000)
  }
  await syncNow(notebook)
  await syncNow(desktop)
  const conflictName = new RegExp(`^${E}/Conflito\\.sync-conflict-\\d{8}-\\d{6}-${me.identity.device.slice(0, 7).toUpperCase()}\\.md$`)
  await converged("conflito")
  const afterConflict = await snapshot(roots.desktop, travels)
  const conflictCopies = [...afterConflict.keys()].filter(path => conflictName.test(path))
  check("conflito: a versão mais nova fica no lugar e a outra vira cópia com o nome do aparelho, nos dois", (await read(roots.notebook, `${E}/Conflito.md`)) === conflict.desktop && (await read(roots.desktop, `${E}/Conflito.md`)) === conflict.desktop && conflictCopies.length === 1 && afterConflict.get(conflictCopies[0]) === sha256(conflict.notebook), [...afterConflict.keys()].filter(path => path.includes("Conflito")))
  await Promise.all([toggle(notebook, true), toggle(desktop, true)])
  mark("conflito")

  // ---------- Exclusão em massa: pausa; “Manter os arquivos”; de novo, e “Mandar para a lixeira” ----------
  // Rastro do estado dos dois lados, para uma falha dizer em que passo a lista mudou.
  result.info.trace = []
  const trace = async label => {
    const count = async root => [...(await snapshot(root, travels)).keys()].filter(path => path.startsWith(`${E}/Lote/`)).length
    const peer = async app => { const p = (await app.status()).peers[0]; return { syncing: p.syncing, paused: p.paused?.length ?? null, error: p.error, last: p.last && { applied: p.last.applied, failed: p.last.failed.length } } }
    result.info.trace.push({ label, at: Date.now() - started, lote: { notebook: await count(roots.notebook), desktop: await count(roots.desktop) }, notebook: await peer(notebook), desktop: await peer(desktop) })
  }
  const trashLote = () => notebook.js(`(async () => { const vault = e2e.vault(); for (const path of ${JSON.stringify(Object.keys(lote))}) await vault.trash(path); return true })()`)
  const pausedOnDesktop = async () => {
    const peer = await desktop.until("pausa da exclusão em massa", `(() => { const p = e2e.status().peers[0]; return p.paused && p.paused.length === 60 && !p.syncing && document.body.innerText.includes("apagou muita coisa de uma vez") && p })()`, 90_000)
    const kept = [...(await snapshot(roots.desktop, travels)).keys()].filter(path => path.startsWith(`${E}/Lote/`)).length
    return { paused: peer.paused.length, kept }
  }
  await trashLote()
  await trace("notebook apagou o lote")
  const firstPause = await pausedOnDesktop()
  await trace("pausa 1")
  check("exclusão em massa (60 notas) pausa no desktop e nada sai do cofre dele", firstPause.paused === 60 && firstPause.kept === 60, firstPause)
  await desktop.click("Manter os arquivos")
  await trace("clicou em Manter")
  await converged("“Manter os arquivos”", async () => [...(await snapshot(roots.notebook, travels)).keys()].filter(path => path.startsWith(`${E}/Lote/`)).length === 60)
  const back = await snapshot(roots.notebook, travels)
  check("“Manter os arquivos”: as 60 notas voltam inteiras ao notebook (e a .trash dele continua com elas)", Object.entries(lote).every(([path, content]) => back.get(path) === sha256(content)) && (await desktop.status()).peers[0].paused === null && (await trashHas(roots.notebook, lote[`${E}/Lote/Nota 01.md`])))
  await Promise.all([notebook.idle(), desktop.idle()])
  await trace("notebook com o lote de volta")
  await trashLote()
  await trace("notebook apagou o lote de novo")
  const secondPause = await pausedOnDesktop()
  await trace("pausa 2")
  check("de novo: pausa outra vez com a lista nova", secondPause.paused === 60 && secondPause.kept === 60, secondPause)
  await desktop.click("Mandar para a lixeira")
  await trace("clicou em Mandar para a lixeira")
  await converged("“Mandar para a lixeira”", async () => !(await snapshot(roots.desktop, travels)).has(`${E}/Lote/Nota 01.md`))
  await trace("depois de Mandar para a lixeira")
  const trashed = await snapshot(join(roots.desktop, ".trash"))
  check("“Mandar para a lixeira”: as 60 notas vão para a .trash do desktop", Object.values(lote).every(content => [...trashed.values()].includes(sha256(content))) && (await desktop.status()).peers[0].paused === null)
  mark("exclusão em massa")

  // ---------- O desktop fecha; os dois mudam algo; ele volta com o mesmo perfil e os dois põem em dia ----------
  // Ao reabrir, o smoke do desktop toma o servidor dele por alguns segundos (sync-smoke.ts, feito para um perfil novo):
  // o notebook fica com “Sincronizar sozinho” desligado nessa hora, para não ver “não respondeu” por causa do teste.
  await toggle(notebook, false)
  await Promise.all([notebook.idle(), desktop.idle()])
  result.info["saída-desktop-1"] = await desktop.close()
  delete apps.desktop
  const offline = { notebook: note("Do notebook", "Mudou no notebook com o desktop fechado."), desktop: note("Do desktop", "Mudou no disco do desktop com o app fechado.") }
  await notebook.js(`e2e.vault().save(${JSON.stringify(`${E}/Do notebook.md`)}, ${JSON.stringify(offline.notebook)}).then(() => true)`)
  await write(roots.desktop, `${E}/Do desktop.md`, offline.desktop)
  desktop = apps.desktop = await launchDesktop({ name: "desktop", vault: roots.desktop, profile: join(work, "desktop", "perfil"), log: join(output, "desktop-2.log") })
  await desktop.prepare()
  const reopened = await desktop.status()
  check("reaberto com o mesmo perfil: mesmo certificado e o par lembrado", reopened.identity.device === other.identity.device && reopened.peers[0]?.device === me.identity.device && reopened.peers[0]?.lastSync !== null, { identity: reopened.identity.device, peers: reopened.peers.map(p => p.device) })
  // O desktop puxa sozinho ao abrir; o notebook, ao religar “Sincronizar sozinho”.
  const pulled = await waitFor("o desktop puxa ao reabrir", async () => (await read(roots.desktop, `${E}/Do notebook.md`)) === offline.notebook, 90_000, 500).catch(() => false)
  check("reaberto, o desktop puxa sozinho o que mudou no notebook", pulled)
  await toggle(notebook, true)
  await converged("depois de reabrir", async () => (await read(roots.notebook, `${E}/Do desktop.md`)) === offline.desktop)
  check("o que mudou com o app fechado atravessa nos dois sentidos, sem virar conflito", ![...(await snapshot(roots.notebook, travels)).keys()].some(path => /Do (notebook|desktop)\.sync-conflict/.test(path)))
  mark("reabrir")

  // ---------- Nada some, nada falhou ----------
  await Promise.all([notebook.idle(), desktop.idle()])
  check("no fim os dois cofres são iguais", (await difference(roots.notebook, roots.desktop)).length === 0, await difference(roots.notebook, roots.desktop))
  const everything = { notebook: new Set((await snapshot(roots.notebook)).values()), desktop: new Set((await snapshot(roots.desktop)).values()) }
  // A versão anterior de quem foi editado depois não conta: foi a pessoa que a trocou. O que o desktop apagou com `rm`
  // (fora do app) só pode estar na .trash do notebook.
  const kept = { "Do notebook": offline.notebook, "Do desktop": offline.desktop, "mapa.png": image, "mesa": onlyNotebook[".runas/mesas/mesa-e2e/cenas/porto.json"], ...lote, "Diferente (notebook)": different.notebook, "Diferente (desktop)": different.desktop, "Conflito (notebook)": conflict.notebook, "Conflito (desktop)": conflict.desktop, "Editar no notebook": edits.notebook, "Editar no desktop": edits.desktop, "Renomear no notebook": common[`${E}/Renomear no notebook.md`], "Renomear no desktop": common[`${E}/Renomear no desktop.md`], "Apagar no notebook": common[`${E}/Apagar no notebook.md`] }
  const missing = Object.fromEntries(Object.entries(everything).map(([side, hashes]) => [side, Object.entries(kept).filter(([, content]) => !hashes.has(sha256(content))).map(([name]) => name)]))
  check("nada some: cada versão está no lugar, como cópia de conflito ou na .trash, nos dois aparelhos", missing.notebook.length === 0 && missing.desktop.length === 0 && everything.notebook.has(sha256(common[`${E}/Apagar no desktop.md`])), missing)
  const finalStatus = await Promise.all([notebook.status(), desktop.status()])
  result.info.peers = finalStatus.map(status => status.peers[0])
  check("nenhuma rodada terminou com erro ou arquivo que falhou", finalStatus.every(status => status.peers[0].error === null && (status.peers[0].last?.failed.length ?? 0) === 0), result.info.peers)
  check("sem exceções nas janelas", notebook.errors.length === 0 && desktop.errors.length === 0, { notebook: notebook.errors, desktop: desktop.errors })
} catch (error) {
  check("roteiro sem exceção", false, String(error?.stack ?? error))
  for (const app of Object.values(apps)) result.info[`estado-${app.name}`] = await app.js(`JSON.stringify({ url: location.hash, status: e2e.status(), dialog: e2e.text(e2e.dialog()), body: document.body.innerText.slice(0, 1500) })`).catch(error => String(error))
} finally {
  for (const app of Object.values(apps)) result.info[`saída-${app.name}`] = await app.close().catch(error => String(error))
  result.timings.total = Date.now() - started
  await writeFile(join(output, "dois-aparelhos.json"), JSON.stringify(result, null, 2))
  await rm(work, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 })
}
const failures = failed()
console.log(JSON.stringify({ timings: result.timings }))
if (failures.length) { console.error(`\n${failures.length} conferência(s) falharam: ${failures.join("; ")}`); process.exit(1) }
console.log("\nDois desktops sincronizados de ponta a ponta.")
process.exit(0)
