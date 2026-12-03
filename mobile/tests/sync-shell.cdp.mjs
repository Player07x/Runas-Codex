// Casca da sincronização no emulador (1.10, U127, ADR 0040): um par em Node, com o fio combinado com o desktop
// (TLS 1.3 mútuo, impressão digital fixada, JSON, Range), conversa com o plugin RunasSync de verdade: chave no
// AndroidKeyStore, TLS do Conscrypt, download retomado e publicado no cofre, mesas na lixeira, servidor, serviço em
// primeiro plano e o link `runas://parear`. Não testa o núcleo (coberto pelos testes do app), só a casca.
// Uso: node mobile/tests/sync-shell.cdp.mjs <endpoint devtools> <pasta de saída>
// O app precisa estar aberto com um cofre gravável (extras `runasVault` e `runasWritable` do APK de depuração).
import { connectDevtools, sleep } from './devtools-client.mjs'
import https from 'node:https'
import { createHash, X509Certificate } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const endpoint = process.argv[2] ?? 'http://127.0.0.1:9224'
const output = process.argv[3] ?? '/tmp/runas-android-sync'
await mkdir(output, { recursive: true })
const adb = (...args) => execFileSync('adb', args, { timeout: 60000 }).toString()
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const result = { checks: {}, info: {}, errors: [] }
const check = (name, ok, detail) => { result.checks[name] = ok ? true : { ok: false, detail }; console.log(`${ok ? 'OK' : 'FALHOU'}: ${name}${ok || detail === undefined ? '' : ' — ' + JSON.stringify(detail)}`) }
const fails = async promise => { try { await promise; return null } catch (error) { return String(error?.message ?? error) } }

// O par: certificado EC P-256 autoassinado, como o do desktop.
const keyPath = join(output, 'par-key.pem'), certPath = join(output, 'par-cert.pem')
execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-sha256', '-nodes', '-keyout', keyPath, '-out', certPath, '-days', '2', '-subj', '/CN=Par de teste do CI'], { stdio: 'ignore' })
const key = await readFile(keyPath), cert = await readFile(certPath)
const peerId = sha256(new X509Certificate(cert).raw)

const page = await connectDevtools(endpoint, target => target.url?.startsWith('https://localhost'))
const invoke = (method, options = {}) => page.run(`window.Capacitor.Plugins.RunasSync[${JSON.stringify(method)}](${JSON.stringify(options)})`)
const vault = (method, options = {}) => page.run(`window.Capacitor.Plugins.RunasVault[${JSON.stringify(method)}](${JSON.stringify(options)})`)

try {
  await page.until('window.Capacitor?.Plugins?.RunasSync && window.Capacitor?.Plugins?.RunasVault')
  let opened = null
  for (let n = 0; n < 120 && !opened?.vault?.path; n++) { opened = await vault('current').catch(() => null); if (!opened?.vault?.path) await sleep(250) }
  check('cofre de teste aberto e gravável', opened?.vault?.path && opened.vault.readOnly === false, opened)

  // ---------- Identidade e estado ----------
  const me = await invoke('identity')
  check('identidade: id é o SHA-256 do certificado do AndroidKeyStore', /^[0-9a-f]{64}$/.test(me.device) && me.platform === 'android' && me.name.length > 0, me)
  check('identidade: a mesma chave na segunda vez', (await invoke('identity')).device === me.device)
  await invoke('saveState', { scope: 'device', name: 'teste-ci', text: '{"aparelho":1}' })
  await invoke('saveState', { scope: 'vault', name: 'teste-ci', text: '{"cofre":2}' })
  check('estado: aparelho e cofre guardados à parte', (await invoke('loadState', { scope: 'device', name: 'teste-ci' })).text === '{"aparelho":1}' && (await invoke('loadState', { scope: 'vault', name: 'teste-ci' })).text === '{"cofre":2}')

  // ---------- O app como cliente: o par em Node escuta no host (10.0.2.2 no emulador) ----------
  const note = Buffer.from('# Baixada do par\n\n' + 'Uma linha que veio do desktop.\n'.repeat(12000))
  const noteHash = sha256(note)
  const world = Buffer.from('{"nome":"Mesa do CI"}')
  const worldHash = sha256(world)
  const served = { peers: new Set(), ranges: [] }
  let cutNext = true
  const peer = https.createServer({ key, cert, requestCert: true, rejectUnauthorized: false, minVersion: 'TLSv1.3' }, (req, res) => {
    served.peers.add(sha256(req.socket.getPeerCertificate(true).raw))
    const url = new URL(req.url, 'https://par')
    if (url.pathname === `/sync/v1/file/${noteHash}`) {
      const range = req.headers.range ?? null
      served.ranges.push(range)
      const start = range ? Number(/^bytes=(\d+)-$/.exec(range)?.[1] ?? 0) : 0
      if (cutNext) {
        // A primeira resposta cai no meio: o app precisa retomar com Range.
        cutNext = false
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': note.length })
        res.write(note.subarray(0, 100000), () => setTimeout(() => req.socket.destroy(), 100))
        return
      }
      if (range) { res.writeHead(206, { 'content-range': `bytes ${start}-${note.length - 1}/${note.length}`, 'content-length': note.length - start }); res.end(note.subarray(start)); return }
      res.writeHead(200, { 'content-length': note.length }); res.end(note); return
    }
    if (url.pathname === `/sync/v1/file/${worldHash}`) { res.writeHead(200, { 'content-length': world.length }); res.end(world); return }
    if (url.pathname.startsWith('/sync/v1/file/')) { res.writeHead(409, { 'content-type': 'application/json' }); res.end('{"error":"changed","protocol":1}'); return }
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ peer: sha256(req.socket.getPeerCertificate(true).raw), path: url.pathname, query: Object.fromEntries(url.searchParams), body: body ? JSON.parse(body) : null })) })
  })
  await new Promise(resolve => peer.listen(0, '127.0.0.1', resolve))
  const address = `10.0.2.2:${peer.address().port}`
  const folder = '0123456789abcdef0123456789abcdef'

  const hello = await invoke('request', { device: peerId, address, method: 'POST', path: '/sync/v1/hello', query: { folder, path: 'Notas/Café +1.md' }, body: JSON.stringify({ nome: 'Celular ç' }) })
  const echoed = JSON.parse(hello.body)
  check('cliente: TLS 1.3 mútuo com o par e o certificado do app chega', hello.status === 200 && echoed.peer === me.device, echoed)
  check('cliente: query e corpo chegam iguais', echoed.query.path === 'Notas/Café +1.md' && echoed.body?.nome === 'Celular ç', echoed)
  const pinned = await fails(invoke('request', { device: 'f'.repeat(64), address, method: 'GET', path: '/sync/v1/pair/status', query: {} }))
  check('cliente: recusa o par cujo certificado não confere', pinned !== null, pinned)
  const outside = await fails(invoke('request', { device: peerId, address: '8.8.8.8:30210', method: 'GET', path: '/sync/v1/pair/status', query: {} }))
  check('cliente: não sai da rede local nem da VPN', outside !== null && /rede local/.test(outside), outside)

  const notePath = 'Notas/Sincronização CI/baixada.md'
  const download = (target, expected, hash = noteHash, size = note.length, path = target) => invoke('download', { device: peerId, address, method: 'GET', path: `/sync/v1/file/${hash}`, query: { folder, path }, file: { path, hash, size }, target, expected })
  const stat = await download(notePath, null)
  check('download: retoma com Range depois de a conexão cair', served.ranges[0] === null && /^bytes=[1-9]\d*-$/.test(served.ranges[1] ?? ''), served.ranges)
  const text = (await vault('read', { paths: [notePath] })).texts[notePath]
  check('download: conferido e publicado no cofre', stat.size === note.length && text === note.toString(), { stat, length: text?.length })
  const services = adb('shell', 'dumpsys', 'activity', 'services', 'dev.runas.codex')
  check('serviço em primeiro plano durante a rodada', /SyncRoundService/.test(services) && /isForeground=true/.test(services), services.slice(0, 2000))
  const stale = await fails(download(notePath, { size: stat.size, mtime: stat.mtime - 1000 }))
  check('download: recusa publicar se o arquivo mudou neste aparelho', stale !== null && (await vault('read', { paths: [notePath] })).texts[notePath] === note.toString(), stale)
  const changed = await fails(invoke('download', { device: peerId, address, method: 'GET', path: `/sync/v1/file/${'e'.repeat(64)}`, query: { folder, path: 'Notas/x.md' }, file: { path: 'Notas/x.md', hash: 'e'.repeat(64), size: 3 }, target: 'Notas/x.md', expected: null }))
  check('download: erro do par chega com o status para o núcleo traduzir', changed !== null, changed)

  const hashes = (await invoke('hash', { paths: [notePath, 'Notas/não existe.md'] })).hashes
  check('SHA-256 em lote: confere e pula o que não existe', hashes[notePath] === noteHash && !('Notas/não existe.md' in hashes), hashes)
  const copied = await invoke('copy', { from: notePath, to: 'Notas/Sincronização CI/cópia.md', hash: noteHash, expectedFrom: { size: stat.size, mtime: stat.mtime }, expected: null })
  check('cópia: confere origem e hash e publica', copied.size === note.length, copied)

  // ---------- Mesas: publicar, lixeira com versão e guarda direta na .trash ----------
  const worldPath = '.runas/mesas/sync-ci/mesa.json'
  const worldStat = await download(worldPath, null, worldHash, world.length)
  let listed = (await invoke('list')).entries
  check('mesas: publicadas na área confinada e listadas', listed.some(entry => entry.path === worldPath && entry.size === world.length), listed.filter(entry => entry.path.startsWith('.runas')))
  const trashBefore = (await vault('listTrash')).entries.length
  check('mesas: lixeira recusa versão diferente', (await fails(invoke('trash', { path: worldPath, expected: { size: worldStat.size + 1, mtime: worldStat.mtime } }))) !== null)
  await invoke('trash', { path: worldPath, expected: { size: worldStat.size, mtime: worldStat.mtime } })
  listed = (await invoke('list')).entries
  const trash = (await vault('listTrash')).entries
  check('mesas: vão para a .trash do cofre', !listed.some(entry => entry.path === worldPath) && trash.length === trashBefore + 1 && trash.some(entry => /^\.trash\/mesa( \d+)?\.json$/.test(entry.path)), trash.slice(0, 5))
  await invoke('keep', { device: peerId, address, method: 'GET', path: `/sync/v1/file/${worldHash}`, query: { folder, path: '.runas/mesas/sync-ci/cenas/perdeu.json' }, file: { path: '.runas/mesas/sync-ci/cenas/perdeu.json', hash: worldHash, size: world.length } })
  check('mesas: versão que perdeu vai direto para a .trash', (await vault('listTrash')).entries.some(entry => /^\.trash\/perdeu( \d+)?\.json$/.test(entry.path)))
  check('o par só viu o certificado deste aparelho', served.peers.size === 1 && served.peers.has(me.device), [...served.peers])
  peer.close()

  // O serviço para sozinho pouco depois do último trabalho.
  let stopped = false
  for (let n = 0; n < 40 && !stopped; n++) { await sleep(1000); stopped = !/SyncRoundService/.test(adb('shell', 'dumpsys', 'activity', 'services', 'dev.runas.codex')) }
  check('serviço em primeiro plano para depois da rodada', stopped)

  // ---------- O app como servidor: o par conecta pelo adb forward (chega como loopback) ----------
  await page.run(`(async () => {
    const sync = window.Capacitor.Plugins.RunasSync
    window.__syncCi = []
    const { entries } = await sync.list()
    window.__syncCiHandle = await sync.addListener('request', async event => {
      window.__syncCi.push({ path: event.path, peer: event.peer, address: event.address, query: event.query, body: event.body })
      if (event.path.startsWith('/sync/v1/file/')) {
        const entry = entries.find(item => item.path === event.query.path)
        return sync.respond({ id: event.id, file: { path: event.query.path, size: entry.size, mtime: entry.mtime + (event.query.stale ? 5 : 0) } })
      }
      return sync.respond({ id: event.id, status: 200, body: JSON.stringify({ ok: true, peer: event.peer }) })
    })
  })()`)
  const { port } = await invoke('listen')
  check('servidor: escuta na 30210 ou na seguinte', port >= 30210 && port < 30230, port)
  adb('forward', 'tcp:39210', `tcp:${port}`)
  const ask = (method, path, { body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const req = https.request({ host: '127.0.0.1', port: 39210, method, path, key, cert, minVersion: 'TLSv1.3', rejectUnauthorized: false, agent: false, headers: { ...headers, ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}) } }, res => {
      // A fixação no Node é conferida à mão: com autoassinado, o checkServerIdentity não roda.
      const server = sha256(res.socket.getPeerCertificate(true).raw)
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), server, protocol: res.socket.getProtocol() }))
    })
    req.on('error', reject)
    req.setTimeout(30000, () => req.destroy(new Error('sem resposta')))
    if (body) req.write(body)
    req.end()
  })
  const helloBack = await ask('POST', '/sync/v1/hello', { body: JSON.stringify({ nome: 'Desktop' }) })
  const seen = await page.run('window.__syncCi')
  check('servidor: TLS 1.3 com o certificado do AndroidKeyStore', helloBack.status === 200 && helloBack.server === me.device && helloBack.protocol === 'TLSv1.3', { status: helloBack.status, server: helloBack.server, protocol: helloBack.protocol })
  check('servidor: o núcleo recebe o id do par e o corpo', seen[0]?.peer === peerId && seen[0]?.body === JSON.stringify({ nome: 'Desktop' }) && /^(127\.0\.0\.1|::1)$/.test(seen[0]?.address), seen[0])
  const query = new URLSearchParams({ folder, path: notePath })
  const ranged = await ask('GET', `/sync/v1/file/${noteHash}?${query}`, { headers: { range: 'bytes=10-' } })
  check('servidor: serve o arquivo do cofre com Range', ranged.status === 206 && ranged.headers['content-range'] === `bytes 10-${note.length - 1}/${note.length}` && ranged.body.equals(note.subarray(10)), { status: ranged.status, range: ranged.headers['content-range'], length: ranged.body.length })
  query.set('stale', '1')
  const staleServe = await ask('GET', `/sync/v1/file/${noteHash}?${query}`)
  check('servidor: arquivo que mudou no disco vira 409', staleServe.status === 409 && staleServe.body.toString().includes('"changed"'), { status: staleServe.status, body: staleServe.body.toString() })

  // ---------- Farol: no emulador não há outro aparelho; registra se o próprio broadcast voltou ----------
  await page.run(`(async () => { window.__syncBeacons = []; window.__syncBeaconHandle = await window.Capacitor.Plugins.RunasSync.addListener('beacon', event => window.__syncBeacons.push(event)) })()`)
  await invoke('watchBeacons', { on: true })
  await invoke('announce', { message: JSON.stringify({ runas: 'sync', ci: true }) })
  await sleep(3000)
  result.info.beacons = await page.run('window.__syncBeacons')
  await invoke('announce', { message: null })
  await invoke('watchBeacons', { on: false })
  result.info.addresses = (await invoke('addresses')).addresses
  check('endereços do aparelho só da rede local', result.info.addresses.length > 0 && result.info.addresses.every(host => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.|f[cd])/.test(host)), result.info.addresses)

  await invoke('close')
  check('fechar: o servidor para de atender', (await fails(ask('GET', '/sync/v1/pair/status'))) !== null)
  await page.run('window.__syncCiHandle.remove(); window.__syncBeaconHandle.remove()')
  adb('forward', '--remove', 'tcp:39210')

  // ---------- Link de pareamento: o QR lido pela câmera do sistema ----------
  await page.run(`window.__syncLinks = []; window.addEventListener('runas-codex:parear', event => window.__syncLinks.push(event.detail))`)
  adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', "'runas://parear?teste=ci&n=1'", 'dev.runas.codex')
  let links = []
  for (let n = 0; n < 80 && !links.length; n++) { await sleep(250); links = await page.run('window.__syncLinks') }
  check('link runas://parear chega à janela como runas-codex:parear', links.length === 1 && links[0] === 'runas://parear?teste=ci&n=1', links)
} catch (error) {
  check('casca da sincronização sem exceção', false, String(error?.stack ?? error))
} finally {
  result.errors = page.errors
  await writeFile(join(output, 'sync-shell.json'), JSON.stringify(result, null, 2))
  page.close()
}
const failed = Object.entries(result.checks).filter(([, value]) => value !== true)
if (failed.length) { console.error(`\n${failed.length} conferência(s) da sincronização falharam.`); process.exit(1) }
console.log('\nCasca da sincronização conferida no emulador.')
process.exit(0)
