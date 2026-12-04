import { parseAddress } from "./addresses"
import type { ConnectFailure } from "./shell"

/**
 * “Testar conexão” e endereço digitado (U130): os motivos de cada recusa e o que dizer à pessoa, em português. O
 * serviço (`service.ts`) faz o teste; aqui ficam só os textos, para as telas e os testes lerem a mesma coisa.
 */

/**
 * Por que o teste não passou. Além das falhas da casca (`ConnectFailure`): `invalid` = não é IP nem nome; `public` =
 * fora da rede local e da VPN; `vpn` = da VPN pessoal com a opção desligada; `name` = nome não encontrado; `self` = o
 * próprio aparelho; `certificate` = quem respondeu não é o par; `not-paired` = o par não reconhece este aparelho;
 * `their-address` = o par recusa o endereço deste; `folder` = outro cofre aberto lá; `protocol` = versão diferente;
 * `answer` = respondeu fora do formato ou com outro erro.
 */
export type ConnectionProblem = ConnectFailure | "invalid" | "public" | "vpn" | "name" | "self" | "certificate" | "not-paired" | "their-address" | "folder" | "protocol" | "answer"

export interface ConnectionTest {
  /** O endereço testado, como está na lista (IP ou nome, com a porta). */
  address: string
  ok: boolean
  problem: ConnectionProblem | null
  message: string
  /** O IP usado, quando o endereço era um nome. */
  via?: string
}

/** Como digitar o endereço, para a mensagem de erro e a dica da tela. */
export const TYPED_ADDRESS_HELP = "Digite o IP ou o nome do outro aparelho, com a porta se não for a 30210 (por exemplo, 192.168.0.12, 100.101.102.103 ou notebook.local:30211)."

const portOf = (address: string): string => String(parseAddress(address)?.port ?? 30210)

/**
 * A falha de conexão contada à pessoa. `other` é o nome do par; `null` quando ainda não se sabe quem está lá (parear
 * digitando o endereço).
 */
export function connectFailureMessage(failure: ConnectFailure, address: string, other: string | null, detail?: string): string {
  const who = other ?? "o outro aparelho", where = other ? `em ${other}` : "no outro aparelho"
  switch (failure) {
    case "address": return `${address} não é da rede local nem da VPN pessoal. A sincronização não sai da sua rede.`
    case "refused": return `${address} recusou a conexão: nada escuta nessa porta. Confira se ${who} está com o Runas-Codex aberto e se a porta é a que ele mostra.`
    case "timeout": return `${address} não respondeu. Pode ser um firewall bloqueando a porta ${portOf(address)} ${where} ou na rede, ou o aparelho desligado.`
    case "unreachable": return `${address} está fora do alcance desta rede. Confira se os dois estão na mesma rede ou ligados à VPN pessoal.`
    case "closed": return `${address} fechou a conexão antes de mostrar o certificado. ${capitalize(who)} pode estar recusando o endereço deste aparelho (a VPN pessoal está desligada lá?).`
    case "tls": return `Em ${address} responde outro programa, não a sincronização do Runas-Codex. Confira a porta.`
    case "network": return `Falha de rede com ${address}${detail ? ` (${detail})` : ""}.`
  }
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Quem respondeu no endereço não é o par: outro aparelho com esse IP agora, ou o par trocou de certificado. */
export const certificateMessage = (address: string, other: string): string =>
  `Quem respondeu em ${address} não é ${other}: o certificado é de outro aparelho. Se ${other} foi reinstalado, esqueça-o e pareie de novo.`
