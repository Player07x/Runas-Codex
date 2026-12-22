// Harness dos testes de ponta a ponta da sincronização (1.10, U131, ADR 0040). Não faz parte do app publicado.
//
// Cada aparelho é o app de verdade no `--smoke` (rede só local, sem a trava de cópia única, janela escondida), com o
// cofre e o perfil dele (`--user-data-dir`: certificado, pares e índice ficam separados) e aberto por `--hold` depois do
// smoke de leitura. O roteiro dirige a janela pelo DevTools como uma pessoa: abre as telas e clica nos botões; o estado
// é lido do `SyncService` que a própria tela usa (pelo provedor do React), sem nada exposto no app só para o teste.
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createServer } from "node:net"
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import electron from "electron"
import { connectDevtools, sleep } from "../../../mobile/tests/devtools-client.mjs"

export { sleep }
export const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
export const ciNoSandbox = process.argv.includes("--ci-no-sandbox")
if (ciNoSandbox && (process.env.GITHUB_ACTIONS !== "true" || process.platform !== "linux")) throw Error("--ci-no-sandbox é exclusivo do runner Linux do GitHub Actions.")

export const sha256 = bytes => createHash("sha256").update(bytes).digest("hex")

/** Conferências no estilo dos testes do Android: cada uma vira uma linha e o resultado vai para o JSON da saída. */
export function checker() {
  const result = { checks: {}, info: {}, timings: {} }
  const check = (name, ok, detail) => {
    result.checks[name] = ok ? true : { ok: false, detail }
    console.log(`${ok ? "OK" : "FALHOU"}: ${name}${ok || detail === undefined ? "" : " — " + JSON.stringify(detail).slice(0, 4000)}`)
    return ok
  }
  const failed = () => Object.entries(result.checks).filter(([, value]) => value !== true).map(([name]) => name)
  return { result, check, failed }
}

/** Espera algo acontecer; ao estourar, a mensagem diz o quê e o último valor visto. */
export async function waitFor(what, probe, ms = 60_000, every = 250) {
  const started = Date.now()
  let last
  for (;;) {
    last = await probe()
    if (last) return last
    if (Date.now() - started > ms) throw new Error(`Não aconteceu em ${Math.round(ms / 1000)} s: ${what}`)
    await sleep(every)
  }
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)) })
  })
}

/** O resultado do smoke (JSON de várias linhas que termina em `updateChecks`). */
function smokeResult(log) {
  const end = log.lastIndexOf('"updateChecks"')
  if (end < 0) return null
  const close = log.indexOf("\n}", end)
  const open = log.lastIndexOf("\n{\n", end)
  if (close < 0 || open < 0) return null
  try { return JSON.parse(log.slice(open + 1, close + 2)) } catch { return null }
}

// Roda dentro da janela antes de cada expressão: acha os valores dos provedores do React a partir da raiz atual.
const INSTALL = String.raw`if (!window.__e2e) {
  const current = () => {
    const container = document.getElementById("root")
    const key = container && Object.keys(container).find(name => name.startsWith("__reactContainer$"))
    return key ? container[key].stateNode.current : null
  }
  const find = test => {
    const stack = [current()]
    while (stack.length) {
      const fiber = stack.pop()
      if (!fiber) continue
      const value = fiber.memoizedProps && fiber.memoizedProps.value
      if (value && typeof value === "object" && test(value)) return value
      if (fiber.sibling) stack.push(fiber.sibling)
      if (fiber.child) stack.push(fiber.child)
    }
    return null
  }
  const text = node => ((node && node.textContent) || "").replace(/\s+/g, " ").trim()
  const e2e = {
    sync: () => find(value => typeof value.pairLink === "function" && "service" in value),
    vault: () => find(value => typeof value.trash === "function" && typeof value.rename === "function" && "info" in value),
    service: () => { const sync = e2e.sync(); return sync ? sync.service : null },
    status: () => { const service = e2e.service(); return service ? service.status() : null },
    text,
    dialog: () => [...document.querySelectorAll("[role=dialog]")].pop() || null,
    button: (label, scope) => [...(scope || document).querySelectorAll("button")].find(button => button.getAttribute("aria-label") === label || text(button) === label || text(button).includes(label)) || null,
  }
  window.__e2e = e2e
}`

/** Envolve uma página do DevTools (Electron ou WebView do Android) com as ações do roteiro. */
export function driver(page, name) {
  const js = expression => page.run(`(() => { ${INSTALL}; const e2e = window.__e2e; return (${expression}) })()`)
  const status = () => js("e2e.status()")
  const self = {
    name,
    page,
    js,
    status,
    errors: page.errors,
    /** Espera uma condição na janela (expressão com `e2e` à mão). */
    // Um elemento da página não volta pelo DevTools: vira `true`.
    until: (what, expression, ms) => waitFor(`${name}: ${what}`, () => js(`(() => { const value = (${expression}); return value instanceof Node ? true : value })()`).catch(() => null), ms),
    /** Clica num botão pelo texto ou `aria-label` (dentro da janela aberta, com `inDialog`), esperando ele habilitar. */
    async click(label, { inDialog = false, ms = 30_000 } = {}) {
      const find = `e2e.button(${JSON.stringify(label)}, ${inDialog ? "e2e.dialog()" : "document"})`
      await self.until(`botão “${label}” habilitado`, `(${find}) && !(${find}).disabled`, ms)
      await js(`(${find}).click(), true`)
    },
    /** Configurações › Sincronização com o serviço aberto. */
    async openSettings() {
      await js(`location.hash = "#/config/sincronizacao", true`)
      await self.until("Configurações › Sincronização aberta", `e2e.status() && e2e.button("Adicionar aparelho")`, 60_000)
    },
    /** Espera as rodadas, os avisos e as esperas curtas do serviço terminarem (`SyncService.idle`), com a primeira rodada feita. */
    async idle(ms = 120_000) {
      return self.until("rodadas paradas", `(async () => { const service = e2e.service(); if (!service) return false; const quiet = await Promise.race([service.idle().then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 10000))]); const s = service.status(); return quiet && s.peers.length > 0 && s.peers.every(p => !p.syncing && p.lastSync !== null) && s })()`, ms)
    },
  }
  return self
}

/**
 * Abre um desktop: o app de verdade no `--smoke` de leitura com perfil e cofre próprios, aberto depois por `--hold`.
 * Devolve quando o smoke terminou (e conferiu a casca da sincronização) e o DevTools está ligado.
 */
export async function launchDesktop({ name, vault, profile, log: logFile, hold = 600, env = {}, args: extra = [] }) {
  const port = await freePort()
  const args = [".", "--smoke", `--vault=${vault}`, `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, `--hold=${hold}`, ...extra, ...(ciNoSandbox ? ["--no-sandbox"] : [])]
  const child = spawn(electron, args, { cwd: desktopDir, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] })
  let log = ""
  const collect = data => { log += data }
  child.stdout.on("data", collect)
  child.stderr.on("data", collect)
  let exit = null
  const exited = new Promise(resolve => child.once("exit", (code, signal) => { exit = { code, signal }; resolve(exit) }))
  const saveLog = async () => { if (logFile) await import("node:fs/promises").then(fs => fs.writeFile(logFile, log)) }
  let smoke
  try {
    smoke = await waitFor(`${name}: resultado do smoke`, () => {
      if (exit) throw new Error(`${name} saiu antes do fim do smoke (${JSON.stringify(exit)}):\n${log.slice(-4000)}`)
      return smokeResult(log)
    }, 300_000, 500)
  } catch (error) {
    child.kill()
    await saveLog()
    throw error
  }
  const page = await connectDevtools(`http://127.0.0.1:${port}`, target => target.url?.startsWith("file:"))
  const app = driver(page, name)
  return Object.assign(app, {
    smoke,
    child,
    log: () => log,
    saveLog,
    /** Libera a gravação no cofre (como Configurações › Cofre) e recarrega a janela, limpando o que o smoke abriu. */
    async prepare() {
      await page.run("window.runasCodex.vault.setWritable(true).then(info => !info.readOnly)")
      await page.run("location.reload(), true")
      await sleep(500)
      await app.until("janela recarregada com o cofre gravável", `document.readyState === "complete" && e2e.vault() && e2e.vault().info && e2e.vault().info.readOnly === false`, 60_000)
      await app.openSettings()
    },
    /** Fecha como a pessoa fecharia a janela; se o processo não sair, encerra. */
    async close() {
      if (exit) return exit
      await page.run("setTimeout(() => window.close(), 50), true").catch(() => undefined)
      page.close()
      const timer = setTimeout(() => child.kill(), 30_000)
      await exited
      clearTimeout(timer)
      await saveLog()
      return exit
    },
  })
}

/**
 * Pareia pelas telas como uma pessoa faria: “Adicionar aparelho” no anfitrião; o link do QR chega ao convidado por
 * `deliver` (o que a casca faz com o link lido pela câmera); os dois mostram o código e os dois confirmam.
 */
export async function pairByLink(host, guest, deliver) {
  await host.click("Adicionar aparelho")
  const link = await host.until("QR do pareamento", `(() => { const s = e2e.status(); return s && s.pairing && s.pairing.stage === "open" && document.querySelector("img.sync-qr") && s.pairing.link })()`)
  await deliver(link)
  const codes = await Promise.all([host, guest].map(app => app.until("código de 6 dígitos na tela", `(() => { const s = e2e.status(), box = document.querySelector("[role=dialog] .sync-code"); return s && s.pairing && s.pairing.stage === "comparing" && box && { screen: e2e.text(box), code: s.pairing.code } })()`, 90_000)))
  await guest.click("Os números são iguais", { inDialog: true })
  await host.click("Os números são iguais", { inDialog: true })
  await Promise.all([host, guest].map(app => app.until("pareado", `(() => { const s = e2e.status(); return s && s.pairing && s.pairing.stage === "paired" && s.peers.length === 1 && e2e.button("Ver a prévia", e2e.dialog()) })()`, 90_000)))
  return { link, codes }
}

/** No desktop, o link chega à janela como o `deliverLink` do processo principal o entrega: o evento `runas-codex:parear`. */
export const deliverToWindow = app => link => app.js(`window.dispatchEvent(new CustomEvent("runas-codex:parear", { detail: ${JSON.stringify(link)} })), true`)

/** “Ver a prévia” na janela do pareamento: os quatro números (chegam, vão, iguais, diferentes). */
export async function previewTiles(app, { inDialog = true } = {}) {
  await app.click("Ver a prévia", { inDialog })
  return app.until("prévia da primeira rodada", `(() => { const tiles = [...document.querySelectorAll("[role=dialog] .sync-tile strong")].map(e => Number(e.textContent.replace(/\\D/g, ""))); return tiles.length === 4 && { receive: tiles[0], send: tiles[1], equal: tiles[2], conflicts: tiles[3] } })()`, 300_000)
}

/** Caminhos que viajam (como o pacote `.runas`): nada oculto, fora as mesas. */
export const travels = path => path.startsWith(".runas/mesas/") || /^\.runas\/tome\/[A-Za-z0-9_-]+\.json$/.test(path) || !path.split("/").some(part => part.startsWith("."))

/** Os arquivos de uma pasta, com o SHA-256 de cada um. */
export async function snapshot(root, filter = () => true) {
  const files = new Map()
  const walk = async (dir, rel) => {
    let entries = []
    try { entries = await readdir(dir, { withFileTypes: true }) } catch (error) { if (error.code === "ENOENT") return; throw error }
    for (const entry of entries) {
      const path = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) await walk(join(dir, entry.name), path)
      else if (entry.isFile() && filter(path)) {
        // O app pode estar movendo o arquivo (para a .trash, numa rodada) entre a listagem e a leitura: quem espera torna a olhar.
        const bytes = await readFile(join(dir, entry.name)).catch(error => { if (error.code === "ENOENT") return null; throw error })
        if (bytes) files.set(path, sha256(bytes))
      }
    }
  }
  await walk(root, "")
  return files
}

/** O que difere entre dois cofres (só o que viaja); vazio quando convergiram. */
export async function difference(a, b) {
  const [left, right] = await Promise.all([snapshot(a, travels), snapshot(b, travels)])
  const diff = []
  for (const [path, hash] of left) if (right.get(path) !== hash) diff.push(right.has(path) ? `diferente: ${path}` : `só no primeiro: ${path}`)
  for (const path of right.keys()) if (!left.has(path)) diff.push(`só no segundo: ${path}`)
  return diff.sort()
}
