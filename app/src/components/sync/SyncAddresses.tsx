import { useState, type FormEvent } from "react"
import { CircleAlert, CircleCheck, Keyboard, Plus, PlugZap, RefreshCw, X } from "lucide-react"
import type { ConnectionTest } from "../../core/sync/connection"
import type { PeerStatus } from "../../core/sync/service"
import { FormField, FormGrid } from "../kit/FormField"
import { reasonText } from "../ui"
import { useSync } from "./SyncProvider"
import "./sync.css"

/**
 * U130: os endereços de um par nas opções do aparelho (Configurações › Sincronização) e o campo “Pelo endereço” do
 * pareamento. O núcleo (`SyncService`) confere as faixas, testa e guarda; aqui só a tela.
 */

type Origin = "farol" | "lembrado" | "digitado"
const ORIGIN: Record<Origin, string> = { farol: "do farol, agora", lembrado: "respondeu antes", digitado: "digitado" }

/** O do farol primeiro, depois os que já responderam e os digitados: a mesma ordem da rodada. */
export function addressRows(peer: PeerStatus): { address: string; origin: Origin }[] {
  const manual = peer.manual ?? []
  const rows: { address: string; origin: Origin }[] = []
  // Um digitado que também respondeu aparece uma vez só, como digitado (é o que a pessoa pode remover).
  const seen = new Set<string>(manual)
  const push = (address: string, origin: Origin) => { if (!seen.has(address)) { seen.add(address); rows.push({ address, origin }) } }
  if (peer.online && peer.address) push(peer.address, peer.addresses.includes(peer.address) ? "lembrado" : "farol")
  for (const address of peer.addresses) push(address, "lembrado")
  for (const address of manual) rows.push({ address, origin: "digitado" })
  return rows
}

type TestState = ConnectionTest | "testing"

function TestLine({ state }: { state: TestState | undefined }) {
  if (!state) return null
  if (state === "testing") return <span className="sync-status run small"><RefreshCw size={14} className="sync-spin" aria-hidden="true" /> Testando…</span>
  const Icon = state.ok ? CircleCheck : CircleAlert
  return (
    <span className={`sync-address-result ${state.ok ? "ok" : "err"}`}>
      <Icon size={14} aria-hidden="true" />
      <span>{state.message}{state.via ? <span className="faint"> (por {state.via})</span> : null}</span>
    </span>
  )
}

/** Endereços conhecidos de um par, com “Testar conexão”, remover os digitados e acrescentar outro. */
export function PeerAddresses({ peer }: { peer: PeerStatus }) {
  const { service } = useSync()
  const [text, setText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [tests, setTests] = useState<Record<string, TestState>>({})
  const [testingAll, setTestingAll] = useState(false)
  if (!service) return null
  const rows = addressRows(peer)

  const test = async (address: string) => {
    setTests((current) => ({ ...current, [address]: "testing" }))
    const result = await service.testConnection(peer.device, address).catch((reason: unknown): ConnectionTest => ({ address, ok: false, problem: "answer", message: reasonText(reason) }))
    setTests((current) => ({ ...current, [address]: result }))
  }
  const testAll = async () => {
    setTestingAll(true)
    try { for (const row of rows) await test(row.address) } finally { setTestingAll(false) }
  }
  const add = async (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim() || adding) return
    setAdding(true)
    setError(null)
    try {
      const address = await service.addAddress(peer.device, text)
      setText("")
      await test(address)
    } catch (reason) {
      setError(reasonText(reason))
    } finally {
      setAdding(false)
    }
  }
  const remove = (address: string) => {
    setTests(({ [address]: _removed, ...rest }) => { void _removed; return rest })
    service.removeAddress(peer.device, address).catch((reason: unknown) => setError(reasonText(reason)))
  }

  return (
    <div className="sync-addresses">
      <div className="sync-addresses-head">
        <div>
          <span className="small" style={{ fontWeight: 650 }}>Endereços</span>
          <span className="tiny faint">O app tenta primeiro o do farol, depois o último que funcionou e, por fim, os digitados.</span>
        </div>
        <button className="btn sm" disabled={!rows.length || testingAll} onClick={() => void testAll()}>
          <PlugZap size={14} aria-hidden="true" /> Testar conexão
        </button>
      </div>
      {rows.length ? (
        <ul className="sync-address-list" aria-label={`Endereços de ${peer.name}`}>
          {rows.map((row) => (
            <li key={`${row.origin}:${row.address}`}>
              <div className="sync-address-line">
                <code>{row.address}</code>
                <span className="tiny faint">{ORIGIN[row.origin]}</span>
                {row.origin === "digitado" && (
                  <button className="btn sm ghost" aria-label={`Remover ${row.address}`} onClick={() => remove(row.address)}>
                    <X size={14} aria-hidden="true" /> Remover
                  </button>
                )}
              </div>
              <div aria-live="polite"><TestLine state={tests[row.address]} /></div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="tiny faint">Nenhum ainda.</p>
      )}
      <form className="sync-address-add" onSubmit={(event) => void add(event)} noValidate>
        <FormGrid columns={1}>
          <FormField label="Acrescentar um endereço" error={error ?? undefined} hint="O IP ou o nome do aparelho, com a porta se não for a 30210. Para a VPN pessoal ou uma rede que não deixa os aparelhos se acharem.">
            {(control) => (
              <div className="sync-address-input">
                <input
                  id={control.id}
                  className="input"
                  value={text}
                  onChange={(event) => { setText(event.target.value); setError(null) }}
                  placeholder="100.101.102.103 ou notebook.local"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  inputMode="url"
                  aria-describedby={control.describedBy}
                  aria-invalid={control.invalid}
                />
                <button className="btn sm" type="submit" disabled={!text.trim() || adding}>
                  {adding ? <RefreshCw size={14} className="sync-spin" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Acrescentar
                </button>
              </div>
            )}
          </FormField>
        </FormGrid>
      </form>
    </div>
  )
}

/**
 * “Pelo endereço” no “Adicionar aparelho” (U130): para a VPN pessoal ou redes sem farol. Este aparelho vira convidado
 * de quem estiver no endereço; o código de 6 dígitos nas duas telas confirma que é o aparelho certo.
 */
export function PairByAddress({ own }: { own: string[] }) {
  const { service } = useSync()
  const [text, setText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!service) return null
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true)
    setError(null)
    try { await service.pairAddress(text) } catch (reason) { setError(reasonText(reason)) } finally { setBusy(false) }
  }
  const shown = own.map((address) => address.replace(/:30210$/, ""))
  return (
    <section aria-labelledby="sync-typed-title">
      <strong id="sync-typed-title" className="row"><Keyboard size={16} aria-hidden="true" /> Pelo endereço</strong>
      <p className="tiny muted">Para a VPN pessoal ou uma rede que não deixa os aparelhos se acharem. Digite o endereço que o outro aparelho mostra nesta mesma tela.</p>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <FormGrid columns={1}>
          <FormField label="Endereço do outro aparelho" error={error ?? undefined} hint="O IP ou o nome, com a porta se não for a 30210 (por exemplo, 192.168.0.12, 100.101.102.103 ou notebook.local:30211).">
            {(control) => (
              <div className="sync-address-input">
                <input
                  id={control.id}
                  className="input"
                  value={text}
                  onChange={(event) => { setText(event.target.value); setError(null) }}
                  placeholder="100.101.102.103"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  inputMode="url"
                  aria-describedby={control.describedBy}
                  aria-invalid={control.invalid}
                />
                <button className="btn sm" type="submit" disabled={!text.trim() || busy}>Parear</button>
              </div>
            )}
          </FormField>
        </FormGrid>
      </form>
      <p className="tiny faint">
        {shown.length ? <>Este aparelho: <span className="sync-own-addresses">{shown.join(" · ")}</span>. Pela VPN pessoal, ligue “Aceitar a VPN pessoal” nos dois.</> : "Este aparelho não tem endereço na rede local agora. Pela VPN pessoal, ligue “Aceitar a VPN pessoal” nos dois."}
      </p>
    </section>
  )
}
