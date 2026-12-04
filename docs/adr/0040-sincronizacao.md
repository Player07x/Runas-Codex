# ADR 0040 — Sincronizar os aparelhos pela rede local (atualização 1.10)

- **Status:** aceita (2026-12-03)
- **Atualiza:** a regra 6 do `AGENTS.md` e a seção 6 do `docs/02` (terceira exceção de rede). Reabre o item
  “Sincronizar aparelhos pela rede local” de `docs/01` (G.6), desmarcado em 14/10/2026.
- **Tarefa:** [`docs/tarefas/atualizacao-1.10.md`](../tarefas/atualizacao-1.10.md).

## Contexto

O João usa o app em três aparelhos (Linux, Windows e Android) e quer o mesmo cofre nos três. Até a 1.9 o app só
convivia com sincronizadores de fora (ADR 0031): o Syncthing pede outro programa em cada aparelho, e o app oficial
dele para Android foi descontinuado no fim de 2024. Os caminhos estudados no plano: direto pela rede local; o mesmo
por VPN pessoal; caixa na nuvem (WebDAV); Google Drive, Dropbox e OneDrive; servidor próprio; o túnel da sala. O
servidor próprio já tinha sido recusado pelo mesmo motivo na ADR 0032 (serviço hospedado, autenticação, guarda de
dados e custo). O túnel rápido muda de endereço a cada vez, então não serve para aparelhos se reencontrarem.

## Decisão

1. **Sincronização direta entre aparelhos pareados, só pela rede local e pela VPN pessoal** (decisão S1 do João,
   03/12). Não há nuvem, conta nem servidor no meio. A VPN pessoal (Tailscale, ZeroTier) entra como endereço extra:
   a faixa 100.64.0.0/10 só é aceita com a opção ligada; as faixas privadas já são aceitas como rede local.
2. **Terceira exceção da regra 6.** Além da sala do VTT e da consulta de versões, o app conversa com os próprios
   aparelhos pareados: HTTPS com TLS 1.3 mútuo e um farol UDP na rede local. A sincronização fica desligada até o
   primeiro pareamento e só aceita endereços privados, de loopback e, com a opção, da VPN. A conexão é feita pela casca
   (processo principal do Electron, plugin do Android); a CSP da interface não muda.
3. **Identidade:** cada aparelho tem um certificado próprio, guardado fora do cofre; o id do aparelho é o SHA-256 do
   certificado. A conexão só fecha com a impressão digital fixada no pareamento. O pareamento usa um token de uso
   único, só vale com a tela “Adicionar aparelho” aberta e mostra nas duas telas um código de 6 dígitos tirado das
   duas impressões digitais, que a pessoa confere.
4. **Núcleo em TypeScript, casca como cano** (o mesmo arranjo da sala, ADR 0024). `app/src/core/sync/` decide tudo:
   vetores de versão por arquivo, plano da rodada, conflitos, lápides e proteção contra exclusão em massa. A casca
   calcula o SHA-256, serve os arquivos aos pares e baixa, confere e publica com a versão esperada.
5. **Sem perder dados:** cada aparelho só grava no próprio disco; conflito vira cópia no formato do Syncthing
   (`.sync-conflict-AAAAMMDD-HHMMSS-APARELHO`, hora em UTC), que o app já trata; apagado vai para a `.trash`; a
   exclusão em massa para e pergunta; a primeira rodada faz um backup antes. A gravação segura não muda: uma função
   nova, ao lado dela, publica o arquivo baixado e conferido com a versão esperada.
6. **O que viaja** é o mesmo que o pacote `.runas` (ADR 0020). Índice, chaves e lista de pares ficam fora do cofre.

## Consequências

- Os aparelhos precisam estar abertos ao mesmo tempo e se alcançar (mesma rede, hotspot ou VPN). Uma caixa na nuvem,
  que tiraria essa exigência, precisa de uma ADR nova.
- No Windows, a primeira vez que o app escuta na rede o firewall pergunta, como já acontece com a sala.
- Redes que isolam os aparelhos (Wi-Fi de visitantes) precisam de endereço digitado à mão ou do hotspot.
- No `--smoke`, a guarda de rede (ADR 0030) continua aceitando só endereços locais.
- Verificação: testes do núcleo com três aparelhos simulados, testes do transporte com TLS de verdade no loopback,
  smoke com dois Electron e o job Android; a conferência com os três aparelhos do João fica em
  `docs/04-testes-pendentes.md`.

## Adendo (04/12): endereço digitado, faixas e nomes (fase G, U130)

1. **Parear digitando o endereço.** A conexão só fecha com a impressão digital fixada, e quem digita o endereço ainda
   não sabe o id do outro. Digitar também a impressão digital seria longo demais, e o QR pede câmera, que o desktop não
   tem. Decisão: a casca abre uma conexão TLS só para ler o certificado de quem está no endereço (a sonda, `probe`),
   sem mandar nenhum pedido, e o pareamento segue fixado nessa impressão digital, sem token, como pela lista da rede.
   Quem estiver no meio consegue se passar pelo outro aparelho na sonda, mas não acertar o código de 6 dígitos: ele
   sai das duas impressões digitais e dos números sorteados (o do convidado com compromisso), então as duas telas
   mostram números diferentes (há teste disso com um intermediário). Nada é guardado antes de as duas pessoas
   confirmarem, e a tela do outro aparelho tem de estar aberta, como no pareamento pela lista.
2. **“Testar conexão”** usa a mesma sonda: compara a impressão digital lida com a do par antes de qualquer pedido e,
   se bater, manda o `hello` fixado. As falhas voltam da casca como dado (não como exceção), porque as propriedades do
   erro não atravessam o IPC do Electron.
3. **Faixas.** A faixa IPv6 do Tailscale (`fd7a:115c:a1e0::/48`) conta como VPN, como a 100.64.0.0/10: só com a opção
   ligada. ZeroTier e WireGuard usam faixas privadas e continuam valendo como rede local. Endereço público nunca.
4. **Nomes** digitados são procurados pela casca no resolvedor do sistema e o núcleo confere cada IP pela faixa; nome
   que só aponta para fora é recusado. O DNS só é consultado quando a pessoa digita um nome ou a rodada chega num nome
   digitado.
5. **Código de erro `address`:** o par responde 403 `address` quando o pedido chega da faixa da VPN e a opção está
   desligada lá, para a tela dizer em qual aparelho ligar.
