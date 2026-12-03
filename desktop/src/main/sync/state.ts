import { createHash, randomBytes } from "node:crypto"
import { mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { replaceFile } from "../replace-file"

/**
 * O que a sincronização guarda fora do cofre (U126, ADR 0040), em `userData/sincronizacao/`: os pares (por aparelho)
 * e a pasta e o índice (por cofre, numa pasta com o SHA-256 do caminho do cofre). Nada disso viaja nem aparece no
 * Obsidian.
 */

export type StateScope = "vault" | "device"
const NAME = /^[a-z0-9-]{1,32}$/
/** Um índice de 10 mil arquivos tem poucos MB; isto é só um teto contra engano. */
export const MAX_STATE = 64 * 1024 * 1024

/** A pasta de um cofre: o mesmo cofre aberto por outro caminho (atalho, maiúsculas no Windows) cai na mesma. */
export async function vaultKey(root: string, platform: NodeJS.Platform = process.platform): Promise<string> {
  let path = root
  try { path = await realpath(root) } catch { /* cofre sumiu: usa o caminho como veio */ }
  if (platform === "win32") path = path.toLowerCase()
  return createHash("sha256").update(path).digest("hex").slice(0, 32)
}

export class SyncStateStore {
  constructor(private readonly folder: string) {}

  private async file(scope: StateScope, name: string, root: string | null): Promise<string> {
    if (!NAME.test(name)) throw new Error("Nome de estado inválido.")
    if (scope === "device") return join(this.folder, "aparelho", `${name}.json`)
    if (!root) throw new Error("Nenhum cofre aberto.")
    return join(this.folder, "cofres", await vaultKey(root), `${name}.json`)
  }

  async load(scope: StateScope, name: string, root: string | null): Promise<string | null> {
    try {
      return await readFile(await this.file(scope, name, root), "utf8")
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
      throw error
    }
  }

  /** Grava num temporário e troca de uma vez: um índice pela metade não sobrevive a uma queda de energia. */
  async save(scope: StateScope, name: string, root: string | null, text: string): Promise<void> {
    if (text.length > MAX_STATE) throw new Error("Estado da sincronização grande demais.")
    const file = await this.file(scope, name, root)
    const folder = join(file, "..")
    await mkdir(folder, { recursive: true })
    const temp = join(folder, `.${name}.${randomBytes(4).toString("hex")}.tmp`)
    try {
      await writeFile(temp, text, { encoding: "utf8", mode: 0o600 })
      await replaceFile(temp, file)
    } catch (error) {
      await rm(temp, { force: true })
      throw error
    }
  }
}
