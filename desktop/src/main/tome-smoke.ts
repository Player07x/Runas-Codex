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

/** Os tamanhos das páginas de um PDF, em pontos, pela `/MediaBox` de cada página. */
export function pdfPageSizes(bytes: Buffer): string[] {
  const text = bytes.toString("latin1")
  return [...text.matchAll(/\/MediaBox\s*\[\s*([\d.\s-]+)\]/g)].map((m) => {
    const [, , w, h] = m[1]!.trim().split(/\s+/).map(Number)
    return `${Math.round(w ?? 0)}x${Math.round(h ?? 0)}`
  })
}

/**
 * PDF de um capítulo do Tome com folhas de tamanhos diferentes (ADR 0041, fase 5), pela tela real: em Livros, põe uma
 * quebra "Seção na próxima página" no segundo bloco do capítulo, deixa só essa seção em paisagem, salva e exporta o
 * PDF do capítulo. O PDF tem de ter as duas orientações, cada página no tamanho da sua folha.
 */
export async function checkTomePdf(window: BrowserWindow): Promise<Record<string, unknown>> {
  const book = "Livros/Guia de Valdris/Guia de Valdris.md"
  const run = <T>(script: string) => window.webContents.executeJavaScript(script) as Promise<T>
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  const helpers = String.raw`
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
    const until = async (test, what) => { for (let i=0;i<200;i++) { const value=test(); if(value)return value; await wait(100) } throw Error("O Tome não respondeu: " + what) }
    const editor = () => document.querySelector(".book-tome .runas-tome .ProseMirror[contenteditable=true]")
    const button = (text, root = document) => [...root.querySelectorAll("button")].find(b => b.textContent.trim() === text && !b.disabled)
    const item = text => [...document.querySelectorAll("[role=menuitem]")].find(m => m.textContent.startsWith(text) && !m.disabled && m.getAttribute("aria-disabled") !== "true")`
  // O Procurar comando não depende da largura da janela: numa janela pequena, os botões vão para Mais.
  const command = async (name: string) => {
    await run(`(async () => {${helpers}
      ;[...document.querySelectorAll(".book-tome button")].find(b => b.textContent.trim().startsWith("Procurar comando"))?.click()
      const field = await until(() => document.querySelector(".tome-procurar-janela input"), "Procurar comando")
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, ${JSON.stringify(name)})
      field.dispatchEvent(new Event("input", { bubbles: true }))
      ;(await until(() => [...document.querySelectorAll(".tome-procurar-janela [role=option]")].find(o => o.querySelector(".tome-procurar-nome")?.textContent === ${JSON.stringify(name)}), ${JSON.stringify(name)})).click()
      await wait(400)
    })()`)
  }
  const checks: Record<string, boolean> = {}
  // A janela do smoke fica escondida e sem foco. Assim o Tome não compõe as folhas, e o Procurar comando, ao devolver o
  // foco ao texto, faz o navegador pôr o cursor no começo do documento: a quebra de seção vai para o lugar errado e o
  // painel Página abre sem "Vale para". Aqui ela aparece com foco, como na mão de quem usa, e se esconde no fim.
  const shown = window.isVisible()
  if (!shown) window.show()
  window.focus()
  window.webContents.focus()
  try {
    checks.opened = await run<boolean>(`(async () => {${helpers}
      location.hash = ${JSON.stringify("/livros/" + encodeURIComponent(book))}
      await until(() => document.querySelector(".book-tome .tome-trilho button[aria-label='Abrir painel de capítulos']") || document.querySelector(".book-tree-name"), "Livros")
      if (!document.querySelector(".book-tree-name")) document.querySelector(".book-tome .tome-trilho button[aria-label='Abrir painel de capítulos']")?.click()
      ;(await until(() => [...document.querySelectorAll(".book-tree-name")].find(b => b.textContent.trim() === "O Condado"), "capítulo O Condado")).click()
      await until(() => document.querySelector(".tome-barra-titulo")?.textContent.endsWith("O Condado") && editor(), "O Condado no Tome")
      editor().focus()
      return true
    })()`)
    // Um clique de verdade no meio do primeiro parágrafo depois do título põe o cursor lá.
    const at = await run<{ x: number; y: number; text: string; middle: number } | { miss: string } | null>(`(async () => {${helpers}
      // A janela do smoke é estreita: o painel de capítulos fica por cima da página. Fecha antes de clicar.
      const panel = () => [...document.querySelectorAll(".book-tree-name")].some(n => n.getBoundingClientRect().width > 0)
      for (let i = 0; i < 3 && panel(); i++) {
        const close = document.querySelector(".book-tome button[aria-label='Fechar painel de capítulos']") || button("Painel de capítulos") || [...document.querySelectorAll(".book-tome button")].find(b => b.getAttribute("aria-label") === "Painel de capítulos")
        close?.click()
        await wait(400)
      }
      const block = [...editor().querySelectorAll("p")].find(p => !p.closest("aside, li, td, th, blockquote"))
      if (!block) return null
      block.scrollIntoView({ block: "center" })
      await wait(300)
      // O meio da primeira linha do texto (não da caixa do parágrafo: numa folha larga, o meio da caixa fica depois do
      // fim do texto, e a quebra no fim do parágrafo abre a seção num parágrafo vazio), e só se o ponto cair no editor
      // (numa janela pequena, o painel de capítulos cobre a borda da página).
      const range = document.createRange()
      range.selectNodeContents(block)
      const r = range.getClientRects()[0]
      if (!r) return null
      const point = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
      const hit = document.elementFromPoint(point.x, point.y)
      // O meio do parágrafo para a quebra: o começo da segunda frase, ou a metade do texto.
      const sentence = block.textContent.indexOf(". ")
      const middle = sentence > 0 && sentence + 2 < block.textContent.length ? sentence + 2 : Math.floor(block.textContent.length / 2)
      return editor().contains(hit) ? { ...point, text: block.textContent.slice(0, 30), middle } : { miss: [point.x, point.y, innerWidth, innerHeight, Math.round(r.width), hit?.tagName + "." + hit?.className, block.textContent.slice(0, 30)].join(" | ") }
    })()`)
    if (!at || "miss" in at) throw new Error("Sem parágrafo visível no editor para pôr a quebra de seção: " + (at && "miss" in at ? at.miss : "nenhum"))
    // O texto do parágrafo onde o cursor está e a posição dele no parágrafo (o Tome põe a seleção do navegador no lugar
    // do cursor).
    const caret = () => run<string>(`(() => {
      const s = getSelection(), n = s?.anchorNode
      const p = (n instanceof Element ? n : n?.parentElement)?.closest("p, h1, h2, h3, li")
      if (!p) return ""
      const r = document.createRange()
      r.setStart(p, 0)
      r.setEnd(n, s.anchorOffset)
      return p.textContent.slice(0, 30) + "@" + r.toString().length
    })()`)
    const offsetOf = (where: string) => Number(where.slice(where.lastIndexOf("@") + 1))
    const key = async (keyCode: string) => {
      window.webContents.sendInputEvent({ type: "keyDown", keyCode })
      window.webContents.sendInputEvent({ type: "keyUp", keyCode })
      await pause(40)
    }
    // Com o CI lento, o primeiro clique pode chegar antes de o Tome ter composto as folhas: confere e clica de novo.
    let where = ""
    for (let i = 0; i < 4 && !where.startsWith(at.text); i++) {
      if (i) await pause(700)
      window.webContents.sendInputEvent({ type: "mouseDown", x: at.x, y: at.y, button: "left", clickCount: 1 })
      window.webContents.sendInputEvent({ type: "mouseUp", x: at.x, y: at.y, button: "left", clickCount: 1 })
      await pause(300)
      where = await caret()
    }
    const trail: Record<string, string> = { click: where }
    // O clique acha o parágrafo, mas no CI cai no fim dele, e a quebra no fim abriria a seção num parágrafo vazio (que
    // o Markdown não guarda). As setas levam o cursor ao começo da segunda frase, no meio do parágrafo.
    if (where.startsWith(at.text)) {
      const goal = at.middle
      for (let i = 0, now = offsetOf(where); i < 3 && now !== goal; i++, now = offsetOf(where = await caret())) {
        for (let k = 0; k < Math.abs(now - goal); k++) await key(now > goal ? "Left" : "Right")
        await pause(200)
      }
      trail.arrows = where
    }
    await command("Seção na próxima página")
    trail.break = await caret()
    await command("Configurar página")
    const section = await run<{ ok: boolean; value: string | null }>(`(async () => {${helpers}
      // No inspector, a parte Página abre com um clique no título dela.
      const dialog = await until(() => document.querySelector(".tome-painel-pagina") || (button("Página")?.click(), null), "Configurar página")
      // "Vale para" só aparece com o cursor numa seção de página nova; o estado do painel pode chegar um quadro depois.
      let target = null
      for (let i = 0; i < 50 && !(target = document.querySelector(".tome-painel-pagina .tome-alvo-pagina select")); i++) await wait(100)
      if (!target) return { ok: false, value: null }
      const value = target.value
      if (value !== "secao") {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(target, "secao")
        target.dispatchEvent(new Event("change", { bubbles: true }))
        await wait(100)
      }
      const panel = document.querySelector(".tome-painel-pagina")
      panel.querySelectorAll("input[name=orientacao]")[1].click()
      await wait(100)
      button("Aplicar", panel).click()
      // Espera o documento ficar com mudança por salvar.
      await until(() => button("Salvar"), "mudança por salvar").catch(() => null)
      return { ok: true, value }
    })()`)
    checks.section = section.ok
    trail.target = String(section.value)
    trail.caret = await caret()
    const exported = await run<{ status: string; path: string | null; sheets: string[]; aux: string[] }>(`(async () => {${helpers}
      // Salva na hora, se o salvamento sozinho (3 s) ainda não salvou.
      button("Salvar")?.click()
      await until(() => document.querySelector(".tome-barra-livro")?.textContent.includes("Salvo") && !button("Salvar"), "Salvo")
      // As folhas que vão para o PDF (largura x altura, e "?" sem a página nomeada), para ver onde parou se falhar.
      let sheets = []
      const watch = setInterval(() => {
        const found = [...document.querySelectorAll(".tome-print .tome-pagina")]
        if (found.length) sheets = found.map(f => parseInt(f.style.width) + "x" + parseInt(f.style.height) + (f.dataset.tomePage ? "" : "?"))
      }, 50)
      document.querySelector("button[aria-label='Ações do livro']").click()
      ;(await until(() => item("PDF do capítulo"), "PDF do capítulo")).click()
      const status = await until(() => [...document.querySelectorAll(".toast-message")].map(t => t.textContent).find(t => /^PDF salvo: |Aguarde|não|Não/.test(t ?? "")), "PDF").finally(() => clearInterval(watch))
      // As folhas gravadas no auxiliar (o cofre do smoke é o de exemplo, sem texto privado).
      const chapter = "Livros/Guia de Valdris/O Condado.md"
      const md = (await window.runasCodex.vault.read([chapter]))[chapter] ?? ""
      const id = /^tome:\s*"?([A-Za-z0-9_-]+)"?\s*$/m.exec(md)?.[1]
      const aux = id ? (await window.runasCodex.vault.readTomeAux(".runas/tome/" + id + ".json"))?.text ?? "" : ""
      const pages = [...aux.matchAll(/"largura":\s*([\d.]+)[^{}]*?"altura":\s*([\d.]+)/g)].map(m => Math.round(m[1]) + "x" + Math.round(m[2]))
      return { status, path: /^PDF salvo: (.+)$/.exec(status)?.[1] ?? null, sheets, aux: pages }
    })()`)
    checks.exported = exported.path !== null
    const { readFile } = await import("node:fs/promises")
    const sizes = exported.path ? pdfPageSizes(await readFile(exported.path)) : []
    // A4 em pontos: 595 × 842 em pé e 842 × 595 deitada.
    checks.portrait = sizes.some((size) => size === "595x842")
    checks.landscape = sizes.some((size) => size === "842x595")
    const ok = Object.values(checks).every(Boolean)
    return { ok, checks, sizes, status: exported.status, ...(ok ? {} : { trail, sheets: exported.sheets, auxPages: exported.aux }) }
  } catch (error) {
    // Para ver onde parou: os botões do Tome na tela (o cofre do smoke é o de exemplo, sem texto privado).
    const buttons = await run<string[]>(`[...document.querySelectorAll(".book-tome button")].map(b => (b.getAttribute("aria-label") || b.textContent).trim()).filter(Boolean).slice(0, 40)`).catch(() => [])
    return { ok: false, checks, error: error instanceof Error ? error.message : String(error), buttons }
  } finally {
    if (!shown) window.hide()
  }
}
