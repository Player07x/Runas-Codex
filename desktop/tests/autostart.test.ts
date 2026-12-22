import { mkdtemp, readFile, rm, stat, writeFile, mkdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { AUTOSTART_MARK, autostartCommand, autostartEntry, autostartFile, LinuxAutostart } from "../src/main/autostart"

describe("abrir com o sistema no Linux", () => {
  let base: string
  let file: string
  beforeEach(async () => {
    base = await mkdtemp(join(tmpdir(), "runas-autostart-"))
    file = join(base, "autostart", "runas-codex.desktop")
  })
  afterEach(() => rm(base, { recursive: true, force: true }))

  it("fica em ~/.config/autostart, ou no XDG_CONFIG_HOME da pessoa", () => {
    expect(autostartFile({}, "/home/ana")).toBe("/home/ana/.config/autostart/runas-codex.desktop")
    expect(autostartFile({ XDG_CONFIG_HOME: "/dados/config" }, "/home/ana")).toBe("/dados/config/autostart/runas-codex.desktop")
    // Caminho relativo não vale pelo padrão do XDG.
    expect(autostartFile({ XDG_CONFIG_HOME: "config" }, "/home/ana")).toBe("/home/ana/.config/autostart/runas-codex.desktop")
  })

  it("chama o .deb pelo nome e o AppImage pelo caminho, com as aspas do .desktop", () => {
    expect(autostartCommand({})).toBe("runas-codex")
    expect(autostartCommand({ APPIMAGE: "/home/ana/Apps/Runas-Codex.AppImage" })).toBe("/home/ana/Apps/Runas-Codex.AppImage")
    expect(autostartCommand({ APPIMAGE: "/home/ana/Meus Apps/Runas 100%.AppImage" })).toBe('"/home/ana/Meus Apps/Runas 100%%.AppImage"')
    // `$` dentro das aspas leva `\`, e a barra dobra porque o valor do .desktop é texto.
    expect(autostartCommand({ APPIMAGE: "/home/ana/a$b.AppImage" })).toBe('"/home/ana/a\\\\$b.AppImage"')
    expect(() => autostartCommand({ APPIMAGE: "/home/ana/a\nb" })).toThrow()
  })

  it("liga com --bandeja e a marca do app, e desliga apagando o arquivo", async () => {
    const autostart = new LinuxAutostart(file, "runas-codex")
    expect(await autostart.status()).toEqual({ supported: true, enabled: false })
    expect(await autostart.set(true)).toEqual({ supported: true, enabled: true })
    const text = await readFile(file, "utf8")
    expect(text).toContain("Exec=runas-codex --bandeja")
    expect(text).toContain(AUTOSTART_MARK)
    expect((await stat(file)).mode & 0o777).toBe(0o644)
    expect(await autostart.status()).toEqual({ supported: true, enabled: true })
    expect(await autostart.set(false)).toEqual({ supported: true, enabled: false })
    await expect(stat(file)).rejects.toThrow()
  })

  it("não troca nem apaga um runas-codex.desktop que a pessoa criou", async () => {
    await mkdir(join(base, "autostart"), { recursive: true })
    const mine = "[Desktop Entry]\nType=Application\nExec=runas-codex --algo-meu\n"
    await writeFile(file, mine)
    const autostart = new LinuxAutostart(file, "runas-codex")
    expect(await autostart.status()).toMatchObject({ supported: true, enabled: false, reason: expect.stringContaining("criado fora do app") })
    await expect(autostart.set(true)).rejects.toThrow("criado fora do app")
    expect(await autostart.set(false)).toMatchObject({ enabled: false })
    await autostart.refresh()
    expect(await readFile(file, "utf8")).toBe(mine)
  })

  it("ao abrir, aponta de novo para o AppImage que mudou de lugar", async () => {
    await new LinuxAutostart(file, "/antigo/Runas.AppImage").set(true)
    await new LinuxAutostart(file, "/novo/Runas.AppImage").refresh()
    expect(await readFile(file, "utf8")).toBe(autostartEntry("/novo/Runas.AppImage"))
  })

  it("ao abrir sem a opção ligada, não cria nada", async () => {
    await new LinuxAutostart(file, "runas-codex").refresh()
    await expect(stat(file)).rejects.toThrow()
  })
})
