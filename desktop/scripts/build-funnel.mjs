// Compila o `runas-funnel` (Tailscale Funnel embutido, desktop/funnel) para o sistema pedido e o põe em
// resources/funnel, que o electron-builder copia para os recursos do app. Precisa do Go da versão do go.mod.
// Uso: node scripts/build-funnel.mjs [linux|windows]   (sem argumento: o sistema atual)
import { spawnSync } from "node:child_process"
import { mkdirSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..")
const goos = process.argv[2] ?? (process.platform === "win32" ? "windows" : process.platform)
if (!["linux", "windows", "darwin"].includes(goos)) throw new Error(`Sistema desconhecido: ${goos}`)
const output = join(desktop, "resources", "funnel")
rmSync(output, { recursive: true, force: true })
mkdirSync(output, { recursive: true })
const name = goos === "windows" ? "runas-funnel.exe" : "runas-funnel"
const result = spawnSync("go", ["build", "-trimpath", "-ldflags=-s -w", "-o", join(output, name), "."], {
  cwd: join(desktop, "funnel"),
  stdio: "inherit",
  env: { ...process.env, CGO_ENABLED: "0", GOOS: goos, GOARCH: "amd64", GOFLAGS: "-buildvcs=false" },
})
if (result.error) throw new Error(`Não deu para rodar o Go (${result.error.message}). Instale o Go da versão em desktop/funnel/go.mod.`)
if (result.status !== 0) process.exit(result.status ?? 1)
console.log(`runas-funnel para ${goos} em ${join(output, name)}`)
