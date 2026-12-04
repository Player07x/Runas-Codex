# Atualização 1.10.0 — Sincronizar os aparelhos pela rede local

> Plano do Claude, feito em 03/12/2026 com o código da `main` em `d69cf0e` (v1.9.1). A página com o plano, as
> maquetes de rascunho e a comparação dos caminhos está em
> [claude.ai/artifact/GwSrY7AWRmsobGi6jiec2x](https://claude.ai/artifact/GwSrY7AWRmsobGi6jiec2x).
> **O João aprovou em 03/12** e mandou começar a implementação, “nesse primeiro momento somente rede local e o VPN
> pessoal”. A decisão de rede está na [ADR 0040](../adr/0040-sincronizacao.md).

O João usa o app no notebook (Linux), no desktop (Windows) e no celular (Android), e quer o mesmo cofre nos três,
sincronizado entre eles. Em 14/10 ele tinha desmarcado o item “Sincronizar aparelhos pela rede local” da lista de
recursos (`docs/01`, G.6); esta atualização o reabre. A convivência com o Syncthing e o Obsidian Sync (ADR 0031)
continua.

Funções novas depois da 1.9 = **1.10.0** (ADR 0025, adendo de SemVer).

## Decisões do João (03/12)

| # | Decisão | Valor |
|---|---|---|
| S1 | Até onde vai o “online” | **Só rede local e VPN pessoal** (Tailscale, ZeroTier): o endereço da VPN é aceito como se fosse da rede local. Nada de nuvem, servidor próprio ou túnel. Caixa na nuvem só numa atualização futura, se fizer falta (confirmado por escrito em 03/12). |
| S2 | Mesas do VTT no celular | Sincronizam por padrão; “Incluir as mesas do VTT” desligável em cada aparelho. |
| S3 | Automático ou botão | Automático com o app aberto (ligado depois de parear), mais “Sincronizar agora”. |
| S4 | Celular em segundo plano | Só com o app aberto; a rodada em andamento termina sob um serviço em primeiro plano. Segundo plano periódico só depois de medir a bateria. |
| S5 | Cofre que já usa o Syncthing ou o Obsidian Sync | Ao parear, avisar (marca `.stfolder` ou `.obsidian/sync.json`) que dois sincronizadores criam conflitos em dobro; não bloquear. |
| S6 | Número da versão | 1.10.0. Nada no cofre muda de formato. |

S2 a S6 seguem a recomendação do plano, que o João aprovou ao mandar começar.

## Como funciona

- **O núcleo decide, a casca transporta** (como a sala, ADR 0024). As regras ficam em `app/src/core/sync/`, TS puro
  e testado, iguais nos três sistemas. O Electron e o Android fazem só a conexão cifrada, o farol na rede local, o
  SHA-256 e a leitura e gravação dos arquivos.
- **Pasta sincronizada:** ao parear, os dois aparelhos combinam um id de pasta para o cofre aberto (fica o do
  anfitrião; se ele não tem, o do convidado; se nenhum tem, um novo). Fica fora do cofre, por aparelho. Só cofres com
  a mesma pasta trocam arquivos: abrir outro cofre num aparelho não o mistura com o dos pares.
- **Índice de sincronização por aparelho**, fora do cofre: caminho, tamanho, SHA-256, data, aparelho de origem e um
  **vetor de versões** por arquivo (um contador por aparelho, como no Syncthing). Comparando os vetores, sem relógio,
  dá para saber se uma versão contém a outra (baixar) ou se as duas mudaram em paralelo (conflito).
- **Cada aparelho só puxa** (baixa) do outro e só grava no próprio disco. Uma rodada entre dois aparelhos é cada um
  puxar do outro; com três aparelhos, cada par faz a sua rodada, e todos chegam ao mesmo cofre. Quem mudou avisa os
  pares (`/changed`, com o número da última mudança); o par puxa se ainda não viu esse número. A primeira rodada com
  um par recém-pareado só roda quando a pessoa manda (prévia e backup antes, no PR E).
- **Conflito:** fica no lugar a versão com a data mais nova (empate: o id do aparelho de origem; depois o hash), e a
  outra vira `Nome.sync-conflict-AAAAMMDD-HHMMSS-APARELHO.ext` (hora em UTC, para o nome ser o mesmo em todos os
  aparelhos; `APARELHO` = os 7 primeiros caracteres do id). É o formato que o app já trata (ADR 0031). Apagado contra
  editado: fica o editado.
- **Apagado** vai para a lixeira do cofre (`.trash`) nos outros aparelhos. A lápide fica 180 dias no índice; depois
  disso o arquivo pode voltar de um aparelho que ficou sumido, mas nunca some.
- **Exclusão em massa:** uma rodada que apagaria mais de 50 arquivos, ou pelo menos 10 que sejam mais de 10 % dos
  arquivos do cofre, para e pergunta.
- **Gravação:** a sincronização grava como um sincronizador de fora, pelas funções seguras de hoje (versão esperada,
  temporário e troca), e a interface fica sabendo pelo índice do cofre. Nota com edição não salva nunca é
  sobrescrita: a gravação é recusada e vira conflito na rodada seguinte. Mesa aberta, ou com a sala ligada, só recebe
  as mudanças depois de fechar.
- **O que viaja:** o mesmo que o pacote `.runas` (ADR 0020): notas, anexos e `.runas/mesas`. Não viajam pastas
  ocultas (`.obsidian`, `.git`, `.trash`, `.runas/config.json`), backups nem as preferências do aparelho (regra 5).
  Nome que não vale em outro sistema (caractere proibido, maiúsculas que colidem, nome reservado do Windows) ou
  arquivo acima de 512 MB não viaja e aparece como problema, com o motivo.
- **Segurança:** cada aparelho tem um certificado próprio; o id do aparelho é o SHA-256 dele. TLS 1.3 mútuo com a
  impressão digital fixada; só aparelhos pareados. O pareamento só fica aberto com a tela “Adicionar aparelho” aberta,
  usa um token de uso único e um código de 6 dígitos tirado das duas impressões digitais, conferido nas duas telas.
  Só endereços privados, de loopback e, com a opção ligada, da faixa da VPN (100.64.0.0/10 do Tailscale e as faixas
  privadas que o ZeroTier usa). Chaves e índice ficam fora do cofre. O código sai das duas impressões digitais e de um
  número sorteado de cada lado; o convidado manda só o SHA-256 do dele antes de ver o do anfitrião, para quem estiver no
  meio da conexão não conseguir escolher números que façam os dois códigos baterem. O farol só leva o nome do aparelho
  com “Adicionar aparelho” aberto.

## Itens

| Item | O que é |
|---|---|
| **U124** | Núcleo da sincronização: índice, vetores, plano da rodada, conflitos, lápides, proteção contra exclusão em massa, motor com o cofre e o par como interfaces, simulação de três aparelhos |
| **U125** | Protocolo e pareamento: mensagens, versão do protocolo, código de 6 dígitos, transporte em memória (testes e navegador) |
| **U126** | Desktop: certificado, TLS mútuo, farol UDP, servir e baixar arquivos, estágio, publicação com versão esperada, `Platform` |
| **U127** | Android: o mesmo protocolo em Java, AndroidKeyStore, `MulticastLock`, acesso direto e SAF, serviço em primeiro plano durante a rodada |
| **U128** | Configurações › Sincronização, pareamento (QR, lista, código), prévia da primeira vez com backup, estado na barra lateral e no “Mais” |
| **U129** | Conflitos com o nome do aparelho, pausa da exclusão em massa, mesa aberta adia os arquivos dela |
| **U130** | Endereços extras: digitado à mão, faixa da VPN pessoal, “Testar conexão” |
| **U131** | Testes de ponta a ponta: dois Electron, emulador com o runner, cofre de 10 mil notas |
| **U132** | Versão 1.10.0: notas, ajuda, lista de recursos, `docs/02`, o que conferir |

## Fases e PRs

| Fase | PR | Branch | Itens | Depende de |
|---|---|---|---|---|
| 1 · núcleo | A | `sync/1.10-nucleo` | U124, esta tarefa e a ADR 0040 | — |
| | B | `sync/1.10-protocolo` | U125 | A |
| 2 · transporte | C | `sync/1.10-desktop` | U126 | B |
| | D | `sync/1.10-android` | U127 | B (anda junto com C) |
| 3 · telas | E | `sync/1.10-telas` | U128 | B; maquete aprovada |
| | F | `sync/1.10-conflitos` | U129 | E |
| 4 · rede e testes | G | `sync/1.10-enderecos` | U130 | C, D |
| | H | `sync/1.10-testes` | U131 | C, D, E |
| versão | V | `versao/1.10.0` | U132 | todos |

### A · núcleo (U124)

`app/src/core/sync/`: tipos, vetores de versão, caminhos que viajam, varredura (com o SHA-256 só do que mudou de
tamanho ou data), plano da rodada, conflitos, lápides, proteção contra exclusão em massa, leitura segura dos registros
que chegam do outro aparelho, guardar e ler o índice (JSON com versão), e o motor (`SyncEngine`) com o cofre
(`SyncVault`) e o par (`SyncPeer`) como interfaces. Simulação de três aparelhos em memória: edições, renomeações e
exclusões aleatórias, rodadas em ordem aleatória; todos chegam ao mesmo cofre e nenhuma versão some (fica no lugar,
como cópia de conflito ou na lixeira).

### B · protocolo e pareamento (U125)

Mensagens sobre HTTPS (`/sync/v1/hello`, `/records?since=`, `/file/<sha256>?path=` com Range, `/events` para o aviso
de mudança), número do protocolo (“atualize o outro aparelho”), código de 6 dígitos, estado do pareamento e um
transporte em memória para os testes e para o app no navegador (`memory-platform.ts`).

**Entregue assim** (`app/src/core/sync/`):

- `protocol.ts`: as rotas `POST /sync/v1/hello`, `GET /records?folder=&since=&index=&limit=`, `GET
  /file/<sha256>?folder=&path=` (a casca atende o `Range` com `parseByteRange`), `POST /changed` e
  `/pair/start|reveal|confirm|status`; o servidor na porta TCP 30210 (ou a seguinte livre) e o farol
  (`beaconMessage`/`parseBeacon`, UDP 30211); a leitura estrita de cada mensagem e os motivos de recusa em português.
  **Mudança do plano:** o aviso de mudança virou `POST /changed` em vez de `/events`: uma mensagem curta não segura
  conexão aberta por par nas duas cascas e chega igual com a janela escondida.
- `pairing.ts`: código, compromisso, token e o QR. **Mudança do plano:** o QR usa `runas://parear?…`, o esquema que o
  app já registra para abrir notas (`deep-link.ts`), em vez de criar um segundo (`runas-codex://`); o Android ganha o
  filtro de intenção no PR D.
- `addresses.ts` (faixas aceitas), `devices.ts` (pares e pasta guardados fora do cofre), `shell.ts` (a interface
  `SyncShell` que as cascas implementam) e `service.ts` (`SyncService`: atende os pares, faz as rodadas, avisa,
  pareia nos dois papéis e expõe `status()` para as telas).
- `memory.ts`: a casca em memória (rede, farol, servidores, aparelho fora da rede) usada pelos testes e, por
  `Platform.syncShell()`, pelo app no navegador, onde um “Desktop de exemplo” aparece na lista e confirma sozinho.

### C · desktop (U126) e D · Android (U127)

A casca faz só: certificado do aparelho, servidor e cliente TLS mútuo com a impressão digital fixada, farol UDP,
SHA-256 em lote, servir arquivo por hash com Range, baixar para um `.parcial` fora do cofre, conferir o SHA-256 e
publicar com a versão esperada. **Regra 4:** esta tarefa autoriza acrescentar ao lado da gravação segura uma função
“publicar arquivo baixado e conferido” (desktop e Android), que reaproveita a troca atômica e a versão esperada sem
mudar as funções que existem. No desktop, só a janela principal roda o motor; com a janela escondida na bandeja, quem
dispara a rodada é o processo principal (o Chromium desacelera os timers da janela escondida). O PR C tira
`src/core/sync/engine.ts` da lista de espera do `app/src/orfaos.test.ts` (feito já no PR B: o motor passou a ser
usado pela plataforma em memória). Cada casca implementa `SyncShell` (`app/src/core/sync/shell.ts`) e a entrega por
`Platform.syncShell()`.
`SyncVault.trash` e `keep` precisam aceitar os dados das mesas (`.runas/mesas/…`): a versão que perde um conflito ali
vai para a `.trash` do cofre.

**C entregue assim** (`desktop/src/main/sync/`, `app/src/platform/electron-sync.ts`):

- `identity.ts`: chave EC P-256 e certificado X.509 autoassinado montado em DER no próprio código (o Node não cria
  certificados; nenhuma dependência nova), CN fixo “Runas-Codex” (o nome do aparelho não vai no certificado), em
  `userData/sincronizacao/aparelho.json` com modo 0600. Id do aparelho = SHA-256 do DER, igual no Android (o fio entre
  as cascas está combinado com o PR D).
- `transport.ts`: servidor `https` só TLS 1.3, certificado do cliente obrigatório e conexão fora das faixas privadas
  fechada antes do TLS; cliente com keep-alive por par que confere a impressão digital **antes** de mandar qualquer
  byte do pedido. Arquivo por hash com `Range` (`parseByteRange`), 409 se o disco mudou desde a varredura.
- `files.ts`: lista o cofre inteiro (sem entrar em `.git` e `.trash`, que nunca viajam), SHA-256 em lote, `.parcial`
  em `userData/sincronizacao/parciais/` (retoma com `Range`, tenta de novo se a conexão cair, confere tamanho e
  SHA-256), cópia local conferida, lixeira e `keep` aceitando `.runas/mesas/…` (pela área das mesas, como a
  importação de pacotes). A função nova ao lado da gravação segura é `publishVerifiedFile` (`vault.ts`).
- `beacon.ts`: broadcast IPv4 (geral e dirigido de cada interface da rede local ou da VPN) a cada 30 s; ouve em
  30211 com `reuseAddr` e descarta datagrama grande ou em excesso.
- `host.ts` (`SyncHost`, sem Electron) junta tudo; `desktop-sync.ts` liga à janela principal pelo IPC (só ela; as
  janelas de nota não), confere cada parâmetro e entrega o link `runas://parear` (`deep-links.ts`) como o evento
  `runas-codex:parear`.
- **Mudança do plano (núcleo):** `SyncShell` ganhou dois ganchos opcionais, usados pelo `SyncService.open`:
  `forVault()` prende cada serviço a uma sessão do cofre aberto (depois de trocar de cofre, o que o serviço antigo
  ainda pedir é recusado, para nada dele cair no cofre novo) e `timers`, o relógio do processo principal. É assim que
  “quem dispara a rodada é o processo principal”: as esperas, o aviso aos pares e a rodada periódica vencem no
  processo principal, que não desacelera com a janela na bandeja, e só então chamam o motor na janela.
- Testes em `desktop/tests/sync-*.test.ts`, inclusive dois `SyncService` de verdade pareando e sincronizando por TLS
  no loopback (notas, anexos, mesas, edição, lixeira, conflito), e o `--smoke` confere a casca dentro do Electron.
- **Fica para depois:** o farol não usa IPv6 nem multicast, e o Tailscale não leva broadcast: pela VPN, o par é achado
  pelo endereço lembrado do pareamento (endereço digitado à mão é do G). Sincronizar com o app fechado continua fora.

### E · telas (U128) e F · conflitos (U129)

Maquete antes. Configurações › Sincronização (aparelhos, adicionar, esquecer, endereços extras, “Incluir as mesas do
VTT”, “Sincronizar sozinho”), pareamento pelo QR (`runas-codex://parear?…`, lido pela câmera do sistema) ou pela
lista da rede, prévia da primeira vez com backup antes, estado na barra lateral e no “Mais”. O aviso de conflitos
ganha o provedor “Runas-Codex” com o nome do aparelho (a hora do nome está em UTC).

**Maquete aprovada pelo João em 03/12:** [claude.ai/artifact/7kDdjyVEp1jwMQhxHdcNE9](https://claude.ai/artifact/7kDdjyVEp1jwMQhxHdcNE9)
(computador, celular a 390 e 320 px, avisos de conflito e de pausa, estados da barra lateral). No mesmo dia ele pediu
para tirar das Configurações as seções “Sala do VTT” e “Ajuda e exemplos”: só levavam a telas que já têm item próprio
no menu principal. Sai no PR E; o endereço antigo `/config/ajuda/…` continua levando à Ajuda.

**E entregue assim:**

- Núcleo: `preview.ts` (a prévia da primeira rodada sem gravar nada: o que chega, o que vai, iguais, diferentes,
  lixeira, e o aviso de Syncthing ou Obsidian Sync no cofre), `SyncService.preview()` e `summary.ts` (o texto e o tom
  da linha de estado, na ordem pausa › erro › rodada › primeira rodada › ninguém por perto › em dia).
- `components/sync/`: `SyncProvider` (liga o serviço ao cofre aberto; sem par, nada escuta a rede até a pessoa abrir
  a tela; as opções “Sincronizar sozinho”, “Incluir as mesas do VTT” e a VPN ficam neste aparelho), `SyncSettings`,
  `AddDeviceDialog` (QR e lista da rede, código de 6 dígitos), `FirstSyncDialog` (prévia, backup e a primeira rodada)
  e `SyncStatusLine` (fim da barra lateral, topo do “Mais”, ponto no botão “Mais” quando precisa da pessoa).
- **Fica para depois:** digitar o endereço de outro aparelho (para fixar o certificado é preciso saber o id antes) e
  acrescentar ou testar endereços extras vão para o G; os botões da pausa (“Manter os arquivos”), o nome do aparelho
  na cópia de conflito e o aviso de mesa aberta vão para o F; a casca entregar o link `runas://parear` à tela (evento
  `runas-codex:parear`) é do C e do D. Renomear este aparelho e contar arquivo a arquivo durante a rodada não entraram.
  O backup antes da primeira rodada é o de Configurações › Backups (o texto das notas).

**F entregue assim:**

- Conflito: a cópia do Runas-Codex (`Nome.sync-conflict-AAAAMMDD-HHMMSS-XXXXXXX`, sete hexadecimais maiúsculos) é
  reconhecida antes da do Syncthing. Com os aparelhos conhecidos (este e os pareados), o aviso diz de qual aparelho ela
  veio; sem conhecer o aparelho, só vale o id com 0, 1, 8 ou 9, que o id do Syncthing (base32) não tem, e as cópias do
  Syncthing continuam como antes. A hora do nome é lida em UTC e mostrada na hora local; a lista avisa disso numa nota.
- “Manter os arquivos” (`SyncService.keepFiles`): o núcleo não tinha como dizer isso ao motor. Agora a rodada aceita
  `keep` e troca cada exclusão da lista por uma versão nova do arquivo daqui (`keepDeletions` em `plan.ts`): nada vai
  para a lixeira, o resto da rodada entra normalmente e, na rodada seguinte, o par recebe os arquivos de volta.
- “Mandar para a lixeira” (`allowDeletions`) aprova a lista conferida, não qualquer exclusão: se o par apagou mais coisa
  nesse meio-tempo, pausa de novo com a lista nova. O botão ficou com o nome da tarefa; a maquete dizia “Pode apagar”.
- Telas da pausa: aviso no topo (fora de Configurações › Sincronização) com “Ver a lista” numa janela; em
  Configurações › Sincronização a lista abre embaixo do aviso.
- Mesa aberta: o resultado da rodada diz o que ficou para depois (`postponed`); a linha de estado mostra “Mesa aberta ·
  “X” recebe ao fechar” e Configurações › Sincronização, um aviso. A mesa fica segura (`components/sync/held-world.ts`)
  desde que abre, na tela ou com a sala ligada, até chegar algo para ela com a pessoa fora e a sala desligada. Aí o
  app fecha a mesa no VTT (`vtt.closeWorld()`) e só então roda de novo: o VTT guarda a mesa na memória e, ao gravar,
  escreveria por cima do que chegou. Enquanto o nome e a pasta da mesa não chegam, todas as mesas ficam seguras. No
  desktop, fechar a mesa também fecha a janela de jogador deste aparelho (anotado em `docs/04`).
- Para conferir no navegador: `?sincronizacao-exemplo` no endereço faz o Desktop de exemplo trazer outra versão de
  “Notas/Caderno.md”, apagar 63 notas depois da primeira rodada e mudar uma cena de cada mesa criada.

## Fora desta atualização

Caixa na nuvem; mesclar sozinho edições em partes diferentes da mesma nota; sincronizar com o app do celular fechado;
escolher só algumas wikis ou campanhas por aparelho; sincronizar preferências.

## Notas da fase D (Android, U127), 03/12

- PR empilhado sobre o PR B (#232), que ainda não estava mesclado quando a fase D começou.
- O link do QR é `runas://parear?…` (o de `pairing.ts`), não `runas-codex://`. O plugin `RunasSync` guarda o link até
  o JavaScript ouvir; o `AndroidRuntime` despacha `runas-codex:parear` na janela só com o cofre aberto e depois da
  volta do laço de eventos, para o `SyncProvider` (PR E) já ouvir com o cofre atual. Assim o link funciona também
  com o app fechado.
- O fio HTTP foi combinado com o PR C (HTTP/1.1 sobre TLS 1.3, query `x-www-form-urlencoded` em UTF-8, corpo JSON com
  `Content-Length`, arquivo 200/206/416 e 409 `changed`, conexão mantida; farol IPv4 para 255.255.255.255 e para o
  broadcast de cada interface). No Node, com certificado autoassinado, o `checkServerIdentity` não roda: a impressão
  digital do par é conferida no socket.
- A sincronização pede Android 10 (API 29), por causa do TLS 1.3. A chave é EC P-256 no AndroidKeyStore e não sai do
  aparelho; o id é o SHA-256 do certificado autoassinado.
- O serviço em primeiro plano é do tipo `dataSync`. Liga com trabalho de verdade (baixar, calcular SHA-256, copiar,
  servir `/records` e `/file/`), desliga 10 s depois do último e tem teto de 1 h por rodada. Permissões novas:
  `FOREGROUND_SERVICE_DATA_SYNC` e `CHANGE_WIFI_MULTICAST_STATE` (para o farol: sem o MulticastLock, o Wi-Fi descarta
  o broadcast).
- Publicar o arquivo baixado reaproveita `writeBinaryFromFile` (troca atômica com a versão esperada, ou só criar).
  As funções novas `trashIfUnchanged` e `keepInTrash` ficam ao lado das que existem no `VaultStore` e no
  `DocumentVaultStore`, sem mudar nenhuma. As mesas passam pelo mesmo `VaultTransfer`.
- O `.parcial` fica na pasta interna do app (`files/sync/parcial/`), fora do cofre, e é apagado depois de 7 dias sem
  uso.
- O job `android-vault` ganhou o passo “Casca da sincronização” (`mobile/tests/sync-shell.cdp.mjs`).

## Notas da fase G (endereços, U130), 04/12

- PR empilhado sobre o PR C (#236), que ainda não estava mesclado quando a fase G começou.
- **Endereços de um par** (Configurações › Sincronização › opções do aparelho): a lista mostra o do farol, os que já
  responderam e os digitados, nessa ordem, que é a da rodada. “Acrescentar um endereço” aceita IP ou nome, com a porta
  opcional (30210 se faltar), e testa logo depois; só os digitados têm “Remover”. Ficam em `manual`, no arquivo de
  aparelhos (fora do cofre), até 4 por par e à parte dos lembrados, para um endereço lembrado novo não empurrar o
  digitado para fora. Lista antiga, sem `manual`, continua valendo.
- **Faixas:** rede local sempre; VPN pessoal só com “Aceitar a VPN pessoal”; endereço público nunca. A faixa IPv6 do
  Tailscale (`fd7a:115c:a1e0::/48`) passou a contar como VPN, como a 100.64.0.0/10; antes caía em `fc00::/7` e valia
  sempre. ZeroTier e WireGuard usam faixas privadas e valem como rede local. A dica da opção diz isso.
- **Nomes:** a casca procura o nome (`resolve`: `dns.lookup` no desktop, com 5 s de teto; `InetAddress` no Android) e o
  núcleo confere cada IP pela faixa. Nome que só aponta para fora é recusado e diz para onde aponta. O DNS só é
  consultado quando a pessoa digita um nome ou a rodada chega num nome digitado.
- **“Testar conexão”** (`SyncService.testConnection`, textos em `core/sync/connection.ts`): a sonda TLS lê o
  certificado de quem está no endereço sem mandar pedido; se for o do par, segue com o `hello` fixado. Cada recusa tem
  a sua frase: recusou (nada escuta na porta), não respondeu (firewall ou aparelho desligado), fora do alcance desta
  rede, outro programa na porta, fechou antes do certificado, o certificado é de outro aparelho, é este próprio
  aparelho, o par não reconhece este, outro cofre aberto lá, versão diferente do protocolo (diz qual atualizar) e o par
  recusa o endereço deste. Para o último, o protocolo ganhou o código `address` (403): o par responde assim quando o
  pedido chega da faixa da VPN e a opção está desligada lá.
- **Parear pelo endereço** (“Pelo endereço”, terceira parte do “Adicionar aparelho”): este aparelho vira convidado de
  quem estiver no endereço. A sonda lê a impressão digital e o pareamento segue fixado nela, sem token, como pela lista
  da rede; o código de 6 dígitos nas duas telas confirma que é o aparelho certo. O que foi digitado fica no par como
  digitado. A decisão e o porquê estão no adendo da ADR 0040.
- **Cascas:** desktop `SyncClient.probe` (TLS 1.3 sem conferir o certificado, só para ler a impressão digital, e fecha
  sem mandar nada) e os canais `sync:probe` e `sync:resolve`, que conferem endereço e nome antes de chamar a casca;
  Android `SyncClient.probe` (contexto TLS próprio, que aceita qualquer certificado só na sonda) e os métodos `probe` e
  `resolve` do plugin; memória `setFirewall` e `setName`, e o farol não passa pela VPN (o Tailscale não leva broadcast).
- No navegador, o Desktop de exemplo também responde como `desktop-exemplo.local`.
