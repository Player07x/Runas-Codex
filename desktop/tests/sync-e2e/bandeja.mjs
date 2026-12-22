// A sincronização com a janela fechada no PC (21/12): um app com a janela escondida, como na bandeja, e o Chromium
// segurando os timers dela (`--como-bandeja`; depois de 5 min escondida, os timers encadeados andam uma vez por minuto),
// pareado com outro app. Passados mais de 5 minutos escondido, ele precisa responder ao par (o que o outro mudou chega)
// e mandar o que mudou no cofre dele, sem ninguém abrir a janela.
//
// Uso: npm run desktop:build; node desktop/tests/sync-e2e/bandeja.mjs <pasta de saída> [--minutos=6] [--ci-no-sandbox]
// (no Linux sem tela, com `xvfb-run -a`). Não roda no CI: espera vários minutos de propósito.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { checker, deliverToWindow, desktopDir, launchDesktop, pairByLink, previewTiles, sleep, waitFor } from "./harness.mjs"

const output = resolve(process.argv[2] ?? "sincronizacao-bandeja")
const minutes = Number(process.argv.find(arg => arg.startsWith("--minutos="))?.slice(10) ?? 6)
await mkdir(output, { recursive: true })
const work = await mkdtemp(join(tmpdir(), "runas-sync-bandeja-"))
const { result, check, failed } = checker()
const started = Date.now()
const mark = name => { result.timings[name] = Date.now() - started }
const note = (title, body) => `# ${title}\n\n${body}\n`
const write = async (root, path, content) => {
  await mkdir(dirname(join(root, path)), { recursive: true })
  await writeFile(join(root, path), content)
}
const read = (root, path) => readFile(join(root, path), "utf8").catch(() => null)

const roots = { pc: join(work, "pc", "cofre"), celular: join(work, "celular", "cofre") }
for (const root of Object.values(roots)) await cp(join(desktopDir, "tests/cofre-exemplo"), root, { recursive: true })

const apps = {}
try {
  // O “pc” fica escondido com os timers segurados; o outro faz o papel do celular.
  const [pc, celular] = await Promise.all([
    launchDesktop({ name: "pc", vault: roots.pc, profile: join(work, "pc", "perfil"), log: join(output, "pc.log"), hold: (minutes + 10) * 60, args: ["--como-bandeja"] }),
    launchDesktop({ name: "celular", vault: roots.celular, profile: join(work, "celular", "perfil"), log: join(output, "celular.log"), hold: (minutes + 10) * 60 }),
  ])
  Object.assign(apps, { pc, celular })
  const hiddenSince = Date.now()
  await Promise.all([pc.prepare(), celular.prepare()])
  check("a janela do pc está escondida para o Chromium", (await pc.js("document.visibilityState")) === "hidden")
  await pairByLink(pc, celular, deliverToWindow(celular))
  for (const app of [pc, celular]) {
    await previewTiles(app)
    await app.click("Fazer o backup e sincronizar", { inDialog: true })
    await app.idle()
  }
  mark("pareados e primeira rodada")
  // Ao parear o primeiro aparelho, a tela tenta ligar a bandeja (no smoke não há bandeja, mas a decisão fica guardada).
  check("ao parear, a tela tentou ligar a bandeja uma vez", (await pc.js(`localStorage.getItem("runas-codex:bandeja-ao-parear")`)) === "true")
  // O cartão “Em segundo plano” em Configurações › Sincronização (o texto: a janela escondida não desenha para capturar).
  result.info.cartao = await pc.js(`[...document.querySelectorAll("section.card")].find(item => item.textContent.includes("Em segundo plano")).innerText`)

  // Chrome: a desaceleração forte começa 5 min depois de a página ficar escondida.
  const wait = Math.max(0, hiddenSince + minutes * 60_000 - Date.now())
  console.log(`Esperando ${Math.round(wait / 1000)} s com a janela do pc escondida…`)
  await sleep(wait)
  mark("espera")

  const fromPhone = note("Do celular", "Escrita no celular com o PC na bandeja.")
  let at = Date.now()
  await write(roots.celular, "Bandeja/Do celular.md", fromPhone)
  await waitFor("a nota do celular chega ao pc escondido", async () => (await read(roots.pc, "Bandeja/Do celular.md")) === fromPhone, 180_000, 500).then(() => check("o pc escondido responde ao par: a nota do celular chega", true), () => check("o pc escondido responde ao par: a nota do celular chega", false))
  result.info.celularParaPc = Date.now() - at
  mark("celular → pc")

  const fromPc = note("Do PC", "Escrita no PC, por outro editor, com a janela fechada.")
  at = Date.now()
  await write(roots.pc, "Bandeja/Do PC.md", fromPc)
  await waitFor("a nota do pc escondido chega ao celular", async () => (await read(roots.celular, "Bandeja/Do PC.md")) === fromPc, 180_000, 500).then(() => check("o pc escondido manda o que mudou no cofre dele", true), () => check("o pc escondido manda o que mudou no cofre dele", false))
  result.info.pcParaCelular = Date.now() - at
  mark("pc → celular")

  check("a janela do pc continuou escondida", (await pc.js("document.visibilityState")) === "hidden")
  const peers = await Promise.all([pc.status(), celular.status()])
  check("nenhuma rodada com erro", peers.every(status => status.peers[0].error === null), peers.map(status => status.peers[0]))
  check("sem exceções nas janelas", pc.errors.length === 0 && celular.errors.length === 0, { pc: pc.errors, celular: celular.errors })
} catch (error) {
  check("roteiro sem exceção", false, String(error?.stack ?? error))
} finally {
  for (const app of Object.values(apps)) result.info[`saída-${app.name}`] = await app.close().catch(error => String(error))
  result.timings.total = Date.now() - started
  await writeFile(join(output, "bandeja.json"), JSON.stringify(result, null, 2))
  await rm(work, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 })
}
const failures = failed()
console.log(JSON.stringify({ timings: result.timings, info: { celularParaPc: result.info.celularParaPc, pcParaCelular: result.info.pcParaCelular } }))
if (failures.length) { console.error(`\n${failures.length} conferência(s) falharam: ${failures.join("; ")}`); process.exit(1) }
console.log("\nO pc com a janela escondida sincronizou nos dois sentidos.")
process.exit(0)
