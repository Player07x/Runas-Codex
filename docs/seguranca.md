# Revisão de segurança — atualização 1.5 (O/U91)

Conferência do código em 17/11/2026 sobre `main` `80eb718`, com as alterações deste PR. Esta é uma revisão
orientada aos itens 6–7 do U91; as falhas de gravação e permissões de armazenamento ficam nos PRs M e N.

## Proteções existentes e o que esta revisão acrescenta

| Área | Evidência e comportamento |
|---|---|
| Interface isolada | Janela principal e notas extras usam `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` (`desktop/src/main/index.ts`, `windows.ts`). O preload expõe operações delimitadas, e o handler IPC confere a janela que enviou. |
| HTML das notas | `rehype-sanitize` no leitor, CSP sem `unsafe-eval`, objetos e frames bloqueados (`app/src/components/Markdown.tsx`, `app/csp.ts`). Imagens, áudio e fontes vêm do app/cofre. |
| Cofre e gravação | Caminhos e links simbólicos são validados; versão lida é conferida antes da troca atômica, conflitos são recusados e backups precedem alterações importantes (`vault.ts`, `VaultProvider.tsx`). Esta revisão não altera esses arquivos de gravação. |
| Sala | Acesso de jogadores por código e sessão; cookie `runas_seat` com `HttpOnly`, `SameSite=Strict` e validade (`vtt/player-server.ts`). A projeção dos dados separa os segredos do mestre. O mestre remoto tem chave própria (ADR 0016). |
| Rede | Sala e verificação manual de atualização, conforme ADR 0017. Hash do instalador/túnel é conferido. Esta revisão não acrescenta pedidos de rede ao app. |
| Android | `allowBackup="false"` evita backup automático dos dados do app. As permissões amplas atuais ainda dependem da tarefa N. |
| Permissões das páginas | Este PR instala os handlers de consulta **e** de pedido da sessão Electron: câmera/microfone (`media`), localização, notificações e permissões desconhecidas são recusadas. Só escrita de texto na área de transferência é aceita em janelas conhecidas do app. |
| Notificações do app | `Platform.notify` usa uma operação nativa validada no processo principal, sem dar permissão à página. Lembretes nativos da Agenda continuam como antes. Consultar permissões no smoke não abre câmera, emite avisos nem altera a área de transferência. |

A política segue a documentação do Electron sobre [permissões e isolamento](https://www.electronjs.org/docs/latest/tutorial/security)
e [handlers de consulta/pedido](https://www.electronjs.org/docs/latest/api/session). A CSP e os diálogos de escolha
de arquivos não foram flexibilizados. O critério de confiança da área de transferência é a janela do app, não
uma comparação de origem fornecida pela página.

## Dependências e CI

A auditoria inicial completa, incluindo desenvolvimento, encontrou 12 alertas moderados e dois altos (pacotes
Electron e undici). O CI passa a executar `npm audit --audit-level=high --json`, guardar o relatório e recusar
alertas altos/críticos. Os moderados continuam visíveis no artefato e devem ser acompanhados.

Em 04/12 a auditoria saiu do CI e ganhou workflow próprio (`.github/workflows/auditoria.yml`): um alerta novo no
registro do npm deixava vermelhos todos os PRs abertos ao mesmo tempo, mesmo os que não mexem em dependências. Ela
roda nos PRs que mudam `package.json`, `package-lock.json` ou a própria auditoria, a cada push na main, todo dia às 7h
(abre um aviso no GitHub se falhar) e à mão. O Lançar versão recusa se a auditoria do commit não estiver verde.

Um alerta alto sem versão corrigida pode virar exceção em `.github/auditoria-excecoes.json`, com o motivo e um prazo
de revisão; vencido o prazo, o CI volta a recusar. Em 17/11 entrou o
[GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) (picomatch ≤ 4.0.7, sem correção publicada),
que só aparece nas ferramentas de build e teste e não vai no app instalado.
O GitHub retirou esse aviso em 18/11/2026 e o `npm audit` deixou de acusá-lo; a exceção saiu na 1.6 (U113), e a
lista ficou vazia. O CI agora avisa 14 dias antes de uma exceção vencer e quando o npm já aponta correção para um aviso
com exceção.

Em 03/12 entraram 20 exceções, até 14/12, aprovadas pelo João: o
[GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) (cross-spawn 7.0.6, crítico, injeção de
comando no Windows) e 19 avisos altos do tar 7.5.22 (extração que escapa da pasta ou trava). As correções
(cross-spawn 7.1.0 e tar 8.0.2) saíram em 28/11 e só completam as duas semanas da regra 8 em 12/12. Os dois pacotes só
entram nas ferramentas de build (electron-builder, CLI do Capacitor, node-gyp) e não vão no app instalado
(`npm ls --omit=dev` não acha nenhum). A partir de 12/12: o cross-spawn sobe pelo lockfile (cabe no `^7` dos pais); o
tar pede override para a linha 8, que nenhum pai usa ainda, conferindo os builds do desktop e do Android.

Em 04/12 entraram mais duas, com o mesmo critério: o [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) (cross-spawn, injeção de argumento no Windows), corrigido na mesma 7.1.0 e só nas ferramentas de build, até 14/12; e o [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) (DOMPurify, que entra no app pelo Mermaid), que só vale com a opção `SAFE_FOR_TEMPLATES`, que nem o app nem o Mermaid ligam. A correção 3.5.0 completa as duas semanas da regra 8 em 06/12; a exceção vai até 08/12, para dar tempo de subir pelo lockfile.

Em 04/12, a pedido do João (para fechar a 1.10.1 no mesmo dia, sem esperar 06/12 e 12/12), o DOMPurify e o cross-spawn
subiram antes das duas semanas da regra 8: DOMPurify 3.4.17 → 3.5.1 (02/12) e cross-spawn 7.0.6 → 7.1.2 (29/11), as
correções mais novas de cada linha, pelo lockfile (cabem nas faixas dos pais) e sem script de instalação. As três
exceções deles saíram. O tar segue com as 19 exceções até 12/12: a correção é a linha 8, que muda a API.

Em 10/12, a pedido do João (sem esperar 12/12), o tar subiu de 7.5.22 para 8.0.2 (28/11, 12 dias antes) por override
na raiz (`"tar": "8.0.2"`), antes das duas semanas da regra 8. A 8.0.2 é a versão mais antiga que corrige os 22 avisos
(os 19 de 03/12, o de 04/12 e os dois de 07/12), não tem dependências nem script de instalação, e o `npm audit` não
acusa nada nela. Saíram as 22 exceções e a lista ficou vazia; saíram também do lock as dependências que só o tar 7
usava (`@isaacs/fs-minipass`, `chownr`, `minizlib`). A linha 8 trocou a API (promessas e streams da web, sem `sync`):
a CLI do Capacitor e o electron-builder só chamam `extract`/`create` com `file`, que continua igual; o node-gyp usa o
`extract` como stream do Node e quebraria, mas só roda quando o electron-builder recompila módulos nativos, o que o
desktop desliga (`npmRebuild: false`) e não tem (nenhum módulo nativo no lock). Se um dia entrar módulo nativo, o
override precisa ser revisto.

Em 16/12 saiu um alerta crítico do Vite ([GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7)):
com o servidor de desenvolvimento exposto na rede (`--host`, como o nosso `npm run dev:rede`), um pedido HTTP podia
executar código no computador. O Vite subiu de 7.3.7 para 7.3.8 (09/11, mais de duas semanas, sem script de
instalação) no `app` e no `desktop`. O app instalado não usa o servidor de desenvolvimento; o risco era só de quem
roda o `dev:rede` numa rede com outras pessoas.

Correções pontuais, com datas verificadas no registro npm em 17/11:

| Pacote | Antes | Versão fixada | Publicada |
|---|---|---|---|
| Electron | 44.4.2 | 44.10.1 | 31/10/2026 |
| undici de `@electron/get` | 7.30.0 | 7.30.1 | 15/10/2026 |
| undici de `node-gyp` | 6.29.0 | 6.29.1 | 15/10/2026 |

Todas têm mais de duas semanas. O Electron mantém as dependências da mesma linha e não acrescenta script de
instalação. Os overrides de undici mantêm os majors que os consumidores já usam; devem sair quando os pais
fixarem versões corrigidas. O lockfile é regenerado pelo npm, sem rebaixamentos nem `audit fix --force`.

O [aviso do Electron](https://github.com/electron/electron/security/advisories/GHSA-jr5w-w6x2-84p9) exige versão
corrigida para bloquear certificados intermediários comprometidos; atualizar o app importa para as conexões TLS
permitidas. O [aviso de undici](https://github.com/nodejs/undici/security/advisories/GHSA-xjj6-f33q-929c) descreve
encerramento do processo ao receber certas respostas HTTP. As cópias npm estão nas ferramentas de build/download,
e não são o motor HTTP embutido no Electron. A [release 44.10.1](https://github.com/electron/electron/releases/tag/v44.10.1)
é a versão estável da linha 44 publicada há mais de duas semanas escolhida nesta revisão.

## O que ainda falta

- M: rascunho fora do cofre quando a gravação falha, indicação “Não gravado”, nova tentativa e teste de gravação.
- N: seletor de pastas Android como padrão e tratamento da perda de permissão. Acesso amplo atual não foi removido aqui.
- Assinatura dos instaladores Windows e análise real de falsos positivos. A assinatura não garante aceitação pelo
  Defender ou elimina, por si só, os avisos do SmartScreen.
- Validação física com Defender/Acesso controlado a pastas, antivírus de terceiros, Android e leitor de tela.
- A revisão não certifica ausência de vulnerabilidades no VTT ou nas dependências; os smokes e testes exercitam os
  controles descritos. Segurança da distribuição exige conferir o CI, os hashes publicados e as dependências a cada versão.

## Enviar um falso positivo à Microsoft (o João envia)

1. Obtenha o instalador oficial e confira seu SHA-256 com `SHA256SUMS.txt` da release.
2. Abra o [formulário de análise de arquivo](https://www.microsoft.com/en-us/wdsi/filesubmission), escolha **Software developer**
   e entre na conta solicitada pelo portal.
3. Selecione o produto Microsoft que detectou o arquivo e informe que ele foi detectado incorretamente. Envie
   apenas o instalador; não envie cofre, notas, capturas pessoais ou exclusões de antivírus.
4. Informe versão, hash, detecção e o endereço da release/repositório. Descreva o bloqueio observado. No caso
   conhecido: Windows em italiano, Itália, Defender; liberar o app resolveu a gravação. Ainda não há evidência
   de qual módulo do Defender bloqueou o arquivo.
5. Guarde o número da submissão e acompanhe a determinação final. Se discordar, use o contato disponibilizado
   no resultado. Repita a análise para um novo arquivo quando houver nova detecção.

O [FAQ da Microsoft](https://learn.microsoft.com/en-us/defender-xdr/developer-faq) distingue Defender, Firewall e
SmartScreen e não oferece inclusão preventiva em uma lista de programas confiáveis. O envio é um caminho de
revisão de falso positivo; não se recomenda desligar o antivírus nem excluir pastas inteiras.

## Assinatura gratuita e licença MIT aprovada pelo João

A [SignPath Foundation](https://signpath.org/) oferece assinatura gratuita para projetos abertos elegíveis.
Os [termos](https://signpath.org/terms), consultados em 17/11/2026, exigem licença aprovada pela OSI, componentes
abertos sem dupla licença comercial, manutenção e versões públicas, origem verificável dos binários, MFA,
responsáveis por revisão/aprovação e política pública de assinatura/privacidade. Cada release requer aprovação
humana. O certificado identifica a Foundation; a inscrição depende da avaliação e reputação do projeto.
Não foi solicitada inscrição nem assinatura nesta revisão.

**Licença aprovada em 17/11/2026 para o código próprio: MIT**, [aprovada pela OSI](https://opensource.org/license/mit). É uma licença
curta, permite redistribuição e uso comercial, preservando aviso de autoria/licença, e não exige abertura de
modificações por terceiros. O PR inclui o arquivo `LICENSE`, a identificação MIT nos quatro pacotes do projeto e `app/public/LICENCA-MIT.txt`,
que acompanha os builds web, Electron e Android.

A MIT cobre o código próprio; não substitui licenças de outros autores. Antes da inscrição no programa gratuito,
conferir a origem e os direitos dos trechos reaproveitados da Runas Suite/RunasVTT e de contribuições externas.
As licenças próprias de Electron, dependências, fontes, dicionário VERO e outros recursos continuam valendo e
precisam acompanhar a distribuição. A escolha foi aprovada pelo João; a Foundation ainda precisa avaliar a
elegibilidade e a inscrição. Não contratar certificado pago como alternativa automática.

## Validação desta revisão (17/11)

`npm ci`, `npm run typecheck`, `npm test`, `npm run build` e `npm run desktop:build` passaram. Foram
1.053 testes do app e 199 do desktop; cinco testes anteriores do app continuam skipped. A auditoria completa
retornou **0 altos, 0 críticos e 12 moderados**. No Electron 44.10.1, os smokes de leitura (28,7 s) e gravação
(99,4 s) passaram com perfis novos e cofre de exemplo, confirmando as quatro permissões negadas e a escrita de
texto na área de transferência permitida. Não houve violações de rede; temporários dos testes foram removidos.
O CI de código/auditoria e os smokes Windows/Linux também passaram no commit de implementação.

Em 21/12 a auditoria acusou dois avisos altos novos, publicados no mesmo dia:
- [GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84): parse5 7.3.0, negação de serviço com par
  de surrogates. Entra no app, pelo HTML dentro do Markdown (`rehype-raw`, `hast-util-from-html`). Corrigido pelo
  lockfile e por uma versão exata:
  - `hast-util-from-html` 2.0.3 → 2.1.0 (06/11);
  - `hast-util-raw` 9.1.0 → 9.2.2 (05/12);
  - com eles, `parse5` 7.3.0 → 8.1.1 (07/11) e `entities` 6.0.1 → 9.0.0 (29/10).
  Todas têm mais de duas semanas e nenhuma tem script de instalação.
- [GHSA-rwwr-mcmf-whxp](https://github.com/advisories/GHSA-rwwr-mcmf-whxp): plist 3.1, recursão sem limite no leitor
  binário. Virou exceção até 12/01, aprovada pelo João em 22/12. Ele só entra nas ferramentas de build de macOS e iOS, que o Codex não gera, e não
  vai no app instalado. A correção é a linha 5, só ESM. O override na raiz só entra no lockfile com um `npm dedupe`,
  que traz 13 pacotes com menos de duas semanas.

Em 22/12 a auditoria do PR da 1.14.0 acusou outro aviso alto, publicado no mesmo dia:
- [GHSA-mc5p-3gj7-h877](https://github.com/advisories/GHSA-mc5p-3gj7-h877): es-toolkit 1.52.0, injeção de código pelas
  opções do `template` de `es-toolkit/compat`. Entra no app pelo `mermaid` 11.17.2 (`^1.45.1`). Corrigido só pelo
  lockfile: `es-toolkit` 1.52.0 → 1.53.2 (06/11). A 1.54.0 (11/12) ainda não tem duas semanas. O pacote não tem
  dependências nem script de instalação.
