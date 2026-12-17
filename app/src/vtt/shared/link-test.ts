import type { LinkTestResult, PublicAction, PublicPending } from "./ipc"

// O nome *.trycloudflare.com só existe alguns segundos depois de o túnel abrir. Perguntado antes, o DNS responde “não
// existe” e guarda essa resposta por até 60 s (TTL negativo do SOA de trycloudflare.com): nesse minuto, testar de novo
// falha na hora sem perguntar à Cloudflare. O erro chega com textos diferentes no Android e no Electron.
const DNS_NOT_FOUND = /unable to resolve host|no address associated|ENOTFOUND|EAI_NONAME|EAI_AGAIN|getaddrinfo/i

export function isDnsNotFound(error: string | undefined): boolean {
  return error !== undefined && DNS_NOT_FOUND.test(error)
}

/** O texto do painel depois do “Testar link”. */
export function linkTestMessage(result: LinkTestResult): string {
  if (result.cause === "nome-inexistente") return "A Cloudflare não publicou o endereço deste link: o próprio DNS dela responde que o nome não existe, então ninguém consegue abri-lo. Não é a sua rede. Se o navegador mostrar “Sua conexão não é particular”, é o seu provedor respondendo por um nome que não existe. Gere um link novo; se continuar, use o Tailscale Funnel como saída do link público."
  if (result.cause === "certificado") return "Quem respondeu não foi o servidor do link: o certificado não confere. Isso costuma ser o provedor de internet completando um nome que o DNS dele não achou. Teste de novo daqui a um minuto; se continuar, gere um link novo ou use o Tailscale Funnel."
  if (result.cause === "dns-local") return "O link funciona pela internet, mas o DNS deste computador ainda não vê o endereço (ele guarda a resposta “não existe” por até um minuto). Os jogadores já podem abrir; teste de novo daqui a um minuto."
  if (result.ok) return `O link responde: ${result.ms} ms do seu computador até a mesa, passando pelo túnel. Se um jogador ainda não abrir, o bloqueio está na rede dele: alguns provedores, DNS de filtro e antivírus barram trycloudflare.com. Peça para testar em dados móveis ou com o DNS 1.1.1.1.`
  if (result.status === 530) return "A Cloudflare respondeu, mas não tem um túnel ligado a este endereço agora (erro 530): o túnel fechou ou a borda dela ainda não o conhece. Gere um link novo; se continuar, use o Tailscale Funnel como saída do link público."
  if (isDnsNotFound(result.error)) return "O endereço do link ainda não existe para o DNS deste aparelho. Um link novo leva alguns segundos para ser publicado, e o aparelho guarda a resposta “não existe” por até um minuto: tente de novo daqui a um minuto. Se continuar, confira a internet deste aparelho."
  return `O link não respondeu: ${(result.error ?? "erro desconhecido").replace(/\.$/, "")}.`
}

/**
 * A espera pelo endereço do link público (15/12/2026): o túnel abriu, e a Cloudflare leva minutos para publicar o nome.
 * O painel diz há quanto tempo e que o link aparece sozinho.
 */
/** O que o painel pede enquanto o Tailscale espera a pessoa no navegador. */
export function publicActionMessage(action: PublicAction): string {
  return action.kind === "tailscale-login"
    ? "Para o link pelo Tailscale, entre numa conta Tailscale (gratuita; dá para usar a do Google, Microsoft ou GitHub). Abra a página abaixo, entre e volte: o link aparece aqui sozinho. Isso só acontece na primeira vez."
    : "Falta ligar o Funnel na sua rede Tailscale. Abra a página abaixo, confirme o que ela pede (HTTPS e Funnel) e volte: o link aparece aqui sozinho."
}

export function publicPendingMessage(pending: PublicPending, now: number, tailscale: boolean): string {
  const minutes = Math.floor(Math.max(0, now - pending.since) / 60_000)
  const elapsed = minutes < 1 ? "há menos de 1 min" : `há ${minutes} min`
  return `O túnel já abriu; falta a Cloudflare publicar o endereço dele (esperando ${elapsed}). Desde 15/12 isso tem levado de 2 a 20 minutos. O link e o QR aparecem aqui sozinhos, e a sala na rede local funciona enquanto isso.${tailscale ? " Com pressa: escolha o Tailscale Funnel em “Saída do link público”." : ""}`
}

/** Quanto esperar o endereço de um túnel novo existir na internet (a Cloudflare leva de 2 a 20 min desde 15/12/2026). */
export const PUBLIC_NAME_WAIT_MS = 25 * 60_000
/** De quanto em quanto tempo conferir o link durante a espera. */
export const PUBLIC_NAME_INTERVAL_MS = 5000
export const PUBLIC_NAME_TIMEOUT_MESSAGE = "A Cloudflare não publicou o endereço do túnel em 25 minutos: o túnel conectou, mas o link não passou a abrir. Não é a sua rede. Gere o link de novo mais tarde. A sala na rede local continua funcionando."

