import type { BrowserWindow } from "electron"

/**
 * Runas-Tome (ADR 0041) pela tela real, no cofre temporário do `--smoke --write`: abre um capítulo do livro de exemplo
 * na rota `/tome`, digita, salva e confere o par no cofre (o `.md` com a propriedade `tome` e o auxiliar em
 * `.runas/tome/<id>.json`, lido pela ponte nova). Depois abre de novo e confere que o texto voltou.
 */
export async function checkTome(window: BrowserWindow): Promise<Record<string, unknown>> {
  const chapter = "Livros/Guia de Valdris/O Condado.md"
  const typed = "Linha escrita pelo smoke do Tome. "
  const run = <T>(script: string) => window.webContents.executeJavaScript(script) as Promise<T>
  const helpers = String.raw`
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
    const until = async (test, what) => { for (let i=0;i<200;i++) { const value=test(); if(value)return value; await wait(100) } throw Error("O Tome não respondeu: " + what) }
    const editor = () => document.querySelector(".runas-tome .ProseMirror[contenteditable=true]")`
  const checks: Record<string, boolean> = {}
  try {
    // Abre o capítulo e põe o cursor no editor; o texto entra pelo teclado do Electron, como uma pessoa digitando.
    checks.opened = await run<boolean>(`(async () => {${helpers}
      location.hash = ${JSON.stringify("/tome/" + encodeURIComponent(chapter))}
      const field = await until(editor, "editor")
      field.focus()
      return document.querySelector("h1")?.textContent === "O Condado"
    })()`)
    window.webContents.insertText(typed)
    const saved = await run<{ md: string; aux: { text: string } | null; status: string; path: string | null }>(`(async () => {${helpers}
      const api = window.runasCodex
      const save = await until(() => [...document.querySelectorAll(".runas-tome button")].find(el => el.textContent.trim() === "Salvar" && !el.disabled), "Salvar")
      save.click()
      const tome = () => document.querySelector(".runas-tome")?.textContent ?? ""
      const status = await until(() => tome().includes("Documento salvo.") ? "salvo" : tome().includes("Não foi possível salvar") ? "erro: " + (document.querySelector(".toast-message")?.textContent ?? "sem aviso") : "", "Documento salvo").catch(() => "sem resposta: " + document.querySelector(".runas-tome .tome-controles")?.textContent + " | " + (document.querySelector(".toast-message")?.textContent ?? "sem aviso"))
      const md = (await api.vault.read([${JSON.stringify(chapter)}]))[${JSON.stringify(chapter)}]
      const id = /^tome:\\s*"?([A-Za-z0-9_-]+)"?\\s*$/m.exec(md)?.[1]
      const path = id ? ".runas/tome/" + id + ".json" : null
      return { md, aux: path ? await api.vault.readTomeAux(path) : null, status, path }
    })()`)
    if (saved.status !== "salvo") throw new Error(saved.status)
    checks.savedMd = saved.md.includes(typed.trim()) && saved.path !== null
    checks.savedAux = Boolean(saved.aux && saved.aux.text.length > 0 && JSON.parse(saved.aux.text))
    // Volta a Livros e abre o capítulo de novo no Tome: o par salvo abre com o texto digitado.
    checks.reopened = await run<boolean>(`(async () => {${helpers}
      location.hash = "/livros"
      await until(() => !document.querySelector(".runas-tome"), "saída do Tome")
      location.hash = ${JSON.stringify("/tome/" + encodeURIComponent(chapter))}
      const field = await until(editor, "editor de novo")
      return await until(() => document.querySelector(".runas-tome")?.textContent.includes(${JSON.stringify(typed.trim())}), "texto salvo") === true
    })()`)
    const ok = Object.values(checks).every(Boolean)
    // Se falhar, o começo do capítulo de exemplo (o cofre do smoke, sem texto privado) ajuda a ver o que saiu.
    return { ok, checks, auxPath: saved.path, ...(ok ? {} : { md: saved.md.slice(0, 400) }) }
  } catch (error) {
    return { ok: false, checks, error: error instanceof Error ? error.message : String(error) }
  }
}
