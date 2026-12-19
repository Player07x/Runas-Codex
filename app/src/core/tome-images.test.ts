import { describe, expect, it } from "vitest"
import { createMemoryPlatform } from "../platform/memory-platform"
import { VaultIndex } from "./vault-index"
import { chapterImagePaths, loadTomeImages, tomeImageFileName, tomeImagePath, type ImageUrls } from "./tome-images"

// Um PNG de 3 × 2 px (só o cabeçalho e o IHDR bastam para ler o tamanho).
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 3, 0, 0, 0, 2, 8, 6, 0, 0, 0, 0, 0, 0, 0,
])
const OUTRO = new Uint8Array([...PNG.slice(0, 19), 9, ...PNG.slice(20)])
const CAPITULO = "Livros/Exemplo/Capitulo 1.md"

async function cofre(files: Record<string, string | Uint8Array>) {
  const platform = createMemoryPlatform()
  const index = new VaultIndex()
  for (const [path, data] of Object.entries(files)) {
    if (typeof data === "string") index.set(await platform.writeText(path, data, null), data)
    else index.set(await platform.writeBinary(path, data, null))
  }
  return { platform, index }
}

function urlsFalsas() {
  let n = 0
  const vivas = new Set<string>()
  const urls: ImageUrls = {
    create: (_bytes, type) => { const url = `blob:teste/${++n}?${type}`; vivas.add(url); return url },
    revoke: (url) => { vivas.delete(url) },
  }
  return { urls, vivas }
}

describe("imagens do cofre no Tome", () => {
  it("acha as imagens que o capítulo embute, pelo nome curto, pelo caminho e por link Markdown", async () => {
    const { index } = await cofre({
      [CAPITULO]: "",
      "Anexos/Mapa da costa.png": PNG,
      "Livros/Exemplo/selo.png": PNG,
      "Outra nota.md": "",
    })
    const md = "# Teste\n\n![[Mapa da costa.png|300]]\n\n![selo](selo.png)\n\n![[Outra nota]]\n\n![forma](data:image/svg+xml;base64,PHN2Zy8+)\n\n![[Mapa da costa.png]]\n"
    expect(chapterImagePaths(index, md, CAPITULO).sort()).toEqual(["Anexos/Mapa da costa.png", "Livros/Exemplo/selo.png"])
    expect(tomeImagePath(index, "Mapa%20da%20costa.png", CAPITULO)).toBe("Anexos/Mapa da costa.png")
    expect(tomeImagePath(index, "Anexos/Mapa da costa.png", CAPITULO)).toBe("Anexos/Mapa da costa.png")
    expect(tomeImagePath(index, "selo.png", CAPITULO)).toBe("Livros/Exemplo/selo.png")
    expect(tomeImagePath(index, "Outra nota", CAPITULO)).toBeNull()
    expect(tomeImagePath(index, "data:image/png;base64,AAAA", CAPITULO)).toBeNull()
    expect(tomeImagePath(index, "nao-existe.png", CAPITULO)).toBeNull()
  })

  it("lê as imagens com o tamanho do arquivo, pula a que não abre e solta as URLs ao fechar", async () => {
    const { platform, index } = await cofre({ [CAPITULO]: "", "Anexos/a.png": PNG, "Anexos/b.png": PNG })
    const { urls, vivas } = urlsFalsas()
    const ler = (path: string) => path.endsWith("b.png") ? Promise.reject(new Error("sem permissão")) : platform.readBinary(path)
    const imagens = await loadTomeImages(index, "![[a.png]] ![[b.png]]", CAPITULO, ler, urls)
    expect(imagens.resolve("a.png")).toMatchObject({ largura: 3, altura: 2 })
    expect(imagens.resolve("b.png")).toBeUndefined()
    expect(vivas.size).toBe(1)
    imagens.dispose()
    expect(vivas.size).toBe(0)
    expect(imagens.resolve("a.png")).toBeUndefined()
  })

  it("conhece a imagem inserida e reconhece os mesmos bytes", async () => {
    const { platform, index } = await cofre({ [CAPITULO]: "", "Anexos/a.png": PNG })
    const { urls } = urlsFalsas()
    const imagens = await loadTomeImages(index, "![[a.png]]", CAPITULO, (p) => platform.readBinary(p), urls)
    index.set(await platform.writeBinary("Anexos/nova.png", OUTRO, null))
    imagens.add("Anexos/nova.png", OUTRO)
    expect(imagens.resolve("nova.png")).toMatchObject({ largura: 9, altura: 2 })
    expect(imagens.sameAs(PNG)).toBe("Anexos/a.png")
    expect(imagens.sameAs(OUTRO)).toBe("Anexos/nova.png")
    expect(imagens.sameAs(new Uint8Array([1, 2, 3]))).toBeUndefined()
  })

  it("dá nome de imagem colada à imagem sem nome", () => {
    const agora = new Date(2026, 11, 19, 15, 30, 12)
    expect(tomeImageFileName("Mapa.webp", "image/webp", agora)).toBe("Mapa.webp")
    expect(tomeImageFileName("image.png", "image/png", agora)).toBe("Imagem colada 20261219153012.png")
    expect(tomeImageFileName("", "image/jpeg", agora)).toBe("Imagem colada 20261219153012.jpg")
  })
})
