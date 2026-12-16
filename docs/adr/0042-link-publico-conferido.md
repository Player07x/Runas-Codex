# ADR 0042 — Link público da sala conferido antes de aparecer, e o Tailscale Funnel como segunda saída

- **Status:** aceita (2026-12-16)
- **Atualiza:** ADR 0006 (sala com link público pela Cloudflare). O Android continua como na ADR 0032.

## Contexto

Em 15/12/2026 o link público da sala abriu no Chrome com “Sua conexão não é particular”, e o “Testar link” deu
`UNABLE_TO_VERIFY_LEAF_SIGNATURE`. O `cloudflared` registrou o túnel na borda (GRU21, HTTP/2), mas o nome
`*.trycloudflare.com` não existia nem nos servidores de nome da própria Cloudflare, e a borda respondia 530. Em
16/12/2026 o mesmo aconteceu com três túneis seguidos; um nome de teste só passou a existir vários minutos depois.

O erro de certificado vinha do provedor: com o nome inexistente, o sistema completa o nome com o domínio de busca do
provedor (`search` do `resolv.conf`) e quem responde é um servidor dele. A rede de casa tem NAT da operadora, então
abrir porta no roteador não resolve.

## Decisão

1. **O link só aparece quando abre.** Depois de o túnel se registrar, o app pergunta o nome direto aos servidores de
   nome do domínio (`kevin`/`marjory.ns.cloudflare.com`, achados por 1.1.1.1), sem o DNS do sistema e sem cache
   negativo de resolvedor no meio, e pede `/healthz` no endereço que eles deram, com o certificado conferido pelo nome
   (`public-dns.ts`). Sem resposta de DNS nenhuma (porta 53 bloqueada), confere só a página pelo DNS do sistema.
2. **Outro túnel sozinho.** Sem nome em 30 s, ou com a página sem responder em 12 s (530), a sala fecha o túnel e
   abre outro, até 3 vezes; depois explica que a Cloudflare não está publicando links e sugere o Funnel
   (`public-tunnel.ts`).
3. **“Testar link” diz a causa.** Pede a página como um jogador (DNS do sistema); se falhar, pergunta ao DNS do
   domínio e pede a página no endereço dele, e separa nome inexistente, certificado do provedor, DNS local atrasado e
   530 (`LinkTestResult.cause`).
4. **Tailscale Funnel como segunda saída, no PC.** Gratuito e sem a Cloudflare. O app não instala nem configura o
   Tailscale: usa o `tailscale` instalado, com o Funnel ligado na rede da pessoa, em primeiro plano
   (`tailscale funnel http://127.0.0.1:<porta>`), preso ao processo; ao fechar a sala ou o app, o Tailscale tira a
   configuração sozinho. O link (`https://<máquina>.<rede>.ts.net/?k=<chave>`) tem o endereço fixo; a chave muda a
   cada sessão. A escolha fica nas configurações da sala (`exit`), e a opção só aparece habilitada com o Tailscale
   instalado. O Funnel passa pela mesma conferência (DNS público e `/healthz`, até 60 s por causa do certificado).
5. Atrás do Funnel, o endereço do jogador vem do primeiro `x-forwarded-for`, só quando o pedido chega do próprio
   computador, como o `cf-connecting-ip` do `cloudflared`. A guarda de rede do smoke e o `isRoomHost` aceitam
   `*.ts.net`.

## Consequências

- Gerar o link pode levar até ~2 minutos quando a Cloudflare falha (3 túneis); o painel diz o que está acontecendo.
- Idas à internet novas, todas só quando o mestre pede o link público: consultas de DNS a 1.1.1.1/8.8.8.8 e aos
  servidores de nome do domínio do link, e o `/healthz` do próprio link.
- Fora desta decisão: o Android (que abre salas pelo túnel embutido, ADR 0032) e WebRTC entre mestre e jogadores,
  que fica como ideia para depois.

## Adendo — o nome atrasa, não falta (16/12/2026)

O que parecia “a Cloudflare não publica o nome” é atraso: desde 15/12 o nome de um túnel novo leva de 2 a 20 minutos
para existir no DNS dela, quando antes era na hora ([cloudflare/cloudflared#1835](https://github.com/cloudflare/cloudflared/issues/1835),
com relatos de vários países). Medido aqui em 16/12: dois túneis ganharam nome em 4 min 21 s e 5 min 7 s, e a página
respondeu 200 nos dois. A decisão 2 jogava fora, depois de 30 s, um túnel que funcionaria minutos depois, e o novo
recomeçava a espera. Muda assim:

1. **O mesmo túnel espera o nome**, até 25 minutos (`NAME_TIMEOUT_MS`), perguntando a cada 5 s. Outro túnel só quando o
   nome existe e a página não responde (530), até 3 vezes, como antes.
2. **O painel mostra a espera.** O estado da sala ganhou `publicPending` (o endereço e desde quando), e o painel diz há
   quantos minutos espera, que o link e o QR aparecem sozinhos e que a sala na rede local funciona. Gerar o link não
   trava mais o painel: “Desligar” continua valendo e cancela a espera.
3. **O Android também espera.** Antes o celular mostrava o link assim que o túnel abria, e ele não abria por minutos.
   Agora a sala do celular pede `/healthz` pelo próprio link a cada 5 s (`tunnelTest`, o DNS do sistema, como um
   jogador) e só mostra o link quando ele responde, com a mesma espera no painel e o mesmo prazo de 25 minutos. O teste
   `mobile/tests/room-tunnel.cdp.mjs` do CI espera o mesmo tanto.

Se a Cloudflare voltar a publicar na hora, nada disso atrasa: o link aparece na primeira resposta.
