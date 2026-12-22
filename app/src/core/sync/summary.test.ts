import { describe, expect, it } from "vitest"
import type { PeerStatus, SyncStatus } from "./service"
import { deletionFolder, pauseOutcome, pauseText, syncAt, syncErrorKey, syncSummary, syncWhen } from "./summary"
import type { DeviceId } from "./types"

// Horas locais: o texto sai no fuso de quem usa, então o teste monta as datas no fuso da máquina.
const NOW = new Date(2026, 11, 3, 14, 32).getTime()
const MINUTE = 60_000

function peer(name: string, extra: Partial<PeerStatus> = {}): PeerStatus {
  return {
    device: `id-${name}` as DeviceId,
    name,
    platform: "linux",
    addresses: [],
    pairedAt: 0,
    lastSync: NOW - 2 * MINUTE,
    online: true,
    address: null,
    syncing: false,
    error: null,
    paused: null,
    last: null,
    ...extra,
  }
}

function status(peers: PeerStatus[]): SyncStatus {
  return {
    identity: { device: "id-aqui" as DeviceId, name: "Este", platform: "linux" },
    folder: "pasta",
    auto: true,
    listening: true,
    peers,
    discovered: [],
    pairing: null,
    problems: [],
  }
}

describe("linha de estado da sincronização (U128)", () => {
  it("diz o dia em palavras: hoje, ontem ou a data", () => {
    expect(syncAt(new Date(2026, 11, 3, 9, 5).getTime(), NOW)).toBe("hoje às 09:05")
    expect(syncAt(new Date(2026, 11, 2, 22, 10).getTime(), NOW)).toBe("ontem às 22:10")
    expect(syncAt(new Date(2026, 10, 28, 8, 0).getTime(), NOW)).toBe("28/11 às 08:00")
  })

  it("conta minutos na primeira hora e depois passa ao horário", () => {
    expect(syncWhen(NOW - 20_000, NOW)).toBe("agora")
    expect(syncWhen(NOW - 5 * MINUTE, NOW)).toBe("há 5 min")
    expect(syncWhen(NOW - 90 * MINUTE, NOW)).toBe("hoje às 13:02")
  })

  it("sem aparelho pareado não há linha", () => {
    expect(syncSummary(null, NOW)).toBeNull()
    expect(syncSummary(status([]), NOW)).toBeNull()
  })

  it("em dia: há quanto tempo e com quem; quem está fora da rede aparece pelo nome", () => {
    expect(syncSummary(status([peer("Celular")]), NOW)).toEqual({ tone: "ok", title: "Sincronizado", detail: "há 2 min · Celular", attention: false })
    expect(syncSummary(status([peer("Celular"), peer("Notebook")]), NOW)?.detail).toBe("há 2 min · 2 aparelhos")
    expect(syncSummary(status([peer("Celular", { online: false }), peer("Notebook")]), NOW)?.detail).toBe("há 2 min · Celular fora da rede")
    expect(syncSummary(status([peer("Celular", { lastSync: new Date(2026, 11, 2, 22, 10).getTime() })]), NOW)?.detail).toBe("ontem às 22:10 · Celular")
  })

  it("ninguém por perto: fica cinza e diz até quando está em dia", () => {
    const summary = syncSummary(status([peer("Celular", { online: false, lastSync: new Date(2026, 11, 2, 22, 10).getTime() })]), NOW)
    expect(summary).toEqual({ tone: "off", title: "Nenhum aparelho por perto", detail: "Em dia até ontem às 22:10", attention: false })
  })

  it("rodada em andamento nomeia os pares", () => {
    const summary = syncSummary(status([peer("Celular", { syncing: true }), peer("Notebook", { syncing: true }), peer("Tablet", { syncing: true })]), NOW)
    expect(summary).toMatchObject({ tone: "run", title: "Sincronizando", detail: "com Celular, Notebook e Tablet", attention: false })
  })

  it("par sem a primeira rodada pede a prévia", () => {
    expect(syncSummary(status([peer("Celular"), peer("Notebook", { lastSync: null })]), NOW)).toEqual({ tone: "warn", title: "Falta a primeira rodada", detail: "com Notebook: veja a prévia", attention: true })
  })

  it("a ordem é a de quem mais precisa da pessoa: pausa, erro, rodada, primeira rodada", () => {
    const paused = peer("Notebook", { paused: ["a.md"] })
    const failing = peer("Celular", { error: "Conexão recusada" })
    const syncing = peer("Tablet", { syncing: true })
    const fresh = peer("Novo", { lastSync: null })
    expect(syncSummary(status([fresh, syncing, failing, paused]), NOW)).toEqual({ tone: "warn", title: "Pausado", detail: "Notebook mandaria 1 arquivo para a lixeira", attention: true })
    expect(syncSummary(status([fresh, syncing, failing]), NOW)).toMatchObject({ tone: "err", title: "Não sincronizou com Celular", detail: "Conexão recusada", attention: true })
    expect(syncSummary(status([fresh, syncing]), NOW)?.title).toBe("Sincronizando")
    expect(syncSummary(status([peer("Notebook", { paused: ["a.md", "b.md", "c.md"] })]), NOW)?.detail).toBe("Notebook mandaria 3 arquivos para a lixeira")
  })

  it("um erro antigo não esconde a rodada que está tentando de novo", () => {
    expect(syncSummary(status([peer("Celular", { error: "Conexão recusada", syncing: true })]), NOW)?.tone).toBe("run")
  })

  it("erro dispensado: o par conta como fora da rede e a linha fica calma até o erro mudar", () => {
    const celular = peer("Celular", { error: "Celular não respondeu." })
    const aviso = syncSummary(status([celular]), NOW)
    expect(aviso).toMatchObject({ tone: "err", attention: true, dismissKey: syncErrorKey(celular) })
    const calmo = syncSummary(status([celular]), NOW, null, new Set([aviso!.dismissKey!]))
    expect(calmo).toMatchObject({ tone: "off", title: "Nenhum aparelho por perto", attention: false })
    expect(calmo?.dismissKey).toBeUndefined()
    // Outro erro do mesmo par avisa de novo.
    expect(syncSummary(status([{ ...celular, error: "Celular está com outro cofre aberto." }]), NOW, null, new Set([aviso!.dismissKey!]))?.tone).toBe("err")
    // A pausa não se dispensa.
    expect(syncSummary(status([{ ...celular, paused: ["a.md"] }]), NOW, null, new Set([aviso!.dismissKey!]))?.title).toBe("Pausado")
  })

  it("mesa aberta com mudanças esperando: diz qual mesa recebe ao fechar", () => {
    const mesa = { title: "Ruínas de Kael", folder: ".runas/mesas/ruinas-de-kael-1a2b3c4d/" }
    const esperando = peer("Desktop", { last: { applied: 3, deferred: 1, failed: [], postponed: [".runas/mesas/ruinas-de-kael-1a2b3c4d/cenas/c1.json"] } })
    expect(syncSummary(status([esperando]), NOW, mesa)).toEqual({ tone: "run", title: "Mesa aberta", detail: "“Ruínas de Kael” recebe ao fechar", attention: false, icon: "mesa" })
    // Mesa fechada, ou aberta sem nada esperando: a linha volta ao normal.
    expect(syncSummary(status([esperando]), NOW)?.title).toBe("Sincronizado")
    expect(syncSummary(status([peer("Desktop")]), NOW, mesa)?.title).toBe("Sincronizado")
    // A pausa e a rodada vêm antes.
    expect(syncSummary(status([{ ...esperando, syncing: true }]), NOW, mesa)?.title).toBe("Sincronizando")
  })

  it("pausa: diz quantos arquivos e a pasta onde está quase tudo", () => {
    const reinos = Array.from({ length: 60 }, (_, n) => `Wikis/Reinos/Reino ${n}.md`)
    const paths = [...reinos, "Notas/a.md", "Notas/b.md", "Notas/c.md"]
    expect(deletionFolder(paths)).toEqual({ folder: "Wikis/Reinos", all: false })
    expect(deletionFolder(reinos)).toEqual({ folder: "Wikis/Reinos", all: true })
    expect(deletionFolder(["a.md", "Notas/b.md"])).toBeNull()
    expect(pauseText(paths)).toBe("A sincronização mandaria 63 arquivos para a lixeira, quase todos de Wikis/Reinos. Pode ter sido de propósito, ou uma pasta apagada por engano no outro aparelho. O resto continua sincronizando; só essas exclusões esperam você.")
    expect(pauseText(["Notas/a.md"])).toBe("A sincronização mandaria 1 arquivo para a lixeira. Pode ter sido de propósito, ou uma pasta apagada por engano no outro aparelho. O resto continua sincronizando; só essas exclusões esperam você.")
  })
})

describe("o que dizer depois de responder à pausa (1.11.1)", () => {
  const seen = ["Notas/a.md", "Notas/b.md"]
  it("sem pausa nem erro: deu certo", () => {
    expect(pauseOutcome(seen, { paused: null, error: null })).toEqual({ kind: "done" })
  })
  it("o erro da rodada vem antes da lista antiga, que continua guardada", () => {
    expect(pauseOutcome(seen, { paused: seen, error: "Notebook não respondeu." })).toEqual({ kind: "error", message: "Notebook não respondeu." })
  })
  it("“apagou mais coisa” só quando a lista nova traz caminho que a pessoa não viu", () => {
    expect(pauseOutcome(seen, { paused: [...seen, "Notas/c.md"], error: null })).toEqual({ kind: "more", added: 1 })
    expect(pauseOutcome(seen, { paused: ["Notas/b.md"], error: null })).toEqual({ kind: "still" })
  })
})
