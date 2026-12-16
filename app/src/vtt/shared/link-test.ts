import type { LinkTestResult } from "./ipc"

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
