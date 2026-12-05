import { describe, expect, it } from "vitest"
import { commonBase, MAX_ENTRIES, SHARDS, shardOf, stateBaseStore } from "./bases"

const v = (a: number, b = 0) => ({ ...(a ? { A: a } : {}), ...(b ? { B: b } : {}) })

describe("bases das notas", () => {
  it("espalha as notas em fatias e só grava as que mudaram", async () => {
    const saved = new Map<string, string>()
    const store = stateBaseStore(async name => saved.get(name) ?? null, async (name, text) => { saved.set(name, text) })
    await store.add("Notas/a.md", { version: v(1), text: "um" })
    await store.add("Notas/b.md", { version: v(1), text: "dois" })
    await store.flush()
    expect([...saved.keys()].sort()).toEqual([...new Set([shardOf("Notas/a.md"), shardOf("Notas/b.md")])].sort())
    expect(new Set(Array.from({ length: 500 }, (_, i) => shardOf(`n${i}.md`))).size).toBe(SHARDS)
    expect(shardOf("x.md")).toMatch(/^base-[0-9a-f]{2}$/)

    saved.clear()
    await store.add("Notas/a.md", { version: v(1), text: "um" })
    await store.flush()
    expect(saved.size).toBe(0) // nada mudou
  })

  it("relê o que gravou e ignora fatia estragada", async () => {
    const saved = new Map<string, string>()
    const store = stateBaseStore(async name => saved.get(name) ?? null, async (name, text) => { saved.set(name, text) })
    await store.add("a.md", { version: v(2, 1), text: "texto" })
    await store.flush()
    const again = stateBaseStore(async name => saved.get(name) ?? "{estragado", async () => undefined)
    expect(await again.get("a.md")).toEqual([{ version: v(2, 1), text: "texto" }])
    expect(await again.get("outra.md")).toEqual([])
  })

  it("guarda poucas versões por nota e escolhe a que os dois lados já viram", async () => {
    const store = stateBaseStore(async () => null, async () => undefined)
    for (let i = 1; i <= MAX_ENTRIES + 2; i++) await store.add("n.md", { version: v(i), text: `versão ${i}` })
    const entries = await store.get("n.md")
    expect(entries.map(entry => entry.text)).toEqual(["versão 3", "versão 4", "versão 5"])
    // O par recebeu a versão 4 e mudou; aqui já se está na 5 e mudou de novo.
    expect(commonBase(entries, v(6), v(4, 1))?.text).toBe("versão 4")
    // O par nunca recebeu nenhuma destas: sem base.
    expect(commonBase(entries, v(6), v(0, 3))).toBeUndefined()
  })
})
