import { readFile, writeFile } from "node:fs/promises"
import { BrowserWindow } from "electron"
import { strFromU8, unzipSync } from "fflate"
import { BOOK_IMPORT_SMOKE } from "./books-import-smoke"
import { VTT_TOUCH_SMOKE } from "./vtt-touch-smoke"
import { NOTES_C5C_SMOKE } from "./notes-c5c-smoke"
import { WIKI_CATEGORY_SMOKE } from "./wiki-category-smoke"
import { VTT_WORLDS_SMOKE } from "./vtt-worlds-smoke"
import { CAMPAIGN_PLAYERS_SMOKE } from "./campaign-players-smoke"

/**
 * Roteiro do `--smoke`, executado dentro da janela: confere a ponte, as recusas de segurança, o leitor de Notas e,
 * se o cofre for gravável (cópia temporária com `--write`), as gravações e o renomear com atualização de links.
 */
export const SMOKE_SCRIPT = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (test, tries = 60) => { for (let i = 0; i < tries; i++) { const v = test(); if (v) return v; await wait(100) } return null }
  const errorOf = async (promise) => { try { await promise; return "OK" } catch (e) { return e.message } }
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set
  const bridge = window.runasCodex
  const result = { bridge: Boolean(bridge), title: document.title }
  if (!bridge) return result
  result.vault = await bridge.vault.current()
  if (!result.vault) return result
  const entries = await bridge.vault.list()
  result.files = entries.length
  result.markdown = entries.filter((e) => e.path.endsWith(".md")).length
  result.escape = await errorOf(bridge.vault.read(["../fora.md"]))
  result.escapeAbs = await errorOf(bridge.vault.read(["/etc/passwd"]))

  location.hash = "/notas"
  await until(() => document.querySelector("[data-vault-tree]"))
  document.querySelector("[aria-label='Mostrar o cofre inteiro']")?.click()
  await wait(300)
  result.listed = [...document.querySelectorAll("[data-vault-tree] [data-note-path]")].map((el) => el.getAttribute("data-note-path"))
  const aldren = entries.find((e) => e.path.endsWith("Aldren.md"))
  if (aldren) {
    location.hash = "/notas/" + encodeURIComponent(aldren.path)
    ;(await until(() => [...document.querySelectorAll(".editor-bar [role=tab]")].find((tab) => tab.textContent.includes("Leitura"))))?.click()
    await until(() => document.querySelector(".editor-body .md .wikilink"))
    await wait(300)
    result.backlinks = [...document.querySelectorAll("[data-backlink]")].map((el) => el.getAttribute("data-backlink"))
    result.wikilinks = [...document.querySelectorAll(".editor-body .wikilink")].map((el) => (el.classList.contains("broken") ? "✗ " : "✓ ") + el.textContent)
  }

  // Nota dos formatadores no modo leitura, com a CSP de verdade: KaTeX, Mermaid, anexos por vault-file:// e transclusão.
  const formatters = entries.find((e) => e.path.endsWith("Formatadores.md"))
  if (formatters) {
    location.hash = "/notas/" + encodeURIComponent(formatters.path)
    await until(() => document.querySelector(".editor-status")?.getAttribute("title") === formatters.path)
    ;(await until(() => [...document.querySelectorAll(".editor-bar [role=tab]")].find((tab) => tab.textContent.includes("Leitura"))))?.click()
    await until(() => document.querySelector(".editor-body .md .katex") && document.querySelector(".editor-body .md .mermaid svg"), 100)
    await wait(500)
    const md = document.querySelector(".editor-body .md")
    const images = md ? [...md.querySelectorAll("img")] : []
    // As imagens são "lazy": fora da tela não carregam sozinhas.
    for (const img of images) img.loading = "eager"
    await until(() => images.every((img) => img.complete), 50)
    result.formatters = {
      katex: md ? md.querySelectorAll(".katex").length : 0,
      mermaid: md ? md.querySelectorAll(".mermaid svg").length : 0,
      images: images.length,
      imagesLoaded: images.filter((img) => img.complete && img.naturalWidth > 0).length,
      embeds: md ? md.querySelectorAll(".embed-note").length : 0,
      footnotesLast: md ? md.lastElementChild?.classList.contains("footnotes") === true : false,
    }
  }

  // Gráfico global em WebGL (PixiJS) com a CSP de verdade.
  location.hash = "/notas/grafico"
  const graphCanvas = await until(() => document.querySelector(".graph-page canvas"))
  await wait(1500)
  result.graph = { canvas: Boolean(graphCanvas), stats: document.querySelector(".graph-toolbar .small")?.textContent ?? "" }

  // Wiki: ficha com datas calculadas, calendário fictício e mapa (imagem por vault-file:// e pinos).
  const aldrenWiki = entries.find((e) => e.path.endsWith("Personagens/Aldren.md"))
  const mapNote = entries.find((e) => e.path.endsWith("Mapas/Condado de Valdris.md"))
  if (aldrenWiki && mapNote) {
    location.hash = "/wiki/artigo/" + encodeURIComponent(aldrenWiki.path)
    await until(() => document.querySelector(".infobox"))
    await wait(300)
    const infobox = document.querySelector(".infobox")?.textContent ?? ""
    location.hash = "/wiki/calendario"
    await until(() => document.querySelector(".fmonth .month-head"))
    const weekdays = document.querySelectorAll(".fmonth .month-head").length
    location.hash = "/wiki/mapa/" + encodeURIComponent(mapNote.path)
    await until(() => document.querySelectorAll(".map-pin").length > 0, 60)
    const mapImage = document.querySelector(".map-world img")
    await until(() => mapImage && mapImage.complete, 30)
    result.wiki = { age: /32 anos/.test(infobox), weekdays, pins: document.querySelectorAll(".map-pin").length, image: Boolean(mapImage && mapImage.naturalWidth > 0) }
  }

  ${WIKI_CATEGORY_SMOKE}

  // Livros 8b: a prévia lazy precisa paginar com a CSP real, inclusive em somente leitura.
  location.hash = "/livros/" + encodeURIComponent("Livros/Caderno de formatadores/Caderno de formatadores.md")
  ;(await until(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "Diagramar")))?.click()
  await until(() => Number(document.querySelector(".book-preview-output[aria-busy=false]")?.dataset.pages) > 1, 200)
  const bookPages = document.querySelector(".book-preview-output")
  result.bookPreview = { pages: Number(bookPages?.dataset.pages ?? 0), milliseconds: Number(bookPages?.dataset.paginationMs ?? 0),
    math: Boolean(bookPages?.querySelector(".katex")), diagram: Boolean(bookPages?.querySelector(".mermaid svg")),
    columns: Boolean(bookPages?.querySelector(".md-colunas")), images: [...(bookPages?.querySelectorAll("img") ?? [])].filter((img) => img.complete && img.naturalWidth > 0).length }

  // Confere o caminho Ctrl+P → Platform sem abrir uma impressora durante o smoke.
  const originalPrint = window.print
  let printRequested = false
  window.print = () => { printRequested = true }
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "p", ctrlKey: true, bubbles: true, cancelable: true }))
  window.print = originalPrint
  result.bookPreview.printShortcut = printRequested

  // Fase 5 do Runas-Tome: de volta a Escrever, o capítulo abre no Tome, com a trilha Livros › livro › capítulo e o
  // sumário do livro no painel de capítulos dele (a prévia ao lado e o editor de Markdown saíram).
  document.querySelector("[aria-label='Voltar a escrever']")?.click()
  const bookTrail = await until(() => document.querySelector(".book-tome .tome-barra-titulo")?.textContent, 200)
  // Em janela pequena o Tome começa com o painel de capítulos fechado: abre pelo trilho.
  document.querySelector(".book-tome .tome-trilho button[aria-label='Abrir painel de capítulos']")?.click()
  await until(() => document.querySelector(".book-tome .tome-painel [aria-label='Sumário do livro']"), 50)
  result.bookTome = { trail: bookTrail ?? "", binder: Boolean(document.querySelector(".book-tome .tome-painel [aria-label='Sumário do livro']")), markdown: Boolean(document.querySelector(".books-main .cm-content")) }

  // Campanhas (etapa 7): o painel lê sessões, missões, pistas e relógios das notas; o quadro .canvas é desenhado.
  const campaignRoute = "/campanhas/" + encodeURIComponent("Cinzas de Valdris")
  const canvasPath = "Campanhas/Cinzas de Valdris/Quadro.canvas"
  location.hash = campaignRoute
  await until(() => document.querySelector(".world-clock-card"))
  await wait(300)
  const dashboard = document.querySelector(".main")?.textContent ?? ""
  // U30: o Painel mostra o relógio do mundo; os relógios de ameaça e meta foram para Missões › Relógios.
  const worldClock = Boolean(document.querySelector(".world-clock-dial[role=img]")?.getAttribute("aria-label"))
  try { localStorage.setItem("runas-codex:campanha:missoes-vista", "relogios") } catch { /* fica nas Colunas */ }
  location.hash = campaignRoute + "/missoes"
  const campaignClocks = await until(() => document.querySelector("[aria-labelledby=relogios-da-campanha] .campaign-clock")?.closest("section"))
  const clocks = campaignClocks?.querySelectorAll(".campaign-clock").length ?? 0
  location.hash = "/quadro/" + encodeURIComponent(canvasPath)
  await until(() => document.querySelectorAll(".canvas-card").length > 0)
  await wait(300)
  result.campaign = {
    clocks,
    worldClock,
    quest: dashboard.includes("Entregar a carta"),
    clue: dashboard.includes("A carta selada pede a prisão"),
    cards: document.querySelectorAll(".canvas-card").length,
    edges: document.querySelectorAll(".canvas-edge").length,
  }

  // Atualizações (ADR 0017): a versão vem do app e Configurações tem o botão; o smoke não vai à internet.
  result.version = await bridge.updates.version()
  location.hash = "/config"
  // U83: a seção escondida não fica montada; o roteiro navega até Privacidade como o usuário.
  ;(await until(() => document.querySelector('.settings-index a[href="#/config/privacidade"]')))?.click()
  result.updatesRow = Boolean(await until(() => document.querySelector("[data-updates] button")))

  // Migração do Obsidian (etapa 10): a tela acha os dados dos plugins de RPG do cofre de teste (só lendo).
  location.hash = "/transferir/obsidian"
  result.migrationFound = (await until(() => document.querySelectorAll(".migrate-kind:not(.empty)").length, 100)) ?? 0

  // Prévia de link (C5a): passar o mouse num link no modo leitura mostra a nota de destino sem abrir.
  location.hash = "/notas/" + encodeURIComponent("Notas/Caderno.md")
  ;(await until(() => [...document.querySelectorAll(".editor-bar [role=tab]")].find((tab) => tab.textContent.includes("Leitura"))))?.click()
  const previewLink = await until(() => document.querySelector(".editor-body .wikilink[data-href]:not(.broken)"))
  previewLink?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }))
  result.linkPreview = (await until(() => document.querySelector(".link-preview .link-preview-head strong")?.textContent, 30)) ?? ""
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))

  // U36: a barra do topo mede sempre --topbar-height, em toda rota (antes encolhia nas páginas longas).
  const topbarExpected = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--topbar-height"))
  result.topbar = { expected: topbarExpected, wrong: [] }
  for (const route of ["/", "/notas", "/notas/grafico", "/agenda", "/wiki", "/wiki/calendario", "/wiki/linha-do-tempo", "/wiki/mapa", "/campanhas", "/livros", "/vtt", "/transferir", "/config", "/tome"]) {
    location.hash = route
    await wait(400)
    const height = document.querySelector(".topbar")?.getBoundingClientRect().height ?? 0
    if (Math.abs(height - topbarExpected) > 0.5) result.topbar.wrong.push(route + " " + height)
  }

  // ADR 0041: a prévia do Runas-Tome abre pela rota, com o pacote que o Codex instalou pela Release.
  location.hash = "/tome"
  // Com um cofre, a rota lista os capítulos e mostra a versão no cabeçalho; sem cofre, o editor vazio a mostra.
  const tomeVersion = await until(() => document.querySelector("[data-tome-versao], .runas-tome dd")?.textContent)
  result.tome = { version: tomeVersion ?? "", title: document.querySelector("#runas-main h1")?.textContent ?? "" }

  if (result.vault.readOnly) {
    result.write = await errorOf(bridge.vault.write("Notas/Smoke.md", "x", null))
    result.snippet = await errorOf(bridge.vault.installSnippet("x"))
    result.binaryWrite = await errorOf(bridge.vault.writeBinary("Notas/smoke.png", new Uint8Array([1]), null))
    return result
  }
  // Gravações (só numa cópia temporária do cofre).
  const created = await bridge.vault.write("Notas/Smoke.md", "# Smoke\\n", null)
  result.create = created.size === 8 ? "OK" : "tamanho " + created.size
  result.createAgain = await errorOf(bridge.vault.write("Notas/Smoke.md", "x", null))
  result.staleWrite = await errorOf(bridge.vault.write("Notas/Smoke.md", "y", { mtime: 1, size: 1 }))
  result.hiddenWrite = await errorOf(bridge.vault.write(".obsidian/app.json", "{}"))
  result.update = await errorOf(bridge.vault.write("Notas/Smoke.md", "# Smoke 2\\n", created))
  result.trash = await errorOf(bridge.vault.trash("Notas/Smoke.md"))
  result.trashed = !(await bridge.vault.list()).some((e) => e.path === "Notas/Smoke.md")
  result.backup = (await bridge.vault.backup()).files
  await bridge.vault.installSnippet("/* smoke */")
  result.snippet = (await bridge.vault.read([".obsidian/snippets/runas-codex.css"]))[".obsidian/snippets/runas-codex.css"] === "/* smoke */" ? "OK" : "não gravou"

  // Anexos: os bytes vão e voltam iguais, com as recusas do texto, e a imagem nova aparece por vault-file://.
  const pngBytes = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0))
  const binary = await bridge.vault.writeBinary("Notas/Anexos/smoke.png", pngBytes, null)
  const readBack = await bridge.vault.readBinary("Notas/Anexos/smoke.png")
  result.binary = {
    create: binary.size === pngBytes.length ? "OK" : "tamanho " + binary.size,
    same: readBack.length === pngBytes.length && readBack.every((b, i) => b === pngBytes[i]),
    again: await errorOf(bridge.vault.writeBinary("Notas/Anexos/smoke.png", pngBytes, null)),
    hidden: await errorOf(bridge.vault.writeBinary(".obsidian/smoke.png", pngBytes, null)),
    shown: await new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img.naturalWidth); img.onerror = () => resolve(0); img.src = "vault-file://cofre/Notas/Anexos/smoke.png" }),
  }

  // Imagem colada (Ctrl+V): a pasta comum mantém o link e a posição da imagem.
  location.hash = "/notas/" + encodeURIComponent("Notas/Caderno.md")
  await until(() => document.querySelector(".editor-status")?.getAttribute("title") === "Notas/Caderno.md")
  ;(await until(() => [...document.querySelectorAll(".editor-bar [role=tab]")].find((tab) => tab.textContent.includes("Editar"))))?.click()
  const cm = await until(() => document.querySelector(".cm-content"))
  const clip = new DataTransfer()
  clip.items.add(new File([pngBytes], "image.png", { type: "image/png" }))
  cm?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: clip, bubbles: true, cancelable: true }))
  let pastedPath = null
  for (let i = 0; i < 50 && !pastedPath; i++) {
    await wait(100)
    pastedPath = (await bridge.vault.list()).find((e) => /^Imagem colada \\d{14}\\.png$/.test(e.path))?.path ?? null
    if (!pastedPath) pastedPath = (await bridge.vault.list()).find((e) => /^Anexos\\/Imagens\\/Imagem colada \\d{14}\\.png$/.test(e.path))?.path ?? null
  }
  // U111: a gravação automática da nota pode passar de 1,5 s no Windows do CI; espera o link chegar ao disco (até 10 s).
  const pastedName = pastedPath?.split("/").at(-1)
  let caderno = ""
  for (let i = 0; i < 40; i++) {
    await wait(250)
    caderno = (await bridge.vault.read(["Notas/Caderno.md"]))["Notas/Caderno.md"] ?? ""
    if (!pastedName || caderno.includes(pastedName + "]]")) break
  }
  ;[...document.querySelectorAll(".editor-bar [role=tab]")].find((tab) => tab.textContent.includes("Leitura"))?.click()
  const pastedImg = await until(() => [...document.querySelectorAll(".editor-body .md img")].find((img) => img.src.includes("Imagem%20colada")))
  if (pastedImg) { pastedImg.loading = "eager"; await until(() => pastedImg.complete, 30) }
  result.paste = { file: pastedPath, link: Boolean(pastedPath && caderno.includes("![[" + pastedPath + "]]")), shown: Boolean(pastedImg && pastedImg.naturalWidth > 0) }
  if (pastedPath?.startsWith("Anexos/Imagens/")) result.paste.link ||= caderno.includes("![[" + pastedPath.split("/").at(-1) + "]]")
  result.defaultImageFolder = Boolean(pastedPath?.startsWith("Anexos/Imagens/"))

  // Posição pelo menu da imagem no live preview (C2): só o apelido do link muda, e na leitura a imagem flutua.
  ;[...document.querySelectorAll(".editor-bar [role=tab]")].find((tab) => tab.textContent.includes("Editar"))?.click()
  const lastLine = await until(() => [...document.querySelectorAll(".cm-line")].at(-1))
  if (lastLine) {
    // O cursor sai da linha da imagem (senão o editor mostra o código dela).
    const box = lastLine.getBoundingClientRect()
    lastLine.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: box.left + 2, clientY: box.top + 4, button: 0 }))
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }))
  }
  ;(await until(() => document.querySelector(".img-edit [aria-label='À direita, com o texto em volta']")))?.click()
  await wait(1500)
  const positioned = (await bridge.vault.read(["Notas/Caderno.md"]))["Notas/Caderno.md"] ?? ""
  ;[...document.querySelectorAll(".editor-bar [role=tab]")].find((tab) => tab.textContent.includes("Leitura"))?.click()
  const floated = await until(() => document.querySelector(".editor-body .md img.pos-direita"))
  result.position = { link: Boolean(pastedPath && positioned.includes("![[" + pastedPath + "|direita]]")), float: floated ? getComputedStyle(floated).float : null }
  if (pastedPath?.startsWith("Anexos/Imagens/")) result.position.link ||= positioned.includes("![[" + pastedPath.split("/").at(-1) + "|direita]]")

  // U16: o clique no meio de uma linha abaixo do cartão de Propriedades cai nessa linha, sem estender a seleção. Duas
  // causas: a margem do cartão, que o CodeMirror não mede, e a linha aberta pelo cursor (aqui, a imagem colada acima)
  // fechando já no mousedown, o que subia o texto enquanto o CodeMirror relia a posição do mouse.
  ;[...document.querySelectorAll(".editor-bar [role=tab]")].find((tab) => tab.textContent.includes("Editar"))?.click()
  const findTarget = () => document.querySelector(".cm-lp-properties") && [...document.querySelectorAll(".cm-line")].find((line) => line.textContent.includes("Uma ponte que só aparece"))
  // Com a janela escondida, o editor pode não ter medido ainda: mede agora, como faria no próximo quadro.
  ;(await until(() => document.querySelector(".cm-content")?.cmTile?.view))?.measure?.()
  await until(findTarget)
  // Espera o editor medir as linhas depois de abrir (antes disso a altura delas é estimada, como em qualquer abertura).
  await wait(800)
  const clickTarget = findTarget()
  let steady = false
  if (clickTarget) {
    const box = clickTarget.getBoundingClientRect()
    // detail 1 é um clique simples; com 0, o CodeMirror no Linux entende clique triplo e seleciona a linha inteira.
    const at = { bubbles: true, clientX: box.left + 60, clientY: (box.top + box.bottom) / 2, button: 0, detail: 1 }
    clickTarget.dispatchEvent(new MouseEvent("mousedown", at))
    // Com o botão apertado, o texto embaixo do mouse não sai do lugar.
    await wait(60)
    steady = Math.abs((document.elementFromPoint(at.clientX, at.clientY)?.closest(".cm-line")?.getBoundingClientRect().top ?? -999) - box.top) < 1
    document.dispatchEvent(new MouseEvent("mouseup", at))
  }
  await wait(300)
  // O cursor vem do próprio editor: a seleção do documento só acompanha quando a janela tem o foco.
  const clickView = document.querySelector(".cm-content")?.cmTile?.view
  const clickedRange = clickView?.state.selection.main
  const clickedText = clickedRange ? clickView.state.doc.lineAt(clickedRange.head).text : ""
  result.editorClick = { card: Boolean(clickTarget), steady, line: clickedText.includes("Uma ponte que só aparece"), empty: Boolean(clickedRange?.empty) }
  // Diagnóstico só quando o alvo não aparece (falha vista só no Windows do CI): o que o editor tem naquele momento.
  if (!clickTarget) {
    const doc = clickView?.state.doc.toString() ?? ""
    result.editorClickDebug = {
      cards: document.querySelectorAll(".cm-lp-properties").length,
      lines: document.querySelectorAll(".cm-line").length,
      target: [...document.querySelectorAll(".cm-line")].some((line) => line.textContent.includes("Uma ponte que só aparece")),
      head: doc.slice(0, 160),
      cursor: clickView?.state.selection.main.head ?? null,
      tab: [...document.querySelectorAll(".editor-bar [role=tab][aria-selected=true]")].map((tab) => tab.textContent).join("|"),
      hash: location.hash,
    }
  }
  ;[...document.querySelectorAll(".editor-bar [role=tab]")].find((tab) => tab.textContent.includes("Leitura"))?.click()

  // Renomear pela interface: os links das outras notas precisam acompanhar.
  if (aldren) {
    location.hash = "/notas/" + encodeURIComponent(aldren.path)
    // Espera a nota trocar (o botão da nota anterior ainda pode estar na tela).
    await until(() => document.querySelector(".editor-status")?.getAttribute("title") === aldren.path)
    // Renomear fica no menu ⋯ da nota (rework F3).
    const menu = await until(() => document.querySelector(".doc-bar [aria-label='Ações da nota']"))
    menu.click()
    const button = await until(() => [...document.querySelectorAll("[role=menuitem]")].find((item) => item.textContent.startsWith("Renomear ou mover")))
    button.click()
    const input = await until(() => document.querySelector("[aria-label='Novo nome']"))
    setter.call(input, "Aldren Vael")
    input.dispatchEvent(new Event("input", { bubbles: true }))
    document.querySelector("[aria-label='Confirmar renomear']").click()
    await until(() => location.hash.includes("Aldren%20Vael"))
    await wait(500)
    const texts = await bridge.vault.read((await bridge.vault.list()).filter((e) => e.path.endsWith(".md")).map((e) => e.path))
    result.renamed = Object.keys(texts).some((p) => p.endsWith("Aldren Vael.md"))
    result.linksAfterRename = Object.values(texts).join("\\n").match(/\\[\\[Aldren[^\\]]*\\]\\]/g) ?? []
  }

  // Nota do dia: pasta, nome e modelo de .obsidian/daily-notes.json (variáveis preenchidas).
  location.hash = "/notas/hoje"
  await until(() => location.hash.includes(encodeURIComponent("Notas/Diário/")))
  await wait(300)
  const dailyPath = decodeURIComponent(location.hash.slice("#/notas/".length))
  const dailyText = (await bridge.vault.read([dailyPath]))[dailyPath] ?? ""
  result.daily = dailyText.includes("## Humor do dia") && !dailyText.includes("{{") ? "OK" : dailyPath + ": " + dailyText.slice(0, 60)

  // Wiki: "+1 dia" avança o "hoje" do mundo dentro do bloco runas-calendario (só aquela linha muda).
  location.hash = "/wiki/calendario"
  ;(await until(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "+1 dia")))?.click()
  await wait(700)
  const calendarPath = "Wikis/Ordem x Caos/Calendários/Calendário de Ordem x Caos.md"
  const calendarText = (await bridge.vault.read([calendarPath]))[calendarPath] ?? ""
  result.wikiToday = calendarText.includes('hoje: "4031-07-16"') ? "OK" : (calendarText.match(/hoje:.*$/m)?.[0] ?? "sem hoje")

  // Agenda: criar um evento pela tela; a nota vai para Agenda/ no formato do Full Calendar e aparece no mês.
  location.hash = "/agenda"
  ;(await until(() => [...document.querySelectorAll("[role=tab]")].find((tab) => tab.textContent.trim() === "Mês")))?.click()
  ;(await until(() => document.querySelector("[aria-label='Novo evento']")))?.click()
  const eventTitle = await until(() => document.querySelector("[aria-label='Título do evento']"))
  if (eventTitle) {
    const tomorrow = new Date(Date.now() + 86400000)
    const day = tomorrow.getFullYear() + "-" + String(tomorrow.getMonth() + 1).padStart(2, "0") + "-" + String(tomorrow.getDate()).padStart(2, "0")
    const fill = (label, value) => {
      const el = document.querySelector("[aria-label='" + label + "']")
      const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value)
      el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }))
    }
    fill("Título do evento", "Evento do smoke")
    fill("Data do evento", day)
    fill("Hora de início", "19:30")
    fill("Lembrete", "60")
    await wait(100)
    document.querySelector("[aria-label='Salvar evento']").click()
    await until(() => !document.querySelector("[aria-label='Salvar evento']"))
    await wait(300)
    const eventPath = "Agenda/" + day + " Evento do smoke.md"
    const eventText = (await bridge.vault.read([eventPath]))[eventPath] ?? ""
    result.agenda = {
      note: /type: single/.test(eventText) && eventText.includes('date: "' + day + '"') && eventText.includes('startTime: "19:30"') ? "OK" : eventText.slice(0, 80),
      inMonth: [...document.querySelectorAll("[data-day='" + day + "'] .event-pill")].some((pill) => pill.textContent.includes("Evento do smoke")),
      scheduled: await bridge.agenda.schedule([{ id: "smoke", at: Date.now() + 10 * 86400000, title: "Smoke", body: "teste", path: eventPath }]),
    }
  }

  // Livros: a criação pela tela precisa persistir o capítulo e seu link na estrutura.
  const bookPath = "Livros/Guia de Valdris/Guia de Valdris.md"
  location.hash = "/livros/" + encodeURIComponent(bookPath)
  // O sumário do livro (rework F3b) tem “Novo capítulo” no fim da lista.
  // Fase 5: o sumário mora no painel de capítulos do Tome, que começa fechado em janela pequena.
  ;(await until(() => document.querySelector(".book-tome .tome-trilho button[aria-label='Abrir painel de capítulos']") || document.querySelector(".book-toc-new"), 200))
  document.querySelector(".book-tome .tome-trilho button[aria-label='Abrir painel de capítulos']")?.click()
  ;(await until(() => [...document.querySelectorAll(".book-toc-new")].find((b) => b.textContent.trim() === "Novo capítulo")))?.click()
  const chapterTitle = await until(() => document.querySelector("[aria-label='Título do capítulo']"))
  if (chapterTitle) {
    setter.call(chapterTitle, "Capítulo do smoke")
    chapterTitle.dispatchEvent(new Event("input", { bubbles: true }))
    await wait(100)
    document.querySelector("[aria-label='Confirmar criar capítulo']").click()
    await until(() => !document.querySelector("[aria-label='Confirmar criar capítulo']"))
    const chapterPath = "Livros/Guia de Valdris/Capítulo do smoke.md"
    const bookTexts = await bridge.vault.read([bookPath, chapterPath])
    result.books = Boolean(bookTexts[chapterPath]?.includes("tipo: capitulo") && bookTexts[bookPath]?.includes("[[Capítulo do smoke]]"))
    // Fase 5 do Runas-Tome: o capítulo novo abre no Tome, com o nome dele na trilha da barra do livro.
    result.bookTomeChapter = Boolean(await until(() => document.querySelector(".book-tome .tome-barra-titulo")?.textContent.includes("Capítulo do smoke") && document.querySelector(".book-tome .tome-superficie"), 200))
  }

  // Livros 8c: exportar o PDF pela prévia (no smoke ele vai para uma pasta temporária, sem diálogo); o processo
  // principal confere depois que o PDF tem as páginas da prévia (checkPdf).
  // Passa pela lista antes: o botão "Diagramar" do livro anterior ainda estaria na tela.
  location.hash = "/livros"
  await until(() => ![...document.querySelectorAll("button")].some((b) => b.textContent === "Diagramar"))
  location.hash = "/livros/" + encodeURIComponent("Livros/Caderno de formatadores/Caderno de formatadores.md")
  ;(await until(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "Diagramar")))?.click()
  await until(() => Number(document.querySelector(".book-preview-output[aria-busy=false]")?.dataset.pages) > 1, 200)
  const previewPages = Number(document.querySelector(".book-preview-output")?.dataset.pages ?? 0)
  ;(await until(() => [...document.querySelectorAll(".book-preview-controls button")].find((b) => b.textContent === "Exportar arquivo" && !b.disabled)))?.click()
  const pdfStatus = await until(() => document.querySelector("[data-book-export-status]")?.textContent, 300)
  result.bookPdf = { pages: previewPages, path: /^PDF salvo: (.+)$/.exec(pdfStatus ?? "")?.[1] ?? null, status: pdfStatus }
  // EPUB e DOCX pela mesma tela (capturam a prévia desenhada); o processo principal abre os arquivos (checkBookFiles).
  result.bookFiles = {}
  for (const format of ["epub", "docx"]) {
    const select = document.querySelector("[aria-label='Formato de exportação']")
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, format)
    select.dispatchEvent(new Event("change", { bubbles: true }))
    await wait(100)
    const before = document.querySelector("[data-book-export-status]")?.textContent ?? ""
    ;[...document.querySelectorAll(".book-preview-controls button")].find((b) => b.textContent === "Exportar arquivo" && !b.disabled)?.click()
    const status = await until(() => { const text = document.querySelector("[data-book-export-status]")?.textContent ?? ""; return text && text !== before && !text.includes("Exportando") ? text : null }, 300)
    result.bookFiles[format] = /^Arquivo salvo: (.+?\.(?:epub|docx))/.exec(status ?? "")?.[1] ?? null
    result.bookFiles[format + "Status"] = status
  }

  ${BOOK_IMPORT_SMOKE}

  // Campanhas: criar a Sessão 13 pela tela (nota + evento na Agenda, um apontando para o outro).
  location.hash = campaignRoute + "/sessoes"
  ;(await until(() => [...document.querySelectorAll(".page-head button")].find((b) => b.textContent.trim() === "Nova sessão")))?.click()
  const sessionTitle = await until(() => document.querySelector("[aria-label='Título da sessão']"))
  if (sessionTitle) {
    setter.call(sessionTitle, "Sessão do smoke")
    sessionTitle.dispatchEvent(new Event("input", { bubbles: true }))
    await wait(100)
    ;[...document.querySelectorAll(".modal-foot button")].find((b) => b.textContent.trim() === "Criar sessão")?.click()
    await until(() => location.hash.includes("/sessoes/"))
    await wait(300)
    const sessionPath = "Campanhas/Cinzas de Valdris/Sessões/Sessão 13.md"
    const eventPath = (await bridge.vault.list()).find((e) => e.path.startsWith("Agenda/") && e.path.includes("Sessão 13"))?.path ?? ""
    const sessionTexts = await bridge.vault.read(eventPath ? [sessionPath, eventPath] : [sessionPath])
    const sessionText = sessionTexts[sessionPath] ?? ""
    const sessionEvent = sessionTexts[eventPath] ?? ""
    result.campaignSession = {
      note: sessionText.includes("tipo: sessao") && sessionText.includes("numero: 13") && sessionText.includes("## Preparação") ? "OK" : sessionText.slice(0, 80),
      event: eventPath && sessionEvent.includes("[[Campanhas/Cinzas de Valdris/Sessões/Sessão 13]]") && sessionText.includes("[[" + eventPath.replace(/\\.md$/, "") + "]]") ? "OK" : eventPath + ": " + sessionEvent.slice(0, 80),
    }
  }

  ${CAMPAIGN_PLAYERS_SMOKE}

  // Quadro: um cartão novo pela barra; o JSON continua válido, com os campos desconhecidos e o link renomeado.
  location.hash = "/quadro/" + encodeURIComponent(canvasPath)
  await until(() => document.querySelectorAll(".canvas-card").length > 0)
  ;[...document.querySelectorAll(".canvas-toolbar button")].find((b) => b.textContent.trim() === "Texto")?.click()
  const cardText = await until(() => document.querySelector("[aria-label='Texto do cartão']"))
  if (cardText) {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(cardText, "Cartão do smoke")
    // O React ouve o blur como "focusout"; a janela do smoke pode estar sem foco.
    cardText.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
    await wait(1500)
    const canvasText = (await bridge.vault.read([canvasPath]))[canvasPath] ?? ""
    let canvas = null
    try { canvas = JSON.parse(canvasText) } catch { canvas = null }
    result.canvas = {
      json: Boolean(canvas),
      nodes: canvas ? canvas.nodes.length : 0,
      text: Boolean(canvas && canvas.nodes.some((n) => n.text === "Cartão do smoke")),
      unknown: Boolean(canvas && canvas["x-plugin-meta"]?.versao === 1 && canvas.nodes.some((n) => n["x-plugin-extra"]?.pin === true)),
      renamed: Boolean(canvas && canvas.nodes.some((n) => n.file === "Wikis/Ordem x Caos/Personagens/Aldren Vael.md")),
      // O checkout Windows usa CRLF; a tabulação deve ser preservada nos dois fins de linha.
      tabs: /^\\{\\r?\\n\\t"nodes"/.test(canvasText),
    }
  }

  // Migração do Obsidian (etapa 10): backup e gravação pela tela; os blocos viram os do app, a data vira data_mundo e
  // o bloco runas-encontro aparece desenhado. Migrar de novo não tem mais o que mudar.
  location.hash = "/transferir/obsidian"
  const migrate = await until(() => [...document.querySelectorAll(".migrate-foot button")].find((b) => b.textContent.startsWith("Fazer backup e migrar")), 100)
  if (migrate) {
    const fence = "\\x60\\x60\\x60"
    migrate.click()
    const outcome = await until(() => document.querySelector(".migrate-outcome .section-title"), 100)
    const dir = "Notas/Do Obsidian/"
    const [mapPath, wolfPath, ambushPath, crownPath, calendarPath] = [dir + "Mapa do condado.md", dir + "Lobo de Cinzas.md", dir + "Emboscada na estrada.md", dir + "Coroação de Ormund.md", "Calendários/Calendário de Tharn.md"]
    const migrated = await bridge.vault.read([mapPath, wolfPath, ambushPath, crownPath, calendarPath])
    result.migration = {
      outcome: outcome?.textContent?.trim() ?? "",
      map: (migrated[mapPath] ?? "").includes(fence + "runas-mapa") && !(migrated[mapPath] ?? "").includes(fence + "leaflet"),
      statblock: (migrated[wolfPath] ?? "").includes("> [!statblock] Lobo de Cinzas"),
      encounter: (migrated[ambushPath] ?? "").includes(fence + "runas-encontro"),
      date: (migrated[crownPath] ?? "").includes('data_mundo: "4031-02-12 T"') && (migrated[crownPath] ?? "").includes("fc-date: 4031-02-12"),
      calendar: (migrated[calendarPath] ?? "").includes(fence + "runas-calendario"),
    }
    location.hash = "/notas/" + encodeURIComponent(ambushPath)
    ;(await until(() => [...document.querySelectorAll(".editor-bar [role=tab]")].find((tab) => tab.textContent.includes("Leitura"))))?.click()
    result.migration.encounterRows = (await until(() => document.querySelectorAll(".editor-body .encounter-block tbody tr").length, 50)) ?? 0
    location.hash = "/transferir/obsidian"
    await until(() => document.querySelector(".migrate-kinds"), 50)
    await wait(500)
    result.migration.again = !document.querySelector(".migrate-foot")
  }

  // A sala do VTT fecha ao sair da mesa: o bloco da Mesa fica por último.
  ${NOTES_C5C_SMOKE}
  ${VTT_WORLDS_SMOKE}
  // Mesa (VTT): criar uma mesa e uma cena pela interface; os arquivos vão para .runas/mesas.
  location.hash = "/vtt/criar"
  ;(await until(() => document.querySelector(".empty .btn.primary, .mesa-card.new")))?.click()
  const mesaName = await until(() => document.querySelector("[aria-label='Nome da mesa']"))
  if (mesaName) {
    setter.call(mesaName, "Mesa do Smoke")
    mesaName.dispatchEvent(new Event("input", { bubbles: true }))
    document.querySelector("[aria-label='Confirmar criar mesa']").click()
    await until(() => location.hash.startsWith("#/vtt/mesa/"))
    ;(await until(() => [...document.querySelectorAll(".vtt-root button")].find((b) => b.textContent.trim() === "Nova cena")))?.click()
    await until(() => document.querySelector(".vtt-root canvas"))
    await wait(1600)
    result.mesaCanvas = Boolean(document.querySelector(".vtt-root canvas"))
    ${VTT_TOUCH_SMOKE}
    result.mesas = (await bridge.vtt.listWorlds()).map((m) => m.title + ":" + m.scenes)
    // Sala: o processo principal confere a página e o WebSocket como um jogador (checkRoom).
    const room = await bridge.vtt.player.start(30000 + Math.floor(Math.random() * 2000), 2)
    result.room = { port: room.port, key: room.key, codes: room.seats.map((seat) => seat.code) }
    // Mestre remoto (ADR 0016): a chave desta sessão e a cena, para o processo principal entrar como o celular.
    result.master = await bridge.vtt.master.state()
    result.masterScene = (await bridge.vtt.documents.list("scene"))[0]?.id ?? null
  }
  // U91: “Testar gravação” passa no cofre do smoke com gravação liberada e não deixa arquivo de teste para trás.
  result.writeCheck = result.vault && !result.vault.readOnly ? await window.runasCodex.checkWrite() : null
  return result
})()`

/**
 * Confere a sala aberta pelo roteiro como um jogador faria, de fora da janela: a página com a chave, nada sem a
 * chave, o WebSocket entregando a cena e o ingresso num assento com o código.
 */
export async function checkRoom(room: { port: number; key: string; codes: string[] }): Promise<Record<string, unknown>> {
  const base = `http://127.0.0.1:${room.port}`
  const page = await fetch(`${base}/?k=${room.key}`)
  const html = await page.text()
  const withoutKey = (await fetch(`${base}/`)).status
  const scene = await new Promise<string | null>((resolve) => {
    const socket = new WebSocket(`ws://127.0.0.1:${room.port}/socket?k=${room.key}`)
    const timer = setTimeout(() => (socket.close(), resolve(null)), 5000)
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as { type: string; projection?: { scene: { data: { name: string } } | null } }
      if (message.type !== "snapshot") return
      clearTimeout(timer)
      socket.close()
      resolve(message.projection?.scene?.data.name ?? "(sem cena)")
    }
    socket.onerror = () => (clearTimeout(timer), resolve(null))
  })
  const join = await fetch(`${base}/seat/join?k=${room.key}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: room.codes[0] }) })
  // U78: sair da mesa libera o assento e apaga o cookie; depois dá para entrar com outro código.
  const cookie = join.headers.get("set-cookie")?.split(";")[0] ?? ""
  const leave = await fetch(`${base}/seat/leave?k=${room.key}`, { method: "POST", headers: { cookie } })
  const afterLeave = (await fetch(`${base}/seat?k=${room.key}`, { headers: { cookie } })).status
  const rejoin = await fetch(`${base}/seat/join?k=${room.key}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: room.codes[1] ?? room.codes[0] }) })
  return { page: page.status, csp: html.includes("connect-src 'self' ws: wss:"), withoutKey, scene, join: join.status, leave: leave.status, leaveCookie: leave.headers.get("set-cookie")?.includes("Max-Age=0") ?? false, afterLeave, rejoin: rejoin.status }
}

/** Páginas de um PDF gerado pelo Chromium (o número do nó `/Pages` da raiz). */
export async function checkPdf(path: string): Promise<{ pages: number; bytes: number }> {
  const bytes = await readFile(path)
  const text = bytes.toString("latin1")
  const counts = [...text.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/g)].map((m) => Number(m[1] ?? m[2]))
  return { pages: counts.length ? Math.max(...counts) : (text.match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length, bytes: bytes.length }
}

/** Abre o EPUB e o DOCX exportados e confere as partes principais: capítulos na ordem, sumário e imagens. */
export async function checkBookFiles(epubPath: string, docxPath: string): Promise<Record<string, unknown>> {
  const epub = unzipSync(new Uint8Array(await readFile(epubPath)))
  const opf = strFromU8(epub["EPUB/package.opf"] ?? new Uint8Array())
  const docx = unzipSync(new Uint8Array(await readFile(docxPath)))
  const document = strFromU8(docx["word/document.xml"] ?? new Uint8Array())
  const names = Object.keys(epub)
  return {
    epubFirst: names[0] === "mimetype" && strFromU8(epub.mimetype!) === "application/epub+zip",
    epubSections: names.filter((name) => /^EPUB\/section-\d+\.xhtml$/.test(name)).length,
    epubSpine: (opf.match(/<itemref /g) ?? []).length,
    epubNav: strFromU8(epub["EPUB/nav.xhtml"] ?? new Uint8Array()).includes("Formatadores"),
    epubImages: names.filter((name) => /^EPUB\/assets\/image-/.test(name)).length,
    epubFonts: names.filter((name) => name.endsWith(".woff2")).length,
    docxText: document.includes("Formatadores do Runas-Codex") && document.includes("Notas de rodapé"),
    docxImages: Object.keys(docx).filter((name) => name.startsWith("word/media/")).length,
  }
}

/**
 * Entra como o celular do mestre (ADR 0016): a página `/master` numa janela oculta (mostra a mesa aberta no computador),
 * depois um "celular" por HTTP cria um token na cena; o computador confere que gravou. Trocar a chave invalida o link.
 */
export async function checkMaster(main: BrowserWindow, port: number, key: string, sceneId: string, rotate: () => unknown, shot?: string): Promise<Record<string, unknown>> {
  const base = `http://127.0.0.1:${port}`
  const out: Record<string, unknown> = {}
  // Do tamanho de um celular deitado em pé (390 × 844), como o mestre abriria pelo QR.
  const page = new BrowserWindow({ show: false, width: 390, height: 844, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } })
  try {
    await page.loadURL(`${base}/master?m=${key}`)
    out.page = await page.webContents.executeJavaScript(`(async () => {
      for (let i = 0; i < 150; i++) {
        const title = document.querySelector(".table-title strong")?.textContent
        if (title && document.querySelector(".vtt-root canvas")) return { title, canvas: true, remote: Boolean(document.querySelector(".table-bar .chip")) }
        await new Promise((r) => setTimeout(r, 100))
      }
      return { title: document.body.innerText.slice(0, 200), canvas: false }
    })()`)
    if (shot) {
      await new Promise((resolve) => setTimeout(resolve, 800))
      await writeFile(shot, (await page.webContents.capturePage()).toPNG())
    }
  } finally {
    page.destroy()
  }
  // A janela fechada solta a vaga de mestre.
  for (let i = 0; i < 30; i++) {
    const probe = await fetch(`${base}/master/events?m=${key}`)
    if (probe.status === 200) { await probe.body?.cancel(); break }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  await new Promise((resolve) => setTimeout(resolve, 200))
  const events = await fetch(`${base}/master/events?m=${key}`)
  const reader = events.body!.getReader()
  let text = ""
  while (!text.includes("\n\n")) {
    const chunk = await reader.read()
    if (chunk.done) break
    text += new TextDecoder().decode(chunk.value)
  }
  const session = (JSON.parse(text.split("\n")[1]?.slice(6) ?? "{}") as { session?: string }).session ?? ""
  out.second = (await fetch(`${base}/master/events?m=${key}`)).status
  const rpc = (channel: string, args: unknown[]) => fetch(`${base}/master/rpc?m=${key}`, { method: "POST", headers: { "content-type": "application/json", "x-runas-session": session }, body: JSON.stringify({ channel, args }) })
  out.put = (await rpc("vtt:documents-put", [{ id: "token-do-celular", type: "token", parentId: sceneId, data: { name: "Token do celular", x: 200, y: 200 } }])).status
  out.blocked = (await rpc("vtt:player-stop", [])).status
  await reader.cancel()
  out.desktopToken = await main.webContents.executeJavaScript(`window.runasCodex.vtt.documents.list("token", ${JSON.stringify(sceneId)}).then((list) => list.some((d) => d.id === "token-do-celular" && d.data.name === "Token do celular"))`)
  rotate()
  out.oldKey = (await fetch(`${base}/master?m=${key}`)).status
  return out
}

/** O resultado do roteiro passou? */
export function smokePassed(result: Record<string, unknown>, hasVault: boolean): boolean {
  if (result.bridge !== true) return false
  const network = result.network as { violations?: unknown[] } | undefined
  if (!network || !Array.isArray(network.violations) || network.violations.length > 0) return false
  if (!hasVault) return true
  const listed = Array.isArray(result.listed) ? result.listed.length : -1
  const vault = result.vault as { readOnly?: boolean } | undefined
  const readOk =
    typeof result.markdown === "number" &&
    result.markdown > 0 &&
    listed === result.markdown &&
    Array.isArray(result.backlinks) &&
    result.backlinks.length > 0 &&
    String(result.escape).startsWith("Caminho fora do cofre") &&
    String(result.escapeAbs).startsWith("Caminho fora do cofre")
  const formatters = result.formatters as Record<string, unknown> | undefined
  const formattersOk =
    !!formatters &&
    Number(formatters.katex) > 0 &&
    Number(formatters.mermaid) > 0 &&
    Number(formatters.images) > 0 &&
    formatters.imagesLoaded === formatters.images &&
    Number(formatters.embeds) > 0 &&
    formatters.footnotesLast === true
  const graph = result.graph as { canvas?: boolean; stats?: string } | undefined
  const graphOk = graph?.canvas === true && /^[1-9]\d* nós/.test(graph.stats ?? "")
  const wiki = result.wiki as { age?: boolean; weekdays?: number; pins?: number; image?: boolean } | undefined
  const wikiOk = wiki?.age === true && wiki.weekdays === 6 && (wiki.pins ?? 0) >= 2 && wiki.image === true
  if (!readOk || !formattersOk || !graphOk || !wikiOk) return false
  const wikiCategory = result.wikiCategory as Record<string, unknown> | undefined
  if (!wikiCategory || Object.keys(wikiCategory).length !== 7 || !Object.values(wikiCategory).every(value => value === true)) return false
  const bookPreview = result.bookPreview as Record<string, unknown> | undefined
  if (!bookPreview || Number(bookPreview.pages) <= 1 || !bookPreview.math || !bookPreview.diagram || !bookPreview.columns || Number(bookPreview.images) < 1 || bookPreview.printShortcut !== true) return false
  const bookTome = result.bookTome as { trail?: string; binder?: boolean; markdown?: boolean } | undefined
  if (!bookTome || !/^Livros›.+›.+/.test((bookTome.trail ?? "").replace(/\s+/g, "")) || bookTome.binder !== true || bookTome.markdown !== false) return false
  const campaign = result.campaign as Record<string, unknown> | undefined
  if (!campaign || campaign.clocks !== 1 || campaign.worldClock !== true || campaign.quest !== true || campaign.clue !== true || campaign.cards !== 3 || campaign.edges !== 1) return false
  if (result.migrationFound !== 4) return false
  if (typeof result.linkPreview !== "string" || !result.linkPreview) return false
  const topbar = result.topbar as { expected?: number; wrong?: string[] } | undefined
  if (!topbar || !(Number(topbar.expected) > 0) || !Array.isArray(topbar.wrong) || topbar.wrong.length > 0) return false
  if (!/^\d+\.\d+\.\d+/.test(String(result.version)) || result.updatesRow !== true) return false
  const tome = result.tome as { version?: string; title?: string } | undefined
  if (!tome || !/^\d+\.\d+\.\d+$/.test(tome.version ?? "") || tome.title !== "Runas-Tome") return false
  if (vault?.readOnly) return String(result.write).startsWith("Cofre em somente leitura") && String(result.snippet).startsWith("Cofre em somente leitura") && String(result.binaryWrite).startsWith("Cofre em somente leitura")
  const links = Array.isArray(result.linksAfterRename) ? (result.linksAfterRename as string[]) : []
  const notesC5c = result.notesC5c as Record<string, unknown> | undefined
  if (!notesC5c || !Object.values(notesC5c).every(value => value === true)) return false
  const campaignPlayers = result.campaignPlayers as Record<string, unknown> | undefined
  if (!campaignPlayers || Object.keys(campaignPlayers).length !== 7 || !Object.values(campaignPlayers).every(value => value === true)) return false
  const noteWindows = result.noteWindows as Record<string, unknown> | undefined
  if (!noteWindows || !Object.values(noteWindows).every(value => value === true)) return false
  const vttWorlds = result.vttWorlds as Record<string, unknown> | undefined
  if (!vttWorlds || Object.keys(vttWorlds).length !== 4 || !Object.values(vttWorlds).every(value => value === true) || result.vttWorldCover !== true) return false
  return (
    result.create === "OK" &&
    String(result.createAgain).startsWith("Já existe") &&
    String(result.staleWrite).includes("mudou fora do app") &&
    String(result.hiddenWrite).includes("ocultos") &&
    result.update === "OK" &&
    result.trash === "OK" &&
    result.trashed === true &&
    typeof result.backup === "number" &&
    result.snippet === "OK" &&
    result.daily === "OK" &&
    result.wikiToday === "OK" &&
    typeof result.agenda === "object" &&
    (result.agenda as Record<string, unknown>).note === "OK" &&
    (result.agenda as Record<string, unknown>).inMonth === true &&
    (result.agenda as Record<string, unknown>).scheduled === 1 &&
    result.renamed === true &&
    links.length > 0 &&
    links.every((link) => link.startsWith("[[Aldren Vael")) &&
    result.mesaCanvas === true &&
    Array.isArray(result.mesas) &&
    (result.mesas as string[]).includes("Mesa do Smoke:1") &&
    typeof result.roomCheck === "object" &&
    (result.roomCheck as Record<string, unknown>).page === 200 &&
    (result.roomCheck as Record<string, unknown>).csp === true &&
    (result.roomCheck as Record<string, unknown>).withoutKey === 404 &&
    (result.roomCheck as Record<string, unknown>).scene === "Cena 1" &&
    (result.roomCheck as Record<string, unknown>).join === 200 &&
    (result.roomCheck as Record<string, unknown>).leave === 204 &&
    (result.roomCheck as Record<string, unknown>).leaveCookie === true &&
    (result.roomCheck as Record<string, unknown>).afterLeave === 401 &&
    (result.roomCheck as Record<string, unknown>).rejoin === 200 &&
    result.books === true &&
    result.bookTomeChapter === true &&
    typeof result.campaignSession === "object" &&
    (result.campaignSession as Record<string, unknown>).note === "OK" &&
    (result.campaignSession as Record<string, unknown>).event === "OK" &&
    typeof result.canvas === "object" &&
    (result.canvas as Record<string, unknown>).json === true &&
    (result.canvas as Record<string, unknown>).nodes === 4 &&
    (result.canvas as Record<string, unknown>).text === true &&
    (result.canvas as Record<string, unknown>).unknown === true &&
    (result.canvas as Record<string, unknown>).renamed === true &&
    (result.canvas as Record<string, unknown>).tabs === true &&
    typeof result.binary === "object" &&
    (result.binary as Record<string, unknown>).create === "OK" &&
    (result.binary as Record<string, unknown>).same === true &&
    String((result.binary as Record<string, unknown>).again).startsWith("Já existe") &&
    String((result.binary as Record<string, unknown>).hidden).includes("ocultos") &&
    (result.binary as Record<string, unknown>).shown === 1 &&
    typeof result.paste === "object" &&
    typeof (result.paste as Record<string, unknown>).file === "string" &&
    (result.paste as Record<string, unknown>).link === true &&
    (result.paste as Record<string, unknown>).shown === true &&
    result.defaultImageFolder === true &&
    typeof result.position === "object" &&
    (result.position as Record<string, unknown>).link === true &&
    (result.position as Record<string, unknown>).float === "right" &&
    typeof result.bookPdf === "object" &&
    typeof (result.bookPdf as Record<string, unknown>).path === "string" &&
    typeof result.bookPdfCheck === "object" &&
    Number((result.bookPdf as Record<string, unknown>).pages) > 1 &&
    (result.bookPdfCheck as Record<string, unknown>).pages === (result.bookPdf as Record<string, unknown>).pages &&
    typeof result.bookFilesCheck === "object" &&
    (result.bookFilesCheck as Record<string, unknown>).epubFirst === true &&
    Number((result.bookFilesCheck as Record<string, unknown>).epubSections) > 1 &&
    (result.bookFilesCheck as Record<string, unknown>).epubSpine === (result.bookFilesCheck as Record<string, unknown>).epubSections &&
    (result.bookFilesCheck as Record<string, unknown>).epubNav === true &&
    Number((result.bookFilesCheck as Record<string, unknown>).epubImages) > 0 &&
    (result.bookFilesCheck as Record<string, unknown>).epubFonts === 3 &&
    (result.bookFilesCheck as Record<string, unknown>).docxText === true &&
    Number((result.bookFilesCheck as Record<string, unknown>).docxImages) > 0 &&
    typeof result.masterCheck === "object" &&
    ((result.masterCheck as Record<string, unknown>).page as Record<string, unknown> | undefined)?.title === "Mesa do Smoke" &&
    ((result.masterCheck as Record<string, unknown>).page as Record<string, unknown> | undefined)?.canvas === true &&
    ((result.masterCheck as Record<string, unknown>).page as Record<string, unknown> | undefined)?.remote === true &&
    (result.masterCheck as Record<string, unknown>).second === 409 &&
    (result.masterCheck as Record<string, unknown>).put === 200 &&
    (result.masterCheck as Record<string, unknown>).blocked === 403 &&
    (result.masterCheck as Record<string, unknown>).desktopToken === true &&
    (result.masterCheck as Record<string, unknown>).oldKey === 404 &&
    typeof result.migration === "object" &&
    (result.migration as Record<string, unknown>).outcome === "Migração concluída" &&
    (result.migration as Record<string, unknown>).map === true &&
    (result.migration as Record<string, unknown>).statblock === true &&
    (result.migration as Record<string, unknown>).encounter === true &&
    (result.migration as Record<string, unknown>).date === true &&
    (result.migration as Record<string, unknown>).calendar === true &&
    (result.migration as Record<string, unknown>).encounterRows === 2 &&
    (result.migration as Record<string, unknown>).again === true &&
    result.bookImportPreview === true &&
    result.bookImport === true
    && typeof result.touch === "object" && Object.values(result.touch as Record<string, unknown>).length === 6 && Object.values(result.touch as Record<string, unknown>).every(value => value === true)
    && typeof result.editorClick === "object" && Object.values(result.editorClick as Record<string, unknown>).length === 4 && Object.values(result.editorClick as Record<string, unknown>).every(value => value === true)
    && (result.writeCheck === null || (result.writeCheck as { ok?: unknown } | undefined)?.ok === true)
  )
}
