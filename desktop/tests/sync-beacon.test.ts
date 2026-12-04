import { createSocket } from "node:dgram"
import { afterEach, describe, expect, it } from "vitest"
import { broadcastTargets, SyncBeacon } from "../src/main/sync/beacon"

const beacons: SyncBeacon[] = []
afterEach(async () => { for (const beacon of beacons.splice(0)) await beacon.close() })

/** Uma porta UDP livre agora. */
async function freePort(): Promise<number> {
  const socket = createSocket("udp4")
  await new Promise<void>(resolve => socket.bind(0, "127.0.0.1", resolve))
  const { port } = socket.address()
  await new Promise<void>(resolve => socket.close(() => resolve()))
  return port
}

const until = async (test: () => boolean) => {
  for (let i = 0; i < 100 && !test(); i++) await new Promise(resolve => setTimeout(resolve, 20))
}

async function pair() {
  const [hearing, sending] = [await freePort(), await freePort()]
  const heard: { text: string; host: string }[] = []
  const ear = new SyncBeacon({ port: hearing, targets: () => [], onMessage: (text, host) => heard.push({ text, host }) })
  const mouth = new SyncBeacon({ port: sending, targetPort: hearing, targets: () => ["127.0.0.1"], interval: 50, onMessage: () => undefined })
  beacons.push(ear, mouth)
  return { ear, mouth, heard, hearing }
}

describe("farol UDP da sincronização", () => {
  it("anuncia a mensagem do núcleo e o outro lado ouve com o IP de quem mandou", async () => {
    const { ear, mouth, heard } = await pair()
    await ear.hear(true)
    await mouth.announce('{"runas":"sync"}')
    await until(() => heard.length > 0)
    expect(heard[0]).toEqual({ text: '{"runas":"sync"}', host: "127.0.0.1" })
  })

  it("repete o anúncio e para quando a mensagem vira nula", async () => {
    const { ear, mouth, heard } = await pair()
    await ear.hear(true)
    await mouth.announce("oi")
    await until(() => heard.length >= 3)
    expect(heard.length).toBeGreaterThanOrEqual(3)
    await mouth.announce(null)
    await new Promise(resolve => setTimeout(resolve, 80))
    const count = heard.length
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(heard.length).toBe(count)
  })

  it("não entrega nada com o ouvido desligado e descarta datagrama grande demais", async () => {
    const { ear, mouth, heard, hearing } = await pair()
    await mouth.announce("antes de ouvir")
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(heard).toEqual([])
    await mouth.announce(null)
    await ear.hear(true)
    const raw = createSocket("udp4")
    await new Promise<void>(resolve => raw.send(Buffer.alloc(2000, 120), hearing, "127.0.0.1", () => resolve()))
    raw.close()
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(heard).toEqual([])
  })

  it("recusa anunciar uma mensagem maior que um datagrama do farol", async () => {
    const { mouth } = await pair()
    await expect(mouth.announce("x".repeat(2000))).rejects.toThrow("grande demais")
  })

  it("manda para o broadcast geral e o dirigido de cada interface da rede local ou da VPN", () => {
    const targets = broadcastTargets({
      wlan0: [{ address: "192.168.0.12", netmask: "255.255.255.0", family: "IPv4", mac: "", internal: false, cidr: null }],
      tailscale0: [{ address: "100.101.102.103", netmask: "255.192.0.0", family: "IPv4", mac: "", internal: false, cidr: null }],
      eth1: [{ address: "200.10.20.30", netmask: "255.255.255.0", family: "IPv4", mac: "", internal: false, cidr: null }],
      lo: [{ address: "127.0.0.1", netmask: "255.0.0.0", family: "IPv4", mac: "", internal: true, cidr: null }],
    })
    expect(targets).toEqual(["255.255.255.255", "192.168.0.255", "100.127.255.255"])
  })
})
