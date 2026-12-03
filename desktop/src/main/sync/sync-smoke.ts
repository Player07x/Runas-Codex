import type { BrowserWindow } from "electron"
import type { DesktopSync } from "./desktop-sync"

/**
 * 1.10 (U126) no `--smoke`: a casca da sincronização de verdade, pela ponte da janela. Identidade estável, estado fora
 * do cofre, servidor TLS no loopback respondendo ao próprio aparelho, recusa do certificado que não é o fixado (sem o
 * pedido chegar ao servidor) e, com `--write`, um arquivo servido, baixado para o `.parcial`, conferido e publicado no
 * cofre temporário (e recusado quando o SHA-256 não bate ou o destino já existe). Por fim, o link `runas://parear`
 * chegando à janela como o evento que a tela de sincronização escuta.
 */
export async function checkSync(window: BrowserWindow, sync: DesktopSync): Promise<Record<string, unknown>> {
  const checks = (await window.webContents.executeJavaScript(String.raw`(async () => {
    const api = window.runasCodex, sync = api.sync, checks = {}
    if (!sync) return { error: "sem a ponte da sincronização" }
    try {
      const me = await sync.identity()
      checks.identity = /^[0-9a-f]{64}$/.test(me.device) && typeof me.name === "string" && me.name.length > 0
      checks.stable = (await sync.identity()).device === me.device
      const session = await sync.forVault()
      await sync.saveState(session, "vault", "smoke", '{"ok":true}')
      checks.state = (await sync.loadState(session, "vault", "smoke")) === '{"ok":true}'
      const vault = await api.vault.current()
      const files = await sync.list(session)
      const note = files.find(file => file.path.endsWith(".md") && !file.path.split("/").some(part => part.startsWith(".")))
      const hashes = note ? await sync.hash(session, [note.path]) : {}
      checks.hash = !note || /^[0-9a-f]{64}$/.test(hashes[note.path] || "")
      const seen = []
      const stop = sync.serve(async (from, request) => {
        seen.push(request.path)
        if (request.path.startsWith("/sync/v1/file/")) return { status: 200, file: { path: note.path, hash: hashes[note.path], size: note.size, mtime: note.mtime } }
        return { status: 200, body: { peer: request.peer, session: from, address: request.address } }
      })
      try {
        const { port } = await sync.listen(session)
        const address = "127.0.0.1:" + port
        const status = { method: "GET", path: "/sync/v1/pair/status" }
        const reply = await sync.request({ device: me.device, address }, status)
        checks.loopback = reply.status === 200 && reply.body.peer === me.device && reply.body.session === session && reply.body.address === "127.0.0.1"
        const refused = await sync.request({ device: "0".repeat(64), address }, status).then(() => "aceitou", error => error.message)
        checks.pinned = refused.includes("não confere") && seen.length === 1
        if (note && !vault.readOnly) {
          const hash = hashes[note.path], folder = "0".repeat(32)
          const remote = h => ({ device: me.device, address, request: { method: "GET", path: "/sync/v1/file/" + h, query: { folder, path: note.path } }, path: note.path, hash: h, size: note.size })
          const target = "Sincronizacao smoke/" + note.path.split("/").pop()
          const stat = await sync.download(session, remote(hash), target, null)
          const texts = await api.vault.read([note.path, target])
          checks.download = stat.size === note.size && texts[target] === texts[note.path]
          checks.exists = (await sync.download(session, remote(hash), target, null).then(() => "gravou", error => error.message)).includes("Já existe")
          const other = "Sincronizacao smoke/outro.md"
          checks.badHash = (await sync.download(session, remote("f".repeat(64)), other, null).then(() => "gravou", error => error.message)).includes("mudou no outro aparelho")
            && !(await api.vault.list()).some(entry => entry.path === other)
        }
      } finally {
        stop()
        await sync.close(session)
      }
    } catch (error) {
      checks.error = error.message
    }
    return checks
  })()`)) as Record<string, unknown>

  const link = `runas://parear?d=${"a".repeat(64)}&n=Smoke&t=${"b".repeat(32)}&a=127.0.0.1%3A30210`
  // O `; null` no fim importa: sem ele o executeJavaScript espera a própria promessa, que só resolve depois do link.
  await window.webContents.executeJavaScript(`window.__runasParear = new Promise(resolve => window.addEventListener("runas-codex:parear", event => resolve(event.detail), { once: true })); null`)
  sync.deliverLink(link)
  checks.link = (await window.webContents.executeJavaScript(`Promise.race([window.__runasParear, new Promise(resolve => setTimeout(() => resolve(null), 3000))])`)) === link
  checks.ok = !checks.error && Object.entries(checks).every(([key, value]) => key === "error" || value === true)
  return checks
}
