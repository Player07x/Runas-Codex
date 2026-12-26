# 04 — Testes pendentes (para fazer à mão)

O que os testes automáticos (`npm test`, `--smoke` do desktop e o CI) **não** conseguem conferir e precisa de você.
Marque `[x]` conforme for testando; se algo falhar, anote embaixo do item o que aconteceu.

**Onde pegar o app para testar**
- **Desktop (Linux/Windows):** `npm run desktop` nesta pasta, ou os instaladores do PR (GitHub › PR › *Checks* ›
  workflow **Release** › *Artifacts*: `.deb`/AppImage para Linux, `.exe` para Windows).
- **Android:** o APK de debug nos mesmos *Artifacts* (`Runas-Codex-<versão>-android-debug.apk`). Precisa permitir
  "instalar apps de fontes desconhecidas".
- **Navegador:** https://player07x.github.io/Runas-Codex/ (dados de exemplo; atualiza depois do merge na `main`).

> **Antes de testar com o cofre real "Ordem x Caos":** faça uma cópia da pasta ou deixe a gravação desligada
> (o cofre abre em somente leitura). O app faz backup antes de liberar a gravação, mas uma cópia não custa nada.

---

## Etapa 1 — Protótipo visual
Critério: *você navega por todas as telas no PC e no celular e aprova o visual.*

- [ ] Abrir todas as telas no PC (Início, Notas, Agenda, Wiki, Campanhas, Livros, VTT, Importar/Exportar,
      Configurações) nos temas escuro e claro.
- [ ] Abrir as mesmas telas no celular (navegador ou APK): barra inferior, nada cortado, sem rolagem para os lados.
- [ ] Aprovar o visual Órbita (ou anotar o que mudar).

## Etapa 2 — Instaladores
Critério: *instaladores abrem nos três sistemas.* (Os spikes de Android e desempenho ficaram para depois, por
decisão sua — não são testes.)

- [ ] **Linux:** instalar o `.deb` (ou rodar o AppImage) e abrir; o ícone aparece no menu.
- [ ] **Windows:** instalar o `.exe` e abrir. O SmartScreen vai avisar (o instalador não é assinado): "Mais
      informações › Executar assim mesmo".
- [ ] **Android:** instalar o APK e abrir; o app ocupa a tela toda e respeita a barra de status e a de navegação.
- [ ] Desinstalar e instalar de novo no Windows: as configurações (`%APPDATA%\runas-codex`) continuam.

## Etapa 3a — Núcleo de notas
Critério: *um cofre do Obsidian abre sem alterar um byte.* O teste de ida e volta já passou no "Ordem x Caos"
(776 notas, só leitura). Falta o uso de verdade:

- [ ] Abrir o cofre real pelo desktop (Configurações › Abrir pasta…): abre em **somente leitura**, notas e links
      aparecem certos.
- [ ] Liberar a gravação (Configurações › Permitir gravação): um backup é criado (Configurações › Backups › Abrir
      pasta).
- [ ] Editar uma nota no app e abrir no Obsidian: o texto está igual, nada mais mudou (frontmatter, quebras de linha).
- [ ] **Conflito:** com a mesma nota aberta no app em edição, mudar e salvar no Obsidian. O app avisa ("Usar a do
      disco / Manter a minha") em vez de sobrescrever.
- [ ] Mudar uma nota no Obsidian sem editar no app: a nota no app atualiza sozinha.
- [ ] Renomear uma nota com backlinks pelo app: os links nas outras notas (inclusive em propriedades e `.canvas`)
      são atualizados, e o Obsidian continua achando todos.
- [ ] Mover uma pasta pelo app e conferir os links no Obsidian.
- [ ] Mandar uma nota para a lixeira: ela aparece em `.trash` (e na lixeira do Obsidian).
- [ ] Criar nota, nota do dia e pasta pelo app; abrir no Obsidian.
- [ ] Sincronização (Syncthing/Obsidian Sync, se você usa): editar no app e ver a mudança chegar no outro aparelho
      sem "tempestade" de arquivos alterados.

## Etapa 4 — Mesa (VTT)
Critério: *uma sessão real roda no Runas-Codex.*

- [ ] Criar uma mesa (VTT › Criar Sala › Criar Nova) com o cofre gravável; ela fica em `.runas/mesas/`.
- [ ] Montar uma cena com mapa, tokens, paredes, luz e névoa; fechar e reabrir o app: tudo continua lá.
- [ ] Abrir a **sala na rede local** e entrar com um celular no mesmo Wi-Fi, pelo link e pelo código do assento.
- [ ] Abrir o **link público** (túnel da Cloudflare) e entrar de um celular no 4G.
- [ ] No token, "Controlado por" → Jogador 1: o jogador move só o próprio token; a visão e a névoa dele estão certas.
- [ ] Áudio: tocar uma faixa e uma ambiência; os jogadores ouvem.
- [ ] **VTT › Entrar Sala** no app (como jogador), colando o link do mestre.
- [ ] Uma sessão inteira com o grupo (umas 3 horas): sem queda, sem travar, sem perder o que foi feito.

## Etapa 3b — Editor completo
Critério: *a nota de teste com todos os formatadores aparece igual no app e no Obsidian.*

- [ ] Copiar a nota `desktop/tests/cofre-exemplo/Notas/Formatadores.md` (e `Caderno.md`, `runa.png`) para um cofre
      de teste, ou abrir o próprio `desktop/tests/cofre-exemplo` no Obsidian (melhor numa cópia).
- [ ] No app: Configurações › Compatibilidade com o Obsidian › Snippet runas-codex.css › **Instalar**.
- [ ] No Obsidian: Configurações › Aparência › Trechos de CSS › ligar **runas-codex**.
- [ ] Comparar a nota lado a lado (app no modo **Leitura** × Obsidian no modo leitura), seção por seção:
  - [ ] CommonMark e GFM (títulos, listas, tabelas, rodapés, tarefas, código com cores).
  - [ ] Obsidian (destaque, comentário oculto, callouts dobráveis e aninhados, fórmulas, Mermaid, transclusão
        `![[Caderno#Ideias]]`).
  - [ ] Dialeto (cor e fonte, versalete, capitular, descritivo, barra lateral, statblock, colunas com quebra,
        bloco largo, quebra de página, tabela mesclada, figura com legenda, imagem à direita, separador).
  - [ ] O sumário (```` ```table-of-contents ````) só aparece no Obsidian com o plugin *Automatic Table of
        Contents*; a rolagem `dice:` precisa do *Dice Roller*. Sem eles, anotar como fica.
  - [ ] "Só no Runas-Codex" aparece como texto comum no Obsidian (esperado).
- [ ] **Live preview** (modo Editar): escrever uma nota do zero; marcas somem fora da linha do cursor; clicar numa
      tabela/callout mostra o código; marcar tarefas pela caixinha; clicar em link abre a nota.
- [ ] Teclado do celular no live preview (Android): digitar, apagar, selecionar e colar sem o cursor pular.
- [ ] Anexos no desktop: imagem (`![[mapa.png|400]]`), áudio e vídeo tocam dentro da nota; PDF abre no leitor do
      sistema.
- [ ] Modelos: criar a pasta de modelos no Obsidian (Templates core plugin) e usar o mesmo modelo no app e no
      Obsidian; o resultado é igual (`{{title}}`, `{{date}}`, `{{time}}`).
- [ ] Nota do dia com o modelo do `daily-notes.json` (Obsidian › Notas diárias).
- [ ] **Gráfico** no cofre real (Notas › ícone do gráfico, em "Cofre inteiro"): fluido ao arrastar, dar zoom e
      passar o mouse; filtros, grupos de cor e forças funcionam; clicar abre a nota. Também no celular (pinça).
- [ ] Gráfico local (painel da nota › aba do gráfico) com profundidade 1, 2 e 3.

## Etapa 5 — Agenda
Critério: *lembrete dispara no Android e no desktop.*

- [ ] **Desktop:** criar um evento que comece daqui a uns 5 minutos, com lembrete "Na hora", minimizar o app e
      esperar: a notificação do sistema aparece na hora do evento; clicar nela abre a nota do evento.
- [ ] **Desktop, Windows:** o mesmo teste (as notificações do Windows precisam estar ligadas para o app).
- [ ] **Android:** criar um evento com lembrete, **fechar o app** e esperar a notificação (com o ícone da runa).
      Na primeira vez, aceitar a permissão de notificações; se a hora vier atrasada, usar "Permitir alarmes na hora
      exata" na Agenda. Tocar na notificação abre o app.
- [ ] **Android:** reiniciar o celular com um lembrete agendado: ele ainda dispara.
- [ ] **Full Calendar:** instalar o plugin no Obsidian, criar um calendário local apontando para a pasta
      `Agenda`; os eventos criados no app aparecem lá, e eventos criados lá aparecem no app.
- [ ] Recorrências: semanal com dois dias, a cada 2 semanas, mensal, anual e uma RRULE personalizada; "Pular esta
      data" some só com aquela ocorrência (no app e no Full Calendar).
- [ ] **Exportar .ics** e importar no Google Agenda (ou outro app): horários, repetições e lembretes certos.
- [ ] **Importar .ics** exportado do Google Agenda: eventos vão para `Agenda/Importados/` com fuso certo.
- [ ] Checklist de preparação no texto do evento: marcar pela Agenda e conferir na nota.
- [ ] Tarefas com prazo (`- [ ] texto 📅 2026-10-20`, formato do plugin Tasks) aparecem em "Tarefas com prazo".
- [ ] Criar um evento de sessão com "criar a nota da sessão em Campanhas/…": a nota é criada e "Abrir sessão" leva
      até ela; com "Contagem regressiva", a tela inicial mostra quanto falta.
- [ ] Visões no celular: mês (pontinhos), semana e dia com rolagem, lista.

## Etapa 6 — Wiki
Critério: *calendário com luas e intercalares calcula idade e dia da semana certos* (já coberto por testes
automáticos). Falta o uso de verdade:

- [ ] Criar uma wiki pelo app (Wiki › Criar wiki) e abrir a pasta `Wikis/<nome>/` no Obsidian: notas comuns.
- [ ] Escrever o calendário do seu mundo (Wiki › Novo artigo › Calendário) com os meses, a semana, as luas e as eras
      de verdade; conferir à mão alguns dias da semana e fases da lua que você já conhece.
- [ ] Um personagem com `nascimento_mundo` (e outro com `morte_mundo`): a ficha mostra a idade certa; "+1 mês" no
      calendário muda a idade quando passa o aniversário.
- [ ] Novo artigo de cada tipo que você usa: a ficha e as perguntas-guia fazem sentido? (anotar o que trocar).
- [ ] Relações: pôr `pais`/`filhos`/`conjuges` numa família e conferir a árvore; `membro_de` numa organização e o
      organograma; `aliados`/`em_guerra_com` entre facções e a teia diplomática.
- [ ] Linha do tempo com acontecimentos em duas trilhas (`trilha: "[[País A]]"`) e uma era longa: rolagem e zoom
      confortáveis.
- [ ] Mapa: pôr a imagem do seu mapa na pasta da wiki, criar o artigo Mapa, pôr pinos (um criando nota nova), mover
      um pino, medir uma distância com a régua (ajuste a `escala` do bloco) e entrar num mapa aninhado.
- [ ] Renomear no app uma nota que tem pino no mapa: o pino continua ligado (no Obsidian, renomear não atualiza o
      pino — avisar se for um problema).
- [ ] "Versão dos jogadores": callouts `[!segredo]`, a camada "Segredos" e os pinos secretos somem.
- [ ] No Obsidian, os blocos `runas-calendario` e `runas-mapa` aparecem como código (esperado) e as propriedades
      `_mundo` como texto, não como data.

## Etapa 8 — Livros

### Fase 8a — estrutura em notas e editor

- [ ] Abrir `Livros/Guia de Valdris` do cofre de teste no Obsidian: capítulos como notas comuns e `estrutura` como lista de links.
- [ ] Renomear um capítulo em Notas, voltar ao livro e conferir ordem, texto e links; repetir com edição externa pelo Obsidian.
- [ ] Conferir conflitos com o Obsidian aberto durante edição de capítulo e reordenação; nenhuma gravação deve sobrescrever uma versão externa.
- [ ] Criar partes, capítulos e seções após a seleção; incluir notas de “Fora do livro”; corrigir um link quebrado pelo frontmatter.
- [ ] Em Android real, arrastar pela alça na cortiça, inclusive com rolagem entre cartões distantes, e editar com teclado virtual.
- [ ] Conferir os formatadores nos três modos, nos temas claro e escuro; prévia paginada permanece para a 8b.
- [ ] Windows e Obsidian não foram executados localmente nesta fase. Linux/Electron e navegador em 320 px foram verificados.

### Fase 8b — prévia paginada

- [ ] Conferir Ctrl+P no diálogo nativo do Electron, sobretudo no Windows: papel correto, escala 100%, sem cabeçalhos extras do driver e impressão das cores de fundo. O motor de impressão A4 foi conferido no Linux, sem impressora física.
- [ ] Abrir o Caderno de formatadores nos quatro temas e quatro tamanhos; avaliar em especial caixas, colunas, imagens, fórmulas e tabelas perto das quebras. Capturas de referência em `docs/imagens/livros-8b/`.
- [ ] No Obsidian, conferir `tema`, `pagina`, `capitulos_nova_pagina`, `capa`, `creditos` e `contracapa` como propriedades comuns; editar externamente com o formulário de capa aberto e conferir a recusa de conflito.
- [ ] Renomear o título na prévia e conferir os links atualizados; o título continua sendo o nome da nota do livro.
- [ ] Testar livros reais longos e imagens grandes; a medição atual cobre o exemplo de 9 páginas e o corpus de formatadores.
- [ ] Android real: alternar Escrever/Prévia com teclado aberto; a largura de 320 px foi validada no navegador.

### Fase 8c — exportações

- [ ] Exportar um livro em PDF pelo diálogo de salvar do desktop (Linux e Windows) e comparar com a prévia nos quatro temas e tamanhos; o PDF A4 do Caderno de formatadores foi conferido no Linux, pelo smoke.
- [ ] Abrir o EPUB num leitor (Calibre, Thorium, Livros do celular) e, se der, passar no EPUBCheck: capa, sumário, imagens, fontes e capítulos na ordem.
- [ ] Abrir o DOCX no Word e no LibreOffice: títulos, caixas, colunas, tabelas, imagens e quebras de página; fórmulas aparecem em LaTeX e diagramas Mermaid como aviso.
- [ ] Exportar um livro real longo, com muitas imagens grandes, e medir o tempo.
- [ ] Navegador e Android: o PDF sai pelo diálogo de impressão ("Salvar como PDF"); EPUB e DOCX são baixados.

## Etapa 7 — Campanhas e quadros

- [ ] Abrir `Campanhas/Cinzas de Valdris/Quadro.canvas` do cofre de teste no Obsidian depois de editar no app: cartões, cores, grupo e ligações iguais; campos desconhecidos mantidos.
- [ ] Criar uma sessão pela campanha e conferir a nota e o evento na Agenda (lembrete de 1 dia, contagem na tela inicial); abrir os dois no Obsidian.
- [ ] Revelar uma pista, avançar um relógio, mover uma missão no quadro de missões e mudar a atitude de um NPC; conferir o Markdown no Obsidian.
- [ ] Exportar o diário da campanha (.md) no desktop pelo diálogo de salvar.
- [ ] Android real: quadro com toque (arrastar, ligar, zoom pelos botões; pinça ainda não existe) e seletor de coluna das missões.
- [ ] Windows e Obsidian não foram executados nesta fase; Linux/Electron (smoke com e sem `--write`) e navegador em 390 px foram verificados.

---

## Imagens nas notas (C1)

- [ ] Copiar uma imagem de verdade (captura de tela com Print Screen, "Copiar imagem" no navegador) e colar com Ctrl+V numa nota no modo Editar e no Código: o arquivo `Imagem colada AAAAMMDDHHmmss.png` aparece na pasta de anexos do Obsidian e a imagem aparece na nota.
- [ ] Arrastar uma foto do gerenciador de arquivos para o meio de uma nota: entra numa linha própria, no lugar onde soltou.
- [ ] Botão "Inserir imagem" da barra do editor: escolher várias imagens de uma vez.
- [ ] Colar texto copiado de uma planilha ou de um documento (que também leva uma "foto" do trecho): tem que colar o texto, não uma imagem.
- [ ] No Obsidian, mudar "Local padrão para novos anexos" (Arquivos e links) para "Mesma pasta do arquivo atual" e para uma pasta fixa, reabrir o cofre no app e colar de novo: o arquivo vai para o lugar certo e o Obsidian mostra a imagem.
- [ ] Cofre em somente leitura: o botão some e colar ou arrastar não grava nada.
- [ ] Windows: colar e arrastar (Linux/Electron e navegador foram verificados; Android só com o cofre real, na etapa A).

## Tamanho e posição das imagens (C2)

- [ ] No modo Editar, passar o mouse numa imagem: o menu (esquerda, centro, direita, largura total, tamanho original) e a alça do canto mudam o link (`![[mapa.png|direita|300]]`); conferir no modo Código.
- [ ] Celular: o menu e a alça aparecem ao tocar, com alvos de 44 px; arrastar a alça com o dedo.
- [ ] Reinstalar o snippet (Configurações › Snippet runas-codex.css) e abrir a mesma nota no Obsidian: posições iguais às do app no modo leitura. Conferido numa cópia isolada do Obsidian 1.14.4 (imagem em `docs/imagens/anexos/`); falta o seu cofre e o seu tema.
- [ ] Prévia e exportação dos Livros com imagens posicionadas (as classes `pos-*` valem também nas páginas).
- [ ] Configurações › Anexos sem uso: conferir a lista num cofre real antes de mandar algo para a lixeira.

---

## Etapa 9 — Mestre pelo celular (C3)

- [ ] Ligar a sala no computador, abrir "Controlar pelo celular" no painel Sala e ler o QR com o celular (mesma Wi-Fi): a mesa abre no navegador do celular, com a marca "Mestre remoto".
- [ ] Mover um token, desenhar, criar parede e trocar a cena transmitida pelo celular; conferir que aparece no computador e na tela dos jogadores.
- [ ] Mexer ao mesmo tempo no computador e no celular; as mudanças dos dois lados aparecem nos dois.
- [ ] "Trocar chave" e "Desconectar" no computador: o celular mostra que a conexão caiu; o link antigo não abre mais.
- [ ] Gerar o link público e abrir a mesa do mestre pelo celular em dados móveis (HTTPS pela Cloudflare).
- [ ] Importar uma imagem de token pelo celular (galeria ou câmera).
- [ ] Tablet e celular deitado: até a X3 (layout por toque), a mesa usa o layout do desktop. Captura do celular em pé em `docs/imagens/vtt-9/`.
- [ ] Windows: firewall pedindo permissão para a porta da sala na primeira vez.

## Atualizações (botão "Verificar atualizações")

- [ ] Instalar a pré-release `v0.1.0-beta.1` (Windows `.exe`, Linux AppImage e `.deb`), abrir Configurações › Verificar atualizações: aparece a `v0.1.0-beta.2`, com "O que mudou".
- [ ] "Baixar e instalar": no Windows o instalador abre e o app fecha; no AppImage o app reinicia já na beta.2; no `.deb` o pacote abre no instalador do sistema (pede a senha). Conferir a versão nova em Configurações.
- [ ] Sem internet, ou com o GitHub fora: a mensagem de erro aparece e nada muda.
- [ ] Android: a linha explica que o APK novo se baixa pela página de versões.

## Etapa 10 — Migração dos plugins de RPG do Obsidian (C4)

- [ ] Numa **cópia** de um cofre que use Calendarium, Leaflet, Fantasy Statblocks ou Initiative Tracker: abrir no app,
  liberar a gravação e ir em Importar / Exportar › "Plugins de RPG do Obsidian". Conferir as contagens, abrir a prévia
  de algumas notas e migrar.
- [ ] Depois de migrar, abrir a mesma cópia no Obsidian (com o snippet `runas-codex.css`): statblocks como callout, o
  bloco original some quando guardado em `%% … %%`, e os blocos `runas-*` aparecem como código. Conferido numa cópia
  isolada do Obsidian 1.14.4 com os exemplos; falta o seu cofre e o seu tema.
- [ ] Calendário convertido: o dia da semana e a fase da lua de hoje batem com o que o Calendarium mostrava.
- [ ] Mapa convertido: os pinos ficam no mesmo lugar que os marcadores do Leaflet (os testes conferem a conta; falta
  um mapa de verdade com imagem grande).
- [ ] Calendário do site Fantasy-Calendar: exportar o JSON de um calendário seu e escolher na tela.
- [ ] Backup: Configurações › Backups mostra o backup feito antes da migração.
- [ ] No Obsidian, `data_mundo` aparece com o campo de data (o Obsidian deduz pelo formato; o arquivo continua com o
  texto entre aspas). É assim desde a Wiki (ADR 0010); vale decidir se fica.

## Limitações conhecidas (não precisam de teste agora)

- **Android sem cofre real:** o acesso ao cofre no Android é um spike da etapa 2 que ficou para depois; no APK, Notas
  e Agenda usam o cofre de exemplo em memória (nada é salvo ao fechar o app).
- **Lembretes no desktop só com o app aberto** (pode estar minimizado). Bandeja e iniciar com o sistema ficam para
  depois.
- Ainda sem: timelapse do gráfico, prévia de link ao passar o mouse, comandos `/`, abas e painéis divididos,
  enquete de data pela sala, importar/exportar mesas.
- Campanhas: pacote de campanha (exportar/importar), tesouro, diário dos jogadores e avaliação pela sala ficam para depois (ADR 0011).

## Etapa 8 — Livros: fase 8d (X2), importações

- [ ] Na lista de Livros, importar um documento real do Homebrewery e outro do GM Binder, conferir os avisos e comparar a prévia com o original: caixas, colunas, blocos largos e quebras. CSS próprio não é reproduzido; imagens por URL ficam como links.
- [ ] Importar um DOCX real do Word e outro do LibreOffice, escolhendo H1 e H2 na prévia: capítulos, negrito, itálico, listas, tabelas (inclusive células mescladas) e imagens raster.
- [ ] Abrir `Livros/<Livro>/` no Obsidian, com o snippet atualizado: nota do livro, capítulos na ordem e imagens em `Anexos/` como arquivos comuns. Conferir também uma imagem dentro de tabela.
- [ ] Windows e Android real: seletor de arquivo, cancelamento, prévia e confirmação; no Android, persistência no cofre real depende da C8.
- [ ] Importar duas vezes o mesmo título: a segunda pasta recebe outro número. Em falha de gravação, conferir a pasta informada e as notas preservadas antes de tentar novamente.
- [ ] Importar um livro longo com muitas imagens e conferir os limites informados (20 MB de entrada, 30 s por conversão, DOCX até 100 MB descompactados).

## Corretor ortográfico sem rede (ADR 0018)

- [ ] Abrir o app instalado (Linux e Windows) e escrever numa nota uma palavra errada ("palavrra"): ela fica
  sublinhada. (As sugestões no clique direito ainda não existem; entram na C5a.)
- [ ] Windows: depois de usar o editor, a pasta `%APPDATA%\runas-codex\Dictionaries` tem o `pt-BR-3-0.bdic` copiado
  pelo app; com o Windows em outro idioma, o app continua corrigindo em pt-BR e não aparece outro dicionário lá.

## Etapa 9 — VTT no toque (X3)

- [ ] Celular Android real: criar uma mesa em memória no APK, mover tokens, desenhar à mão livre, usar régua,
  criar paredes/portas, regiões e luzes só por toque. Tocar no vazio desmarca; arrastar no vazio seleciona em retângulo.
- [ ] Começar um traço ou arrasto e acrescentar o segundo dedo: o mapa move/aproxima, sem deixar desenho ou edição.
  Soltar um dedo antes do outro não cria objeto. Interromper com troca de aplicativo também cancela a prévia.
- [ ] Toque longo num objeto abre editar/ocultar/apagar; testar alças de tamanho e giro de token/imagem e os dois
  raios da luz. Conferir encaixe e botão “Ignorar grade”.
- [ ] Conferir desfazer/refazer, mover uma casa, espelhar, ocultar e apagar pelos botões. Editar no desktop enquanto
  o mestre remoto está conectado: desfazer no celular deve recusar sobrescrever uma alteração posterior do desktop.
- [ ] Celular de 320 px, tablet em pé/deitado, temas claro/escuro: gavetas, folha de propriedades, teclado virtual,
  seleção de arquivos e rolagem interna, sem rolagem lateral da página.
- [ ] Tela de toque no desktop: gestos e alças; depois repetir com mouse, roda, botão direito e atalhos.
- [ ] Com sala no desktop, abrir o link do mestre no celular e operar só por toque enquanto um jogador acompanha.
  Hospedar a sala no Android permanece na X7; a mesa em memória não persiste após fechar o APK.
- [ ] Repetir o mapa de 4096 px com névoa e luzes num aparelho físico e comparar fluidez com o artefato do CI.

A X3 foi conferida no emulador Android 15 (CI): 31,8 FPS na cena simples e 24 FPS no mapa de 4096 px com névoa e
luzes, com resolução adaptada para 1 e GPU por software. Os números e capturas estão na ADR 0006; a conferência em
aparelho físico acima continua necessária.

## Notas: links, gráfico e notas pessoais (C5a)

- [ ] Prévia de link: na leitura, passar o mouse num link; no modo Editar, com Ctrl apertado; no celular, tocar e
  segurar (a prévia sobe do pé da tela e o link não abre). Link para `#título` e `#^bloco` mostra só o trecho.
- [ ] Digitar `@` e parte do nome de uma nota; escolher; conferir o `[[…]]` no modo Código. Um e-mail não abre a lista.
- [ ] Painel Links › "Menções sem link" de uma nota citada pelo nome em outras: "Linkar" e conferir no Obsidian que o
  texto lido não mudou.
- [ ] Copiar link da nota, de um título (sumário) e do bloco do cursor; colar no Obsidian e conferir que abre o lugar
  certo (o `^id` criado aparece no fim do parágrafo).
- [ ] `runas://`: no app **instalado**, "Copiar link" › "Endereço runas://", colar num navegador ou no terminal
  (`xdg-open 'runas://…'` no Linux) com o app aberto e com o app fechado; a nota abre. Abrir o app duas vezes traz a
  mesma janela.
- [ ] Timelapse no gráfico global (botão ▶) num cofre grande.
- [ ] Fixar, colorir e arquivar pelo menu de etiqueta da barra da nota; conferir as propriedades `fixada`/`cor` e a
  pasta `Notas/Arquivo/` no Obsidian.
- [ ] Captura rápida `Ctrl+Alt+N` com o app em segundo plano, no Windows e num Linux com X11. No Wayland (GNOME 50.1)
  o portal já está ligado, mas o Electron 44 ainda não abre a sessão de atalhos (ADR 0019); conferir de novo quando
  o Electron for atualizado.
- [ ] PIN: Configurações › Privacidade › "Bloquear o espaço Notas com PIN"; fechar e abrir o app, errar e acertar o
  PIN; "Bloquear" no topo da lista de Notas.
- [ ] Clique direito numa palavra errada no editor (app desktop): sugestões, "Adicionar ao dicionário" e
  recortar/copiar/colar.


## Notas: organização e busca (C5b)

- [ ] Busca da lista de Notas num cofre real: `tag:npc`, `path:Lugares`, `"frase exata"`, `-termo`, `a OR b`,
  `line:(rei morto)`, `section:(aparência olhos)`, `[local:Valdris]` e `/reg(ex)?/`; comparar com a mesma busca no
  Obsidian.
- [ ] Buscar e substituir (botão ao lado do gráfico): prévia, desmarcar uma nota, "Fazer backup e substituir"; conferir
  o zip novo em Configurações › Backups e o texto no Obsidian. Com uma nota aberta e editando, o que foi digitado entra
  antes da troca.
- [ ] Painel "Prop.": criar uma propriedade de cada tipo; conferir no Obsidian que data e data-hora aparecem com o
  seletor de data dele e o link como link. Uma chave `data_mundo` continua como texto.
- [ ] Favoritos: estrela na barra da nota, no sumário (título), na pasta (passar o mouse) e no resultado da busca;
  abrir cada um pela seção Favoritos. Num cofre com marcadores do Obsidian, eles aparecem com a marca "Obsidian".
  Renomear uma nota favorita e conferir que o favorito acompanha.
- [ ] Voltar/avançar: botões da barra da nota, `Alt+←`/`Alt+→` fora do editor e os botões laterais do mouse (Windows e
  Linux). Depois de "Nova nota", voltar não cria outra nota.
- [ ] Arrastar uma nota e uma pasta para outra pasta (e para a raiz) no app desktop; conferir no Obsidian que os links
  continuam funcionando. Arrastar uma nota da árvore para dentro do editor insere `[[link]]`.
- [ ] Ordem da lista (botão de setas): cada opção, e a escolha lembrada depois de fechar o app.

## C5c — painéis e ferramentas de notas

- [ ] Desktop: abrir notas em abas, fixar, arrastar entre painéis, empilhar, dividir para baixo/ao lado e restaurar
  um workspace após fechar o app. Abrir em outro monitor; editar a mesma nota nas duas janelas e conferir o conflito.
- [ ] Com edição pendente na janela extra, fechá-la e trocar de cofre pela principal: conferir que a edição foi salva;
  provocar conflito pelo Obsidian e conferir a opção de continuar editando antes de fechar sem salvar.
- [ ] Celular/tablet físico, claro e escuro: ações da aba, seletor de painel, workspace, teclado virtual e rolagem de
  tabelas, sem rolagem lateral da página. Cofre real no Android depende da C8.
- [ ] Abrir os `.base` do próprio cofre e embeds com `#Visão`; conferir filtros e `this`, fórmulas, agrupamento,
  resumos e ordenação. Fórmula ou função não suportada deve avisar sem regravar o arquivo.
- [ ] Blocos `dataview`: testar listas e tabelas com FROM/WHERE/SORT/LIMIT. JavaScript, TASK/CALENDAR e comandos
  fora desse conjunto não são executados. Conferir também no live preview e com o espaço Notas bloqueado.
- [ ] Extrair seleção com links e mesclar notas de pastas distintas: conferir a prévia, propriedades preservadas no
  bloco YAML, imagens, backlinks e cartões de arquivo dos quadros. A origem deve continuar recuperável na lixeira.
- [ ] Histórico: editar, guardar uma versão, comparar, restaurar, desfazer a restauração pelo histórico e renomear a
  nota. Fechar e abrir o app: as versões ficam neste aparelho, separadas por cofre.
- [ ] Recuperar da lixeira uma nota apagada no Obsidian e um anexo; destino existente deve recusar sem substituir.
- [ ] `/tabela`, `/callout`, `/link`, `/imagem`, `/data`; não devem abrir dentro do YAML ou de código. Contagem com
  acentos e emoji. Atalhos personalizados, conflitos e restauração dos padrões, incluindo Ctrl+P na prévia de Livros.
- [ ] Importar um snippet CSS do Obsidian, ativar/desativar e reiniciar. Ícones/cores de notas e pastas, inclusive
  depois de mover/renomear. Classes exclusivas do Obsidian podem precisar de ajuste no snippet.

## Atualização Ubuntu pelo aplicativo

- [ ] Instalar uma vez a versão corrigida e, quando houver uma posterior, usar Configurações › Verificar › Baixar e
  instalar: conferir o diálogo de autorização do Ubuntu, atualização pelo APT sem abrir o Centro de Aplicativos e
  reinício com a versão nova. Confirmar que notas em edição, inclusive janelas extras, foram salvas.
- [ ] Cancelar a autorização: o app mostra o cancelamento e permanece aberto, sem anunciar sucesso.
- [ ] Com outro gerenciador de pacotes aberto, conferir espera/erro legível sem fechar o app. Se houver conflito ao
  salvar uma nota, o app permanece aberto para resolver antes de reiniciar.

## C6a — fechamento da Wiki

- [ ] Geradores: criar resultado, editar e guardar como nota; conferir sem rede e no Obsidian.
- [ ] Tabelas: pesos, encadeamento de outra nota, erro de ciclo e destino inexistente; leitura e live preview.
- [ ] Idioma: traduções, pronúncia, regras e filtro nos dois sentidos; novo artigo traz exemplo editável.
- [ ] Galeria e áudio com anexos reais; spoiler abre por clique/teclado também no Obsidian.
- [ ] Repetições de eventos por dias/meses/anos no calendário fictício, com data final e dias inexistentes. Na visão
  dos jogadores, eventos secretos não aparecem.
- [ ] Crônicas: trocar era na linha do tempo e abrir o mapa; conferir imagens, zonas, rotas, rótulos e camadas
  secretas. Criar/remover desenhos por pontos e camadas de imagem, inclusive depois de fechar e abrir o cofre.
- [ ] Windows, Obsidian e áudio real ficam na conferência manual; Android ficou para a tarefa complementar.

## C6 — Wiki, Campanhas e Agenda (Codex, 17/10/2026)

- Em Linux e Windows, ligar a bandeja, fechar a janela, reabrir pelo ícone e sair pelo menu; conferir lembrete
  agendado com a janela escondida. Autorun permanece C9.
- Com dois jogadores reais e um espectador, apresentar artigo público e privado, enviar diário, avaliar uma sessão,
  responder enquete de data e sinalizar Carta X. Só o mestre deve ver resultados privados; só o destinatário deve
  ver o artigo privado. Gravar diários/resultados antes de abrir outra atividade ou fechar o mundo.
- Navegar Wiki → Campanhas → Mesa mantendo sala; encerrar no banner e trocar de cofre. Conferir importação de
  encontros para iniciativa presencial, tesouro e gerador de aventuras.
- Conferir camadas/eras do mapa, recorrência fictícia, dicionários e tabelas encadeadas com um cofre real.
- Em tela touch física, testar pinça, seleção de cartões, arrasto conjunto e recorte/restauração. Capturas e testes
  automatizados não substituem multitouch físico nem revisão por leitor de tela. Android vai para a tarefa posterior.

## X5 — fechamento dos Livros

- [ ] Em um livro real: citar personagens/locais pelo painel da Wiki, transcluir um artigo e conferir no Obsidian.
- [ ] Ligar índice/glossário no acabamento, preencher termos e os resumos dos artigos. Conferir ordem e referências
  de capítulo/página na prévia/PDF e os links do EPUB em um leitor.
- [ ] A4/Carta/A5/6x9: margens, sangria e marcas de corte em impressora física; fundos, texturas e marca d’água.
- [ ] CSS de tipografia/cores modifica só o papel. CSS inválido mostra o erro e não é aplicado.
- [ ] Exportar HTML e abri-lo sem internet; abrir RTF no Word/LibreOffice. Conferir acentos e imagens. RTF usa
  tabulações para tabelas e avisos para diagramas; para fidelidade de página, usar PDF.
- [ ] Markdown único mantém a ordem e caminhos do cofre. Extrair o ZIP e abrir como cofre no Obsidian, incluindo
  transclusões e anexos.
- [ ] Modo foco, máquina de escrever, comentários no cursor e histórico de versões do capítulo: guardar, comparar e
  restaurar, inclusive com alterações externas para conferir a recusa de conflito.
- [ ] Android: conferir na tarefa complementar da revisão completa, após C8/X7 (fora desta rodada).

## X8 e pedido adicional de imagens/contadores

- Conferir preferências 85–140%, três paletas, claro/escuro, modo tablet e movimento reduzido em Linux/Windows e com
  Orca/NVDA. Testar Tab/Escape/retorno de foco nos diálogos e na paleta, inclusive diálogos sobrepostos.
- Criar cofre vazio: tour, oito exemplos, pasta `Anexos/Imagens`; remover exemplos para `.trash`, preservar notas sem
  marca e recuperar pela lixeira. Conferir zero artigos sem página escrita e zero mesas sem manifesto.
- Colar/arrastar/importar imagens em vários espaços, renomear pelo link, pelo botão da nota e pelo botão direito;
  repetir o mesmo arquivo em duas notas e num quadro/mapa. Reunir arquivos com nomes iguais e conferir no Obsidian.
- Conferir fonte/zoom e menus no teclado virtual e multitouch físicos. Android não foi implementado/testado nesta
  rodada. O roteiro completo está em `docs/tarefas/concluidas/revisao-completa-complementar.md`.


## W1 — categorias da Wiki

- [ ] Categoria real com 100+ artigos: início limita cinco recentes, abrir categoria mostra 24, “Mostrar mais” amplia
  por 24; rolar com retratos pesados e conferir carregamento lazy, busca por apelidos/campos, ordem e persistência da lista.
- [ ] Retrato em propriedade e primeira imagem no corpo, sem tipo e sem imagem: conferir no Windows/Linux e no
  Obsidian, inclusive imagens em `Anexos/Imagens`, nomes duplicados e caminhos com acento/porcentagem.
- [ ] Alternar visão dos jogadores: notas secretas não entram na contagem, busca, filtros ou cards; artigo recém
  alterado fora do app deve atualizar os resultados após releitura.
- [ ] Criar a partir de subcategoria e conferir tipo/pasta sugeridos; tema claro/escuro, 320 px e fontes ampliadas.
- [ ] Personalizar Nova nota e conferir ajuda de Configurações, dica do botão e paleta com a combinação efetiva.


## Atualizador Ubuntu — beta.6

- [ ] Instalar manualmente a beta.6 sobre beta.4/5 (elas ainda executam o comando APT antigo).
- [ ] Da beta.6 para uma versão posterior, testar o botão Baixar e instalar, autorização gráfica, senha cancelada,
  bloqueio do APT, dependência ausente e reabertura. Os testes não instalam pacotes no sistema do desenvolvedor.
- [ ] Conferir que o perfil de fontes é removido após sucesso/falha e que não houve download de dependências.

## Beta.7 — sem metas de palavras e Configurações compactas

- [ ] Livros: estante e editor mostram só palavras e capítulos; criar livro novo não grava `meta_palavras`. Um livro
  antigo com `meta_palavras` abre normalmente.
- [ ] Wiki: a página inicial não mostra mais o cartão de progresso/meta.
- [ ] Configurações no desktop (janela larga e estreita) e no celular: duas colunas sem buracos; tudo cabe a partir de
  320 px. Conferir Aparência (tema, paleta, tamanho, animações, tablet, restaurar), Primeiros passos (tour, adicionar
  e remover exemplos), Imagens (criar pasta, reunir), bandeja do desktop dentro de Agenda e lembretes, atalhos
  editáveis e restaurar, trechos CSS (adicionar, importar, cancelar, ligar/desligar, remover).
- [ ] A aparência da sala do VTT (botão de paleta na mesa) continua abrindo e mudando tema e tamanho.

## Beta.8 — dois cliques no quadro

- [ ] No quadro (Canvas e Campanhas › Quadro), com mouse: dois cliques num cartão de texto abrem a edição dele, sem
  criar outro; dois cliques num cartão de nota abrem a nota; dois cliques no vazio criam um cartão de texto.
- [ ] O mesmo no celular/tablet com toque (dois toques).

## Beta.9 — datas com a sigla do calendário

- [ ] Ficha de um personagem (Editar): escrever `ANO-MM-DD SIGLA` grava `nascimento_mundo` assim; sem sigla ou com
  sigla inexistente, a ficha recusa. Idade, dia da semana e era conferem com o calendário da sigla.
- [ ] Wiki com dois calendários: nascimento num e morte no outro; cada um aparece na linha do tempo do seu calendário.
- [ ] Cofre com datas antigas (sem sigla): Wiki › Calendário mostra o aviso; "Acrescentar a sigla" regrava as datas e
  o aviso some. No Obsidian, as datas aparecem como texto com a sigla.
- [ ] Nova sessão de campanha: a data do mundo vem com a sigla.

## Beta.11 — linha do tempo com vários calendários e sincronização

- [ ] Wiki com dois calendários (ex.: Valknut, Rúnico e Arthuriano): a linha do tempo abre com o que tem
  acontecimentos; marcar os dois mostra gráficos separados até sincronizar, e no mesmo eixo depois.
- [ ] Calendário › Sincronizar: gravar "este dia = aquele dia"; o bloco ganha `correspondencias`; o Dia escolhido
  mostra a data no outro calendário; "Alinhar o hoje" e "Definir hoje" (digitado) atualizam os dois.
- [ ] Digitar uma data inexistente em "Definir hoje" mostra o erro e não grava.


## beta.12 — Personagens da campanha na wiki

- No Elenco, criar um personagem em uma wiki e selecionar um já existente; abrir o artigo pelo cartão.
- Trocar/limpar o jogador e desvincular; conferir que o artigo permanece na Wiki e pode ser vinculado novamente.
- Usar o mesmo artigo em duas campanhas com jogadores diferentes; conferir que alterar um não afeta o outro.
- Em campanha antiga, adicionar um artigo e desvincular perfis antigos até esvaziar o elenco; reabrir a campanha e
  conferir os vínculos e as presenças históricas. Não há migração automática de arquivos antigos.
- Conferir o formulário e os botões em 320 px, tablet e desktop, nos temas claro/escuro e em dispositivos físicos.

## C8 — Android com o cofre real (ADR 0015)

No celular (Android 11 ou mais novo, de preferência um aparelho médio), com o APK do PR da C8:

- [ ] Configurações › Cofre › Abrir pasta: o Android pede "acesso a todos os arquivos"; depois, escolher a pasta do
  cofre do Obsidian (ex.: `Documents/Obsidian/…`). As notas aparecem; o cofre abre em somente leitura.
- [ ] Liberar a gravação, editar uma nota e abrir no Obsidian do celular: o texto é o mesmo; nada mais mudou no cofre
  (conferir com o Syncthing/Git, se usar).
- [ ] Com o Obsidian do celular, mudar uma nota aberta no Runas-Codex: a nota recarrega (ou avisa o conflito, se havia
  edição pendente).
- [ ] Digitar com o Gboard no editor (acentos, sugestões, apagar palavras inteiras): o texto sai certo.
- [ ] Tempo para abrir um cofre grande (anotar quantas notas e quantos segundos).
- [ ] Imagens das notas aparecem; tocar num PDF ou áudio abre no app do Android.
- [ ] Exportar o .ics da Agenda: o Android pergunta onde salvar.
- [ ] Compartilhar um link do navegador e uma foto da galeria com o Runas-Codex: vira nota em
  `Notas/Caixa de entrada/`, com a imagem embutida.
- [ ] Widget da Agenda na tela inicial: mostra os próximos eventos; tocar abre a Agenda.
- [ ] Lembrete de um evento do cofre real dispara com o app fechado.
- [ ] Configurações › Criar cofre numa pasta vazia: nasce com as pastas dos espaços e `.obsidian`, já gravável.
- [ ] Depois de cadastrar os segredos da chave (ADR 0015, seção 6): a Release traz o APK assinado.

### Fechamento do CI da C8 — 18/10/2026

O emulador Android 35 aprovou os 22 checks do smoke e o spike de 5 mil notas: `indexMs: 8415`, `heapMb: 18`,
`keyboardMs: 6509` (execução `39170127880`, ADR 0015, seção 5). Continuam pendentes os testes físicos acima.

- [ ] No Windows, editar a mesma nota em duas janelas, inclusive com o antivírus ativo: uma gravação deve vencer e a
  outra deve avisar o conflito. O runner apresentou `EPERM` transitório na troca do temporário em algumas execuções;
  as regras da gravação segura permaneceram intactas.

### Reserva SAF do cofre — Android A2

- [ ] Recusar “acesso a todos os arquivos”, aceitar a reserva e escolher um cofre da memória interna ou do cartão:
  abre em somente leitura. Liberar a gravação faz backup; editar e conferir no Obsidian.
- [ ] Reiniciar o celular: a árvore e o modo de gravação continuam lembrados. Cancelar o seletor mantém o cofre atual.
- [ ] Alterar uma nota pelo Obsidian enquanto o Runas-Codex está em segundo plano e voltar: relê a nota ou avisa o
  conflito se havia edição pendente. No SAF a atualização acontece ao voltar para o app.
- [ ] Imagens, áudio e PDF no SAF: aparecem na nota e abrem no aplicativo padrão; mover/renomear anexos mantém a
  interface atualizada. Conferir os dois temas a partir de 320 px.
- [ ] Revogar a permissão da árvore ou remover o cartão: o app oferece escolher novamente; nenhuma gravação parcial.
- [ ] Interromper uma gravação ou movimento SAF encerrando o processo: ao reabrir, o original volta ou fica preservado
  na `.trash` se o destino já estiver ocupado. Os testes JVM cobrem as etapas da recuperação; falta celular físico.
- [ ] Digitação rápida e composição com Gboard no cofre SAF; o teste do emulador envia teclas com cadência definida.

## Beta.13 — retorno da conferência manual pelo dono

O dono informou que concluiu os testes manuais desta rodada e que tudo está funcionando. A limitação relatada
após essa validação é selecionar como cofre uma pasta do notebook acessada por SMB em outro aplicativo de arquivos
no Android. A beta.13 restringe o seletor e o backend SAF à memória interna e ao cartão; falta verificar se o
aplicativo escolhido disponibiliza a pasta pelo SAF e se o uso pretendido é acesso remoto ou uma cópia local
sincronizada. A assinatura do APK continua dependendo da configuração da chave descrita na ADR 0015.

### Pastas de outros aplicativos — nova conferência após a beta.13

- [ ] Com acesso a todos os arquivos já liberado, usar Abrir pasta e selecionar a pasta disponibilizada pelo outro
  gerenciador. Conferir leitura, backup ao liberar gravação, alteração no arquivo sincronizado e persistência após
  reiniciar o Runas. Repetir Criar cofre em uma pasta vazia desse gerenciador.
- [ ] Cancelar o seletor mantém o cofre anterior. Revogar a permissão ou deixar o provedor indisponível deve mostrar
  o erro sem alterar arquivos; voltar ao app relê as mudanças recebidas do notebook pelo gerenciador.
- [ ] Conferir anexos por URI do outro aplicativo e a recusa de escrita quando ele não fornece as operações ou os
  metadados necessários. O CI usa outro aplicativo de teste; sincronização real continua sendo conferência física.

### Transferências e documentos — pedido após a beta.13 (2026-10-18)

Os testes manuais da beta.13 foram informados como aprovados pelo dono. Conferir somente os fluxos novos:

- Android e desktop: exportar `.runas` e ZIP de um espaço e do cofre inteiro, incluindo imagens e mesas. Levar
  ao outro aparelho, conferir a prévia e importar; abrir o ZIP no Obsidian. Notas e anexos devem permanecer iguais.
- Escolher notas específicas, com/sem notas ligadas; anexos devem acompanhar. Mesclar mantém conflitos; duplicar
  cria caminhos novos; substituir pede salvar o pacote de segurança. Cancelar esse destino não deve substituir nada.
- Alterar um arquivo no outro editor depois da prévia e confirmar: deve recusar a versão antiga. Em falha parcial
  de um provedor, conferir a quantidade informada e os arquivos presentes, sem perda da cópia de segurança.
- Android: cancelar os seletores de entrada/saída e escolher um destino oferecido por outro aplicativo. Testar
  documentos grandes dentro dos limites exibidos e a recusa acima deles, inclusive no aparelho com pouca memória.
- PDF/HTML/DOCX: selecionar notas de Wiki e Notas com tabelas, imagens, fórmulas e transclusões. Conferir a prévia,
  o sumário HTML offline e a versão dos jogadores sem segredos. No Android, salvar PDF pelo diálogo de impressão;
  cancelar a impressão deve manter o app utilizável. Conferir o DOCX no editor que será utilizado.

### Atualização do APK e indicações de teclado — próxima beta (2026-10-18)

- No Android, conferir Configurações, busca/paleta, impressão e ferramentas da mesa: sem Mod/Ctrl/Alt na interface,
  com as ações por toque presentes. Desktop deve continuar mostrando os atalhos. Notas com `<kbd>` conservam seu texto.
- Na beta assinada com chave permanente, usar Verificar quando houver uma versão posterior com a mesma assinatura:
  conferir versão e notas, baixar, negar e depois autorizar a instalação desta fonte. Cancelar o instalador deve
  manter o app utilizável; confirmar a atualização deve preservar cofre, escrita liberada e permissão SAF.
- Conferir rede indisponível e pouco espaço em cache: o erro deve ser explícito, sem marcar a versão como instalada.
  Não existe atualização silenciosa. A troca real entre dois APKs é coberta no emulador; conferir o comportamento
  do instalador e da autorização específica do aparelho do dono.
- APK debug antigo (até beta.13) tem outra assinatura. A nova beta não consegue substituí-lo automaticamente;
  planejar a migração manual preservando o cofre e exportando backups antes de remover uma instalação antiga.
  A implementação não desinstala nem apaga a versão antiga.

## Tarefas do plugin Tasks e tempo livre (ADR 0020)

Use uma **cópia** de um cofre de teste, com o plugin Tasks 8.6.0 no Obsidian.

- [ ] Configurações › Tarefas › Importar: as opções do `data.json` do Tasks aparecem iguais (filtro global, formato,
  estados personalizados, predefinições); o arquivo do Obsidian não muda.
- [ ] Numa nota: `- [ ] Beber 2L de água 🔁 every day 📅 <hoje>`. Concluir no Runas-Codex (live preview, modo leitura,
  numa consulta ```tasks, na Agenda) cria uma só ocorrência para amanhã, acima; abrir no Obsidian e conferir que a linha
  é a mesma que o Tasks gravaria concluindo lá. Repetir concluindo no Obsidian e abrindo no Runas-Codex.
- [ ] Mesma conferência com: formato Dataview, `🏁 delete`, `when done`, `every month` no dia 31, estados `[/]`, `[-]`
  e um estado personalizado, tarefa com `🆔`/`⛔` (bloqueada some de `is not blocked`).
- [ ] Blocos ```tasks copiados do Obsidian (filtros, `group by`, `sort by`, `limit`, `preset`, `view columns by
  priority`) mostram as mesmas tarefas nos dois apps; arrastar entre colunas muda a prioridade/data na nota.
- [ ] Editor: Ctrl+L alterna a tarefa da linha; Ctrl+Shift+T abre a janela "criar ou editar tarefa"; ao digitar
  `📅 ama` numa tarefa aparece a data de amanhã.
- [ ] Com o PIN do espaço Notas bloqueado, as tarefas de `Notas/` somem das consultas e da Agenda.
- [ ] Agenda › Tempo livre › Definir horários (ex.: 08:00–12:00 e 14:00–18:00): o dia mostra o total e as faixas; hoje
  mostra também o "livre daqui em diante"; o mês e a semana mostram o resumo em cada dia.
- [ ] Caso de aceitação: disponível 08:00–18:00 e eventos 09–11, 10–12 e 15–16 → **6 h** em 08–09, 12–15 e 16–18; uma
  tarefa com prazo nesse dia e um evento às 19h não mudam o total.
- [ ] Evento marcado "não ocupa o tempo", evento de dia inteiro (as duas escolhas), evento que passa da meia-noite e
  uma tarefa `- [ ] 09:00 - 10:30 …` com data agendada.
- [ ] Importar um `.ics` do Google Agenda com uma ocorrência movida e outra cancelada: a movida aparece no novo horário
  e a original some; a cancelada não aparece.
- [ ] Celular (Android) e 320 px: caixas com 44 px de toque, janela de edição e de tempo livre sem rolagem lateral.

## X4 e interface de escrita — conferência antes do merge (19/10/2026)

- [ ] No navegador, conferir os seis controles de Livros, galeria por categoria e Modo foco; sair pelo botão e Escape.
- [ ] Arrastar as bordas da navegação, lista/detalhes de Notas, referência/prévia de Livros, Wiki, Agenda, sessões,
      gráfico e propriedades da mesa; recolher e reabrir também no celular; conferir a persistência ao reabrir.
- [ ] Verificar nomes horizontais no seletor de Wiki e datas em uma linha em Agenda › Tarefas com prazo.
- [ ] Inserir `::: runas-colunas-1` até `::: runas-colunas-4`; conferir o fluxo na prévia e no PDF, sem retirar as
      quebras de colunas manuais. Abrir o DOCX/RTF no Word e no LibreOffice para conferir suas seções contínuas.
- [ ] Abrir Exportar… na nota, pasta, artigo, categoria e Wiki, e Exportar diário… nas sessões da campanha.
- [ ] Gerar versão dos jogadores; verificar PDF, DOCX e HTML sem o segredo e sem artigos secretos.
- [ ] Extrair o ZIP do Site offline e abrir index.html sem internet no computador e no celular; conferir links,
      imagens e fontes. Mapas são imagem e lista; controles interativos não acompanham o arquivo.
- [ ] Autorizar explicitamente o merge e uma eventual release depois da conferência do navegador, como solicitado.

### Conferência adicional de Livros — layout de escrita e celular (19/10/2026)

- Conferir a folha central e a faixa visual de formatação; selecionar uma palavra e aplicar Negrito/Itálico.
- No celular, conferir os ícones, dicas, abertura/recolhimento de Capítulos e Referências e os modos da nota.
- No foco, conferir a barra única (Voltar, Ações, Leitura/Editar/Código e Sair do Foco), a faixa fixa e o aproveitamento da altura.
- Conferir a precisão de cliques em notas longas, títulos e linhas quebradas após mudar fonte/tamanho e largura.
- Mandar capítulo/seção/parte para a lixeira e conferir a propriedade `estrutura` dos livros que o referenciam.
- Abrir o site extraído por `index.html` fora do navegador integrado, que bloqueia `file://`; testar os links offline.
- Validação local: 515 testes app + 178 desktop; typecheck, builds e smokes Electron de leitura/gravação passaram.

### Revisão das barras de Livros — 19/10/2026

- Conferir a ordem Voltar → Capítulos → Escrever no início da barra superior.
- Na direita, conferir Referências → Leitura → Editar → Código → Ações da nota, com o menu de ações flutuante.
- Conferir os cartões de 40 px e o tamanho anterior das categorias. A seta e dois cliques nas categorias recolhem/expandem os cartões; recarregar mantém a escolha.
- Confirmar conforto dos comandos compactos no aparelho físico, conforme tamanho pedido na revisão.

## Restauração da X4 e da X7 na main (21/10/2026)

- [ ] Livros: a faixa de formatadores, o Modo foco e os painéis redimensionáveis voltaram, iguais aos da beta.15.
- [ ] Exportar… aparece de novo na nota, na pasta, no artigo, na categoria, na Wiki e no diário das sessões.
- [ ] Agenda › Tarefas com prazo continua com as linhas do Tasks (#40), sem voltar à lista antiga.
- [ ] Android: hospedar a sala pelo celular (X7) funciona como na beta.15; o CI roda o `room-smoke`.

## Situação das conferências (21/10/2026)

As caixas acima nunca foram marcadas, mas a maior parte já foi conferida pelo dono. Este resumo diz o que vale; as
seções antigas ficam como histórico (o arquivo só recebe acréscimos).

**Aprovado pelo dono**
- Da etapa 1 até a beta.13: aprovado na conferência registrada em “Beta.13 — retorno da conferência manual pelo dono”.
- Android depois da beta.13 (pastas de outros aplicativos, transferências, atualização do APK, C8): o dono usa o app
  no celular todo dia e informou em 21/10 que está funcionando muito bem.

**Ainda falta conferir**
- **Tarefas do plugin Tasks e tempo livre (#40):** ainda não saíram em nenhuma versão; entram na próxima (beta.16).
  Inclui a conferência com o plugin aberto no Obsidian.
- **X4, só o que não muda no rework:** colunas automáticas (`::: runas-colunas-1` a `4`) na prévia, no PDF e no DOCX/RTF
  aberto no Word e no LibreOffice; “Exportar…” em cada módulo; versão dos jogadores sem segredos; site offline em ZIP
  aberto sem internet. A parte visual da escrita de Livros será refeita pelo rework e conferida de novo.
- **X7, sala hospedada no celular:** funciona na rede local; pela internet (Cloudflare) não abre, porque o túnel não
  existe no Android. Passado ao Codex ([codex-durante-rework.md](tarefas/concluidas/codex-durante-rework.md), item 1).
- **Restauração da X4 e da X7 (#52):** os quatro itens da seção acima, na beta.16.

## Rework visual — F1 fundações (21/10/2026)

- [ ] Desktop: abrir Início, Notas, Agenda, Wiki, Campanhas, Livros, VTT, Importar e exportar e Configurações; conferir
  que o título da aba acompanha a rota, a migalha usa nomes legíveis e o item atual tem `aria-current`.
- [ ] Navegar apenas pelo teclado: abrir e fechar a paleta (`Ctrl+K`), o menu `Novo`, menus ⋯ e o seletor de abas; conferir
  foco visível de 3 px, setas/Home/End, Escape e retorno do foco ao acionador.
- [ ] Navegar entre duas rotas: conferir que o foco vai para o título da tela nova; ao trocar apenas o conteúdo no mesmo
  espaço, conferir o anúncio da mudança sem retirar o foco do conteúdo.
- [ ] Recolher e reabrir a navegação pelo botão e por `Ctrl+\`; conferir trilho de ícones, rótulos acessíveis e a
  preferência preservada ao recarregar. Repetir nos painéis laterais com botão de recolhimento.
- [ ] Repetir em tema escuro, claro, Floresta e Brasa, em 320 px, tablet e desktop; conferir sem rolagem horizontal,
  controles com alvo de toque de 44 px e texto legível.
- [ ] Em cofre somente leitura, conferir que `Novo` mantém as ações disponíveis e desabilita as que gravam; em cofre
  gravável, conferir que Evento, Artigo, Campanha e Livro abrem os mesmos diálogos dos botões de cada tela.

## Rework visual — F2 acessibilidade (21/10/2026)

- [ ] Configurações › Acessibilidade (ou `Ctrl+K` › “Acessibilidade”): a página rola até a seção e o foco vai para o
  título dela. Mudar cada opção e conferir a prévia ao lado mudando na hora.
- [ ] Espaçamento “Amplo” e “Muito amplo”, largura “Estreita” e “Larga” e fonte Garamond: abrir uma nota e um artigo da
  Wiki (leitura e edição ao vivo). Abrir a prévia de um Livro e conferir que as páginas **não** mudam.
- [ ] Fonte “Legível”: o app inteiro passa para a Atkinson Hyperlegible, inclusive sem internet; a prévia dos Livros
  continua com as fontes do tema do livro.
- [ ] Contraste alto nos temas claro e escuro e nas paletas Órbita, Floresta e Brasa. Com o contraste alto do sistema
  ligado, conferir se o app acompanha com a opção desligada (só funciona onde o sistema informa
  `prefers-contrast: more` ao app; no Linux isso não foi conferido).
- [ ] Sublinhar links, Sem transparências e Foco reforçado (navegar com Tab); Mostrar rótulos junto aos ícones no
  desktop e no celular (a barra do topo cresce e nada passa da tela em 320 px).
- [ ] “Restaurar padrão” da Acessibilidade volta só as opções dela; paleta, tema e barra inferior ficam.
- [ ] Android: Configurações › Aparência › Barra inferior do celular — trocar os atalhos e conferir a barra e o “Mais”.
- [ ] Sala do VTT (jogador e mestre pelo celular): o botão Aparência da sala mostra Aparência e Acessibilidade, sem a
  barra inferior.

## Rework visual — F3a editor compartilhado (22/10/2026)

- [ ] Abrir uma nota, um artigo da Wiki e uma sessão de campanha: uma barra só (voltar, título, modo, Salvo, Painel, ⋯).
  Conferir no menu ⋯ cada ação que antes era ícone: inserir link, imagem e modelo, renomear, favoritar, fixar/cor/ícone,
  arquivar, copiar links, histórico, extrair, mesclar, renomear imagens, exportar e mandar para a lixeira.
- [ ] Selecionar texto no Editar e no Código: a barra aparece sobre a seleção; Negrito, Itálico, Tachado, Destaque, Link e
  Mais funcionam; Alt+F10 entra na barra, setas andam, Esc volta ao texto. Ctrl+B e Ctrl+I também.
- [ ] Digitar `/` no começo de uma linha: o menu mostra Ações, Comandos e os grupos; digitar “tabe” filtra; Enter insere.
  Na Wiki, aparece também a seção Wiki (segredo de jogador, spoiler, tabela rolável…).
- [ ] Ctrl+/ abre a galeria Formatar com o foco na busca; “italico” acha Itálico; com uma palavra selecionada, Negrito a
  envolve e Quebra de página entra depois da linha, **sem apagar a palavra**.
- [ ] Código: frontmatter numa faixa e sem negrito, `%% revisão: … %%` em dourado, barra de status com linha e coluna;
  “Números de linha” liga e desliga e fica lembrado.
- [ ] Ctrl+E e Ctrl+Shift+E trocam o modo; o modo fica lembrado por espaço (Notas em Código, Wiki em Leitura…).
- [ ] Celular/Android: ao tocar no texto, a barra sobre o teclado aparece no lugar da barra inferior; Aa abre a galeria,
  `/` abre o menu de blocos, B/I/link/tarefa funcionam; a barra fica colada no teclado.
- [ ] Livros: o editor não mostra mais a faixa de formatadores; os modos e o menu ⋯ ficam no trilho (a F3b refaz a tela).

## Rework visual — F3b Livros (22/10/2026)

- [ ] Abrir um livro: a navegação do app recolhe para o trilho e volta ao sair. Barra: Livros, Sumário, título, Escrever ·
  Organizar · Prévia, estado e ⋯ do capítulo, Foco, Apoio e ⋯ do livro. Conferir cada item do ⋯ do livro.
- [ ] Sumário: pontos de status, palavras, capítulo atual marcado; “Novo capítulo” cria o capítulo no lugar certo da
  estrutura; “Fora do livro” recolhido, com “Incluir”.
- [ ] Linha do capítulo acima da página; clicar abre Apoio › Capítulo; mudar status e resumo e salvar atualiza o sumário
  sem conflito com o texto em edição.
- [ ] Selecionar um trecho: Comentar insere `%% revisão: … %%` depois dele; Apoio › Revisão lista, “Ir” seleciona e
  “Remover” tira. Citar da Wiki abre as Referências com o trecho; Citar e Transcluir inserem o link.
- [ ] Barra de status: palavras iguais às do sumário, “Modo: Visual/Código” troca o modo, máquina de escrever liga e
  desliga e fica lembrada.
- [ ] Organizar: cartões e lista; arrastar; menu de cada capítulo; Alt+↑/↓ com o capítulo focado (posição anunciada).
- [ ] Prévia: pagina, exporta e imprime como antes; “Fechar prévia” volta a Escrever.
- [ ] Foco: só a página e uma barra discreta; Esc sai.
- [ ] ⋯ do livro › Excluir livro: o diálogo diz quantos capítulos vão para a lixeira e quais ficam (fora da pasta ou usados
  por outro livro); confirmar manda o livro e os capítulos para `.trash` e volta à estante; dá para recuperar pela lixeira.
- [ ] Celular/Android: barra de uma linha; sumário e Apoio abrem por cima, um por vez; escolher capítulo fecha o
  sumário; Organizar e Prévia no fim do sumário; barra de formatação sobre o teclado.

## Rework visual — F4a Notas (22/10/2026)

- [ ] Lista de Notas: “+ Nova nota” e o menu ⋯ (nova pasta, nota do dia, nota aleatória, gráfico, buscar e substituir,
  exportar, lixeira, bloquear com PIN). A ordem fica ao lado da busca e diz a ordem atual.
- [ ] Painel da nota: abas Links, Propriedades, Sumário e Gráfico pelo teclado (setas), com os contadores.
- [ ] Gráfico: botão Lista mostra a tabela (nota, ligações, liga com); abrir pela tabela; a escolha fica lembrada. No
  gráfico local, as notas ligadas aparecem como botões embaixo do desenho.

## Rework visual — F4b Wiki (22/10/2026)

- [ ] Barra da Wiki: trocar de wiki pelo menu; estreitar a janela e conferir que as telas que não cabem vão para “Mais”
  (sem cortar nem rolar); Exportar e Nova wiki no ⋯.
- [ ] Artigo: abas Ficha, Relações, Citado em e Links, com contadores; Mostrar pela sala e mídia na Ficha.
- [ ] Categoria: “Novo …” como ação principal e Exportar no ⋯.
- [ ] Calendário: “+1 dia” ao lado de Hoje; abas Dia, Hoje no mundo, Sincronizar (com dois calendários) e Ajuda.
- [ ] Linha do tempo: Calendários e Filtros abrem e fecham; zoom, Ajustar à tela e Lista (tabela com data, acontecimento,
  trilha e fim); rótulos perto da borda direita aparecem do lado esquerdo do ponto.
- [ ] Relações: a teia enquadra ao abrir; tabela “quem · relação · com quem” com links.
- [ ] Ferramentas: escolher um gerador na lista gera na hora; “Gerar de novo”; guardar como nota.

## Rework visual — F4c Campanhas (22/10/2026)

- [ ] Barra da campanha: trocar de campanha pelo menu; estreitar a janela e conferir “Mais”; Tela do Mestre no fim.
- [ ] Cores das sessões: planejada dourada, jogada verde, cancelada apagada no painel, na lista e na linha do tempo.
- [ ] Sessões: “+ Nova sessão” e o ⋯ com as duas exportações do diário (Markdown e PDF/HTML).
- [ ] Missões no computador: com a janela estreita, a quinta coluna fica cortada com sombra e barra de rolagem à vista;
  arrastar entre colunas grava o status. No celular: seletor de coluna com as contagens e uma coluna por vez.
- [ ] Elenco: o ⋯ de cada NPC e facção abre na Wiki e tira da campanha.
- [ ] Ferramentas: escolher na lista; a escolhida volta ao reabrir.
- [ ] Quadro (campanha e Notas): “continua…” nos cartões cortados; Ajustar altura; escrever num cartão pequeno faz ele
  crescer; Tab passa pelos cartões, setas movem, Shift+setas move mais, Enter edita; o arquivo abre igual no Obsidian.
- [ ] Tela do Mestre: tela inteira com Agora, Elenco e Notas fixadas; iniciativa funciona dali; fixar e desafixar nota;
  Esc fecha e o foco volta. No celular: abas Agora, Elenco e Notas fixadas.
- [ ] Painel no celular: próxima sessão primeiro, estatísticas no fim e recolhidas.

## Rework visual — F4d Agenda (22/10/2026)

- [ ] Cabeçalho: “+ Evento” cria no dia escolhido; o ⋯ abre Enquete de data, Tempo livre, Importar .ics e Exportar .ics.
  Na busca `Ctrl K`, “Tempo livre” e “Exportar .ics” levam à Agenda e abrem o mesmo diálogo.
- [ ] Mês só pelo teclado: Tab entra na grade uma vez; setas, Home/End, PageUp/PageDown (com e sem Shift) movem o dia;
  ao passar do fim do mês, a grade troca de mês e o foco continua no dia. Com o leitor de tela (Orca ou NVDA), cada
  dia é lido com o nome completo, “hoje” e a quantidade de eventos; trocar de mês com ‹ › é anunciado.
- [ ] Mês com o mouse: o título do evento aparece antes da hora; “+N no dia” abre o dia no painel.
- [ ] Painel: Dia, Evento e Tarefas; escolher um evento abre a aba Evento; a aba Dia ou Tarefas volta ao reabrir a Agenda.
- [ ] Evento de sessão: “Abrir sessão” leva à nota; o estado da sessão aparece; Pular esta data (evento repetido) e
  Mandar para a lixeira estão no ⋯.
- [ ] Semana e Dia: Tab numa coluna, setas escolhem a hora, Enter abre o diálogo com a hora preenchida; com quatro
  eventos ao mesmo tempo aparece “+N”, que leva ao dia.
- [ ] Lista: “Mostrar mais 60 dias” estende a lista.
- [ ] Diálogo: salvar sem título mostra o aviso e põe o foco no título; editar um evento com local e sessão abre
  Detalhes e Sessão; a nota gravada abre igual no Obsidian (Full Calendar).
- [ ] Lembretes: no Android sem a permissão de alarmes exatos, o aviso aparece no painel e o botão leva à permissão.
- [ ] Celular: o calendário vem primeiro; tocar num dia sobe o painel; Esc ou o botão do painel fecha; o botão
  flutuante cria um evento. Sem rolagem para os lados em 320 px.

## Rework visual — F4e personalização (ADR 0027, 22/10/2026)

- [ ] Campanha › menu do nome › Personalizar: escolher Brasa e a coroa; a barra, as abas, os botões e o “Nova
  sessão” mudam de cor; o cartão em Campanhas mostra a capa e o brasão. Abrir a nota no Obsidian com o snippet ligado:
  `cor: brasa`, `icone: coroa` e `cssclasses: [runas-cor-brasa]`; título e links no tom.
- [ ] Cor livre muito clara (ex.: `#ffff00`): o diálogo avisa que ajustou; no tema claro o texto continua legível.
- [ ] Agenda: os eventos de sessão da campanha ficam na cor dela (mesmo os antigos, com `cor: red`).
- [ ] Wiki › categoria › ⋯ › Personalizar categoria: cria `Personagens/Personagens.md` com `tipo: categoria`; a nota
  não aparece entre os artigos; cartões sem imagem mostram o ícone na cor; a descrição aparece no topo e no cartão da
  página inicial; o artigo mostra a etiqueta da categoria na Ficha.
- [ ] Elenco: personagens, NPCs e facções com retrato ou símbolo do artigo; sem imagem, o ícone da categoria.
- [ ] Sessão com `capa`: a imagem aparece na lista de sessões.
- [ ] Configurações › Aparência › desligar “Usar a cor de cada campanha e categoria”: tudo volta à paleta. Ligar o
  contraste alto: idem.

## Rework visual — F5 Início, Configurações, Transferir e VTT (22/10/2026)

- [ ] Início, Painel da campanha e Tela do Mestre mostram a mesma próxima sessão (com evento na Agenda e sem nota de
  sessão; com nota de sessão e sem evento; com os dois ligados).
- [ ] Campanha com uma sessão `status: planejada` de data passada: aviso no painel e na Tela do Mestre; “Marcar como
  realizada” grava `status: realizada` na nota (conferir no Obsidian); “Remarcar” abre a sessão.
- [ ] Início em 1366 px: destaque, espaços, Retome o fio, No horizonte e Centelhas na primeira tela. Em 375 px, sem
  rolagem para os lados.
- [ ] Centelhas: capturar duas ideias cria `Notas/Entrada.md`; riscar uma, “Limpar as usadas” e “Desfazer”; abrir a
  nota no Obsidian (riscadas aparecem riscadas e não entram nas consultas do Tasks).
- [ ] Configurações no computador: o índice leva a cada seção; Ctrl K › “Acessibilidade” cai na seção. No celular:
  `/config` lista as seções; cada uma abre sozinha, com “Configurações” para voltar.
- [ ] Importar e exportar: os três cartões; o resumo muda com a seleção; Gerar documento mostra a prévia; Pasta para o
  Obsidian gera ZIP Markdown; o botão principal fica no canto (no celular, na largura toda).
- [ ] VTT: cartões maiores, Mesas recentes com uma mesa aberta antes; ⋯ › Importar mesa abre a importação.

## Correções do Codex durante o rework (21/10/2026)

- [ ] Android: abrir uma mesa hospedada no celular e conferir o aviso de que o link público pela internet ainda não está
  disponível; na mesma rede Wi-Fi ou no ponto de acesso, o link local e o QR continuam funcionando. Hospedar no desktop
  e conferir o link público pela Cloudflare.
- [ ] Livros: importar um Homebrewery com bloco cercado de várias linhas dentro de `{{note …}}` e de
  `<div class="note">`; conferir que todas as linhas, inclusive a cerca de fechamento, permanecem dentro da caixa.
- [ ] PIN: executar o teste do app repetidamente; conferir que o hash é validado pelo formato e pelo PIN, sem depender
  de uma sequência específica aparecer no hash aleatório.

## Wayland e fechamento da mesa X6 (22/10/2026)

- [ ] Linux Wayland: executar `runas-codex --captura` com o app fechado e aberto; conferir que a nota nova aparece. Em
  GNOME, criar e remover o atalho do sistema em Configurações quando o botão do rework estiver disponível; no KDE,
  conferir a ação “Captura rápida” do arquivo `.desktop`.
- [ ] VTT: importar um `.uvtt`/`.dd2vtt` com mapa embutido e paredes, uma cena JSON do Foundry com porta, token e luz,
  e uma lista de tokens em lote. Conferir que imagens externas geram aviso e não são baixadas.
- [ ] VTT: criar um pino com caminho `Wikis/...md`, abrir pelo duplo clique e conferir que o caminho não aparece na
  projeção dos jogadores. Com a sala aberta, mover um token e conferir que o mapa permanece e só o objeto alterado é
  atualizado na Vista dos Jogadores.

## C9 sem interface (22/10/2026)

- [ ] Rodar os dois `--smoke` do Electron e conferir no JSON `network.violations: []`; simular uma URL externa fora da
  sala/atualização e conferir que o smoke falha.
- [ ] Conferir os artefatos do workflow Release: `.deb`, AppImage, NSIS e APK assinado; abrir, criar atalho e desinstalar
  cada um conforme o sistema, preservando o perfil do app.
- [ ] Repetir o benchmark de 10 mil notas no aparelho Android e registrar índice, busca, gráfico, heap e tempo de abertura.
  A referência local do desktop está na [ADR 0030](adr/0030-c9-desempenho-rede-instaladores.md).

## C7 — backups agendados e conflitos de sincronização (22/10/2026)

- [ ] Em Configurações, definir um horário e retenção, fechar/reabrir o app e conferir que a agenda permanece; esperar o
  disparo ou avançar o relógio do sistema e conferir um ZIP novo fora do cofre.
- [ ] Criar uma cópia `Nota.sync-conflict-YYYYMMDD-HHMMSS-dispositivo.md` pelo Syncthing e uma `Nota (conflicted copy).md`
  pelo Obsidian Sync; conferir o aviso, a indicação do original e que nenhuma versão é sobrescrita.
- [ ] Arquivar uma cópia pelo aviso, conferir que ela foi para `.trash` e que o original continua abrindo; testar também
  a restauração da lixeira. A implementação está descrita na [ADR 0031](adr/0031-c7-backups-conflitos-sync.md).

## Tasks — pendências da matriz (22/10/2026)

- [ ] Na paleta, usar cada comando “Definir tarefa: …” sobre uma linha com tarefa e conferir que o estado, as datas e a
  recorrência seguem as regras do Tasks.
- [ ] Em uma consulta, usar `path includes {{query.file.outlinks}}`, `{{query.file.outlinksInBody}}` e
  `{{query.file.outlinksInProperties}}`; conferir os mesmos resultados no Obsidian com Tasks 8.6.0.
- [ ] Abrir “Busca rápida de tarefas”, digitar parte da descrição e conferir que a nota de origem abre no ponto certo.

## Versão 0.1.0-beta.16 (23/10/2026)

Entram o rework inteiro (F1–F5, PRs #54–#65), os itens do Codex (#58 e #62) e as correções da revisão. As listas de
cada fase e do Codex estão acima; nesta versão, conferir também:

- [ ] Atualizar da beta.15 para a beta.16 pelo botão “Verificar atualizações” (desktop e Android) e conferir que o cofre,
  o PIN e as preferências continuam.
- [ ] Com o PIN das Notas bloqueado: o Início não mostra as Centelhas nem notas de Notas/ em “Retome o fio”; a captura
  continua gravando; a Busca rápida de tarefas não mostra tarefas das Notas.
- [ ] Agenda: editar um evento com local, apagar o local e conferir que a seção Detalhes continua aberta.
- [ ] Instalar de novo o snippet `runas-codex.css` e conferir no Obsidian a cor de uma campanha personalizada.


## R5 — mestre pelo navegador com a sala no Android (25/10/2026)

- [ ] Celular hospedando e tablet/notebook na mesma rede: revelar o link/QR do mestre no painel Sala; confirmar o aviso
  de controle da mesa. QR/link permanecem escondidos até pedir. Conferir também teclado, temas e largura de 320 px
  quando o Claude Code concluir os textos/estados do painel.
- [ ] Pelo navegador, criar token, trocar a cena transmitida e tocar/parar áudio; com um jogador conectado, conferir
  projeção, visão, segredos e persistência ao reabrir a mesa no celular.
- [ ] Um segundo mestre é recusado. “Desconectar” encerra o primeiro; “Trocar chave” também invalida o link anterior.
- [ ] Repetir com cofre em pasta direta e no SAF: importar imagem e ler mapa/áudio com Range sem revelar assets privados
  ao jogador.
- [ ] Apagar a tela do celular e continuar comandando pelo tablet; confirmar o serviço ativo e repetir por alguns minutos
  com a política de bateria do aparelho. A notificação nunca mostra a chave do mestre.
- [ ] Desligar/religar sala, trocar mesa/cofre ou retirar permissão de gravação: navegador anterior perde acesso; a sala
  nova tem outra chave. Conferir fechar o navegador e entrar novamente sem precisar “Desconectar”.

O núcleo e o transporte reutilizam o contrato do mestre remoto do desktop. A interface existente reconhece
`VttApi.master`; ajustes de texto e revisão visual do painel pertencem ao Claude Code (PR #67). Não há mudança na
`RemoteVttApi`, na CSP, no túnel público nem nos testes do mestre remoto desktop.

- [ ] Mestre remoto no desktop: confirmar que cenas existentes carregam tokens, paredes e demais objetos da cena. A R5
  também corrige o argumento opcional da consulta remota, mantendo a diferença entre “todos” e “sem pai”.

## R5 — painel de controle por outro aparelho (25/10/2026)

A interface foi concluída pelo Codex por solicitação explícita do dono, substituindo o encaminhamento ao Claude Code
registrado acima. O mesmo bloco atende Android e desktop com instruções específicas para cada hospedeiro.

- [ ] Em celular/tablet físicos, nos temas claro e escuro: abrir Sala, conferir “Controlar por outro aparelho”, revelar
  e esconder link/QR. A mesa continua no celular que hospeda; somente um aparelho controla pelo navegador.
- [ ] Com TalkBack e leitor de tela desktop: conferir título do bloco, rótulo do link, estado expandido, avisos de
  conexão, erro e sucesso. Com teclado, conferir Tab, Shift+Tab, Enter e Espaço e o retorno de foco após as ações.
- [ ] Copiar o link; se o sistema negar a cópia, conferir a mensagem e a seleção do campo para copiar manualmente.
- [ ] Com mestre conectado, usar “Trocar chave” e “Desconectar” no painel: o navegador perde acesso, o estado se
  atualiza e o foco retorna ao controle de revelar. Trocar chave deixa o novo link/QR ocultos até pedir novamente.
- [ ] Repetir no desktop, com link local e público, conferindo a indicação de gravação no computador.

Verificação local automatizada do componente: teclado/foco, estados de falha/recuperação, cópia, troca de chave e
desconexão; reflow e alvos de 44 px em 320, 768 e 1280 px nos dois temas. A árvore de acessibilidade foi inspecionada;
leitura falada em TalkBack/leitor desktop e uso físico permanecem não verificados. O teste da sala no emulador também
exercita os controles reais do painel e registra `android-controle-mestre.png`.

- [ ] Na própria mesa, o aviso global de sala aberta não cobre o painel. Ao navegar para outra tela, o aviso volta a
  oferecer “Voltar à mesa” e “Encerrar sala”. A Carta X permanece visível também dentro da mesa até confirmar a pausa.

## Livros L1 — prévia ao lado do texto (25/10/2026)

Decisões na [ADR 0033](adr/0033-livro-impresso.md). Capturas em `docs/imagens/livros-l1/`.

- [ ] Abrir um livro em Escrever e clicar em **Prévia ao lado** na barra: as páginas aparecem à direita, com a página do
  capítulo aberto contornada e o título mais próximo do cursor marcado.
- [ ] Digitar no capítulo (inclusive um título novo `## …`): cerca de meio segundo depois a página se refaz com o texto
  ainda não gravado, sem piscar, e a marca acompanha o cursor.
- [ ] Trocar de capítulo pelo sumário: a prévia vai até a página onde ele começa. Com **Seguir o texto** desligado, ela
  fica parada onde você deixou.
- [ ] Clicar num título dentro da página (inclusive o título de outro capítulo): o editor abre aquele capítulo com o
  cursor no título.
- [ ] Testar **Largura**, **Página** e **Duas** (livro aberto: a capa sozinha à direita) e arrastar a borda do painel.
- [ ] No ⋯ da prévia: “Ir para a página do cursor”, “Mostrar só este capítulo” (a numeração recomeça em 1) e “Diagramar e
  exportar…”.
- [ ] Abaixo de 1400 px de largura, abrir o Apoio fecha a prévia e vice-versa; abaixo de 1200 px, abrir a prévia recolhe
  o sumário.
- [ ] O modo que era “Prévia” agora se chama **Diagramar**; exportar PDF, EPUB e DOCX e imprimir com Ctrl+P continuam
  iguais.
- [ ] No celular: o ícone de livro na barra (“Ver a página”) abre a página do cursor em tela cheia; as setas trocam de
  página; **Texto** (ou Esc, com teclado) volta ao mesmo ponto. Conferir também o que o botão Voltar do Android faz com a página aberta. **Foco** agora fica no menu ⋯ do livro.
- [ ] Em 320 px, a barra do livro cabe inteira (antes o último ⋯ ficava fora da tela).

## Livros L2 — limpeza do PDF (25/10/2026)

Decisões na [ADR 0033](adr/0033-livro-impresso.md).

- [ ] Exportar o PDF do Valknut: sem as caixas tracejadas em volta dos blocos `::: runas-colunas-2`; o arquivo bem menor
  que os 17 MB de antes (Imagens: Tela); `pdffonts` (ou as propriedades do PDF) mostra a EB Garamond como TrueType.
- [ ] Cada capítulo com um título só: “Magias” e “Equipamentos” não se repetem; a Introdução mostra “Introdução” e
  depois “Início”; as seções (Magias de Fogo…) com o próprio título, sem sobretítulo nem régua.
- [ ] Nas colunas: “Manter Magia” não se parte em 4 linhas + 1; o nome de uma magia (**NOME**\ + custo) não fica sozinho
  no pé da coluna; a imagem que vem logo depois do texto fica junto dele.
- [ ] Diagramar › Imagens: Tela, Gráfica e Original; a prévia avisa quando uma imagem fica abaixo de 200 ppi impressa.
- [ ] Abrir o PDF num leitor com painel de marcadores (Okular, Acrobat): os títulos aparecem como marcadores, o título do
  documento é o do livro e o PDF é marcado para leitor de tela.
- [ ] Imprimir (Ctrl+P): sai sem o fundo creme; com “Fundo do papel na impressão” ligado, sai com ele. O PDF exportado
  continua com o fundo.

## Livros L3 — Estilo do livro e modelos (26/10/2026)

Decisões na [ADR 0033](adr/0033-livro-impresso.md).

- [ ] Diagramar: o painel **Estilo do livro** à esquerda. Trocar entre Manual de RPG, Grimório (com moldura), Romance,
  Moderno e Leitura fácil: a prévia muda na hora e, um segundo depois, o livro ganha `modelo:` (o `tema:` antigo some).
- [ ] Livros antigos com `tema: pergaminho`, `moderno` ou `minimalista` abrem com o modelo equivalente marcado.
- [ ] Tipografia: trocar as fontes de títulos e de texto, o tamanho (− e +), a entrelinha e o alinhamento; voltar ao
  valor do modelo apaga a propriedade do livro. **Desfazer** volta o último ajuste.
- [ ] Cores: papel, texto e destaque; “Fundo também na impressão”; textura e marca d’água.
- [ ] Página: tamanho, colunas do livro (1, 2, 3), capítulos em página nova, margem, sangria e marcas de corte. Um
  capítulo com `colunas: 1` nas propriedades sai em uma coluna; o que usa `::: runas-colunas-2` continua como está.
- [ ] **Salvar como modelo…**: cria `Livros/Modelos/<nome>.md` (abra no Obsidian: propriedades comuns) e o livro passa a
  usá-lo; outro livro pode escolher o mesmo modelo no painel; mudar uma propriedade da nota de modelo muda os dois.
- [ ] Fonte do cofre: pôr um `.ttf` ou `.otf` em `Anexos/Fontes`; ele aparece em “Do cofre” nas listas de fontes e o PDF
  sai com ela.
- [ ] Exportar EPUB e HTML com o Grimório e com o Moderno: cores e fontes iguais às da prévia; DOCX com a cor de destaque.
- [ ] Celular: Diagramar aparece (antes ficava em branco); o botão **Estilo do livro** abre o painel acima das páginas;
  sem rolagem para os lados em 320 px.

## Livros L4 — capa, sumário, aberturas e cabeçalhos (26/10/2026)

Decisões na [ADR 0033](adr/0033-livro-impresso.md).

- [ ] Estilo do livro › Partes do livro › Capa: Clássica (moldura), Ilustrada (imagem grande) e Faixa (faixa colorida de
  borda a borda). Em “Editar capa e créditos…”: título na capa e edição separados do nome da nota; a imagem escolhida
  nas miniaturas do cofre ou “Do computador…” (vira anexo perto do livro).
- [ ] “Sumário com o número das páginas”: o sumário sai depois da capa e dos créditos, com “Cap. 1”, as seções recuadas e
  o número certo de cada página; no PDF exportado, clicar numa linha leva à página.
- [ ] Capítulos: abertura Simples (“Capítulo 1” sobre o título), Faixa e Página inteira (com a imagem de `imagem:` do
  capítulo, se houver); numeração em algarismos, romanos ou sem número; letra capitular (não aparece num primeiro
  parágrafo de uma linha).
- [ ] Cabeçalho e rodapé: o cabeçalho não aparece na capa, no sumário nem na página que abre o capítulo; trocar para “Só
  o capítulo” e “Nenhum”; número da página no centro, na margem externa ou sem número.
- [ ] Páginas espelhadas: margem de dentro maior, número do lado de fora, capítulo sempre começando numa página da
  direita (com uma página em branco antes, quando precisa). Imprimir em frente e verso numa impressora de verdade.

## Livros L5 — fichas de RPG e hifenização (26/10/2026)

Decisões na [ADR 0033](adr/0033-livro-impresso.md).

- [ ] Escrever uma magia como ficha (`> [!magia] Nome`, `> **Custo:** 1 PV · **Tipo:** Feitiço · **Alcance:** Área`, o
  texto, `> **Ampliação:** …`, a imagem): no livro sai o nome em versalete, “1 PV · Feitiço · Área” em itálico, Ampliação
  e Truque marcados e a imagem dentro da ficha, sem nenhuma régua. Um `**Material:**` vazio não aparece.
- [ ] As outras fichas: `[!runa]`, `[!habilidade]`, `[!item]`, `[!criatura]` (atributos em linha), `[!raca]`,
  `[!classe]`, `[!efeito]`. No Obsidian (com o snippet ligado), cada uma é um callout com cor e ícone próprios.
- [ ] Estilo do livro › Fichas: Tipográfica, Fundo suave e Faixa no nome.
- [ ] Caixas sem réguas no livro: descritivo (itálico, fundo suave), barra lateral, nota/dica/aviso/perigo (só o título
  pequeno colorido), segredo.
- [ ] Em Escrever, selecionar uma magia no formato antigo (nome em negrito, custo embaixo, o texto) › “Converter em ficha”
  na barra da seleção.
- [ ] Diagramar › “Versão dos jogadores (sem segredos)”: os segredos somem da prévia e do PDF; o arquivo sai com
  “(jogadores)” no nome.
- [ ] Hifenização: com o texto justificado, as palavras longas se partem no fim da linha com hífen (sem buracos grandes
  nas colunas); “Hifenizar em português” desligado volta ao de antes. Conferir se copiar texto do PDF não traz hífens
  estranhos.

## Versão 0.1.0-beta.17 (26/10/2026)

Entram os Livros L1–L5 (PRs #69, #71, #72, #73 e #74) e a R5 (PRs #67, #68 e #70). As listas de cada fase estão acima;
nesta versão, conferir também:

- [ ] Atualizar da beta.16 para a beta.17 pelo botão “Verificar atualizações” (desktop e Android) e conferir que o cofre,
  o PIN e as preferências continuam.
- [ ] Abrir no Diagramar um livro antigo (com `tema:`): ele abre com o modelo equivalente; trocar de modelo apaga o
  `tema:` do livro.
- [ ] Exportar o PDF do Valknut com o modelo e as fichas: comparar com o PDF de 25/10 (tamanho, fontes, títulos).
- [ ] Instalar de novo o snippet `runas-codex.css` (Configurações › Obsidian e anexos) e conferir uma ficha `[!magia]`
  no Obsidian.

## Livros — imagens dentro das fichas (26/10/2026)

- [ ] No Valknut, as magias de Fogo e de Água mostram a arte dentro da ficha no Diagramar e no PDF (a imagem continua
  fora do `>` na nota, como no Obsidian).
- [ ] Converter em ficha uma magia de Vida (nome em negrito, “Custo: 1 PV · Feitiço”, “Requisito: …”, texto e imagem):
  a imagem vai junto para dentro do `>` e não aparece “Custo: Custo:”.

## Agenda — tarefas no painel (26/10/2026)

- [ ] Agenda › painel › Tarefas: o texto da tarefa usa a largura toda; o prazo (📅) e a nota de origem ficam numa linha
  embaixo, com reticências quando o nome da nota é longo. Clicar no nome da nota ainda abre a nota.
- [ ] Numa consulta ```tasks numa nota larga, as tarefas continuam numa linha só (texto, prazo e nota).

## Versão 0.1.0-beta.18 (26/10/2026)

Entram as imagens dentro das fichas e as tarefas no painel da Agenda (listas acima); conferir também:

- [ ] Atualizar da beta.17 para a beta.18 pelo botão “Verificar atualizações” (desktop e Android).
- [ ] Exportar o PDF do Valknut e conferir as artes das magias de Fogo e de Água dentro das fichas.

## Versão 0.1.0-beta.19 (26/10/2026)

- [ ] Atualizar da beta.18 para a beta.19 pelo botão “Verificar atualizações” (desktop e Android).
- [ ] Numa ficha com “Requisito …” e uma linha `>` vazia antes do texto, conferir o espaço entre os campos e o texto, no
  Diagramar e no PDF.
- [ ] Livros: o Valknut aparece com a imagem de capa na lista; um livro sem `capa:` continua com a capa desenhada.
- [ ] Configurações no computador: cada item do índice mostra só a sua seção; Ctrl K › “Acessibilidade” abre a seção
  certa.

## Versão 0.1.0-beta.20 (28/10/2026)

- [ ] Atualizar da beta.19 para a beta.20 pelo botão “Verificar atualizações” no desktop e no Android.
- [ ] Abrir um artigo da Wiki e confirmar que o botão Painel alterna a lateral no desktop e no celular.
- [ ] Na lateral de um personagem ou organização, abrir Relações e adicionar um vínculo; conferir o contador e a visualização.
- [ ] Criar ou abrir uma categoria com título muito longo e conferir que o contador permanece dentro do cartão.

## Wiki: painel do artigo, cartões e botões arredondados (depois da beta.20)

- [ ] Wiki › um personagem: o painel mostra as abas Ficha, Relações, Citado em e Links logo abaixo de “Detalhes do
  artigo”, mesmo quando a ficha é mais alta que a tela; rolar o painel mexe só no conteúdo da aba.
- [ ] Aba Relações › “Adicionar”: escolher o tipo e a nota, gravar e ver o contador da aba subir.
- [ ] Botão “Painel” da barra da nota recolhe e expande o painel no computador; com a janela estreita (até 1100 px) e
  no celular, abre o painel por cima do texto, e o botão de recolher do painel fecha.
- [ ] O mesmo botão “Painel” numa sessão de campanha.
- [ ] Página inicial da Wiki: um artigo de nome comprido quebra em duas linhas dentro do cartão e o número de artigos
  continua dentro do cartão.
- [ ] Configurações: os interruptores têm o tamanho normal (no celular continuam fáceis de tocar); as pílulas de
  filtro de uma categoria têm 32 px de altura.

## Wiki: filtros escolhidos por categoria e categorias novas

- [ ] Personagens › Filtros › “Escolher filtros”: Espécie, Ocupação, Situação… aparecem em “Servem de filtro”;
  Retrato (imagem), Nascimento e Morte (data) e campos com mais de um valor numa nota aparecem em “Não servem”, com o
  motivo. Deixar só Espécie e Situação, salvar e ver só esses dois; conferir `filtros` na nota
  `Personagens/Personagens.md` no Obsidian. “Voltar ao automático” apaga a escolha.
- [ ] Um filtro com mais de 8 valores aparece como lista de escolha; cada pílula mostra quantos artigos têm o valor.
- [ ] Wiki › “Nova categoria”: criar “Monstros” (artigo “Monstro”) com campos Imagem, Habitat (link) e Perigo; a
  categoria aparece na página inicial e a página dela tem “Novo monstro”, que cria o artigo com essa ficha.
- [ ] Novo artigo › “Criar uma categoria”: criar “Plantas” e voltar ao Novo artigo com o tipo Planta escolhido.
- [ ] Monstros › ⋯ › “Ficha da categoria”: acrescentar um campo e ver o campo novo ao editar a ficha de um monstro que
  já existia; tirar um campo não apaga o valor gravado nos artigos.
- [ ] A nota `Monstros/Monstros.md` abre no Obsidian com `artigo`, `campos`, `secoes` como propriedades comuns.

## Wiki: geradores com mais opções

- [ ] Wiki › Ferramentas: 15 geradores (Nome, NPC, Taverna, Tesouro, Clima, Gancho, Rumor, Nome de lugar, Item mágico,
  Facção, Divindade, Sala de masmorra, Lenda, Mercador, Aventura). “Gerar de novo” várias vezes dá resultados
  diferentes; NPC e Taverna concordam o gênero (“Ana…, cartógrafa”, “O Javali Dourado”).
- [ ] Campanhas › Ferramentas › Gerar aventura traz também “Onde”.


## Versão 0.1.0-beta.21 (28/10/2026)

- [ ] Atualizar da beta.20 para a beta.21 pelo botão “Verificar atualizações” no desktop e no Android.
- [ ] Configurações › Ajuda: pesquisar “formatadores”, abrir o catálogo e conferir sintaxe, finalidade e rolagem da tabela em 320 px.
- [ ] Abrir os 22 tópicos da Ajuda, usar o índice por grupo e avançar pelo botão Próximo; conferir que o tour e as notas de exemplo continuam no fim.
- [ ] Wiki: repetir a conferência dos PRs #80–#82 (Painel/Relações, filtros e categorias personalizadas, 15 geradores).
- [ ] A sala Android: repetir a entrada do jogador e conferir que o selo “Jogador 1” aparece após a conexão.


## Wiki: geradores ×100, nomes por cultura e Ferramentas refeitas

- [ ] Wiki › Ferramentas: os geradores aparecem em quatro grupos (Pessoas, Lugares, Enredo, Mundo) e as tabelas
  `runas-tabela` dos artigos aparecem em “Tabelas da wiki”; rolar uma tabela que aponta outra rola as duas.
- [ ] Nome, NPC, Mercador e Aventura: trocar a cultura (27 culturas, inclusive Japonesa e Chinesa com o sobrenome
  antes, Nórdica e Árabe com patronímico, Tupi e Nahuatl sem sobrenome, Élfica, Anã e Órquica) e o gênero; a escolha
  fica lembrada ao voltar à tela.
- [ ] “Quantos: 5 / 10” mostra a lista numerada; “Usar” leva o resultado para o editor, “Copiar” copia e “Guardar na
  wiki” cria a nota em Geradores/ com o nome sugerido. “Recentes” traz de volta um resultado anterior.
- [ ] No celular (320 px): a lista de ferramentas vira o seletor “Ferramenta”, os botões têm 44 px e não há rolagem
  para os lados; temas escuro e claro.
- [ ] Gerar várias vezes cada gerador: resultados variados, sem frases repetidas visíveis.


## T6 — 10 mil notas sem travar

- [ ] No navegador, abrir `http://localhost:5180/?cofre-grande=10000` (ou um cofre real grande no desktop) e conferir
  Notas: a pasta Grande mostra 200 notas e “Mostrar mais 200 de … restantes”; abrir uma nota lá do fim pela busca
  deixa a lista mostrando até ela.
- [ ] Digitar na busca das notas sem a tela travar; limpar a busca volta à árvore na hora.
- [ ] Gráfico global com 10 mil notas num computador com placa de vídeo e no celular: aparece em poucos segundos,
  enquadrado, e o arrastar e o zoom respondem; com o cofre de exemplo o gráfico continua igual a antes.
- [ ] Pastas fechadas abrem e fecham normalmente, inclusive arrastando notas para dentro delas.


## R1 e T7 — revisão para a 1.0 e defeitos de tela

- [ ] Ler `docs/tarefas/concluidas/revisao-1.0.md` e decidir a ordem do que ficou aberto (D11, D13 e a revisão das Campanhas).
- [ ] Notas com várias abas: clicar no nome troca de aba, “Fechar” e “Ações da aba” continuam funcionando, o botão do
  meio fecha e arrastar reordena; com o teclado, Tab passa por nome, ações e fechar de cada aba.
- [ ] Árvore das Notas: os botões da pasta (Exportar, Aparência, Favoritar, Nova nota, Renomear) aparecem no hover e
  com o foco na pasta; no celular ficam sempre à vista sem cobrir o nome.
- [ ] Notas › Gráfico › Configurar: o painel abre abaixo da barra, sem cobrir o botão que o fecha, mesmo depois de
  visitar a Wiki.
- [ ] Wiki › Calendário no tema claro: as luas aparecem com um ponto colorido e o texto legível.
- [ ] No celular: caixas de seleção de Importar e exportar, Linha do tempo e segredos da campanha com 24 px; a trilha
  “Você está em” fácil de tocar.
- [ ] Conferências que a R1 não fez por falta de ambiente: teclado e diálogos, Orca/NVDA/TalkBack, texto a 140 %,
  Android físico, sala com dois aparelhos, impressão e o smoke `--write` no CI.

## T1 — backups agendados (29/10/2026)

- [ ] Configurações › Backups no computador: mudar o **Horário** para dali a dois minutos e deixar o app aberto (ou
  na bandeja); um backup novo aparece na lista e em **Abrir pasta** no horário.
- [ ] Mudar **Quantos guardar** para 3 e fazer quatro com **Fazer agora**: só os três mais recentes ficam.
- [ ] Desligar **Backup automático todo dia**: o horário fica desabilitado e o texto avisa que ainda sai um backup
  antes do primeiro salvamento do dia. Fechar e abrir o app: a escolha continua.
- [ ] No celular, Configurações › Backups explica o backup do primeiro salvamento do dia, sem campos de horário.

## T2 — cópias de conflito da sincronização (29/10/2026)

- [ ] Com o Syncthing (ou copiando à mão uma nota para `Nota.sync-conflict-20261029-101500-CELULAR.md` e mudando
  uma linha), o aviso “Cópia de conflito em …” aparece no topo do app, no computador e no celular.
- [ ] **Revisar** abre Configurações › Conflitos de sincronização com a data e o aparelho da cópia; **Comparar** mostra
  as linhas diferentes (− no original, + na cópia), legíveis nos temas escuro e claro.
- [ ] **Manter o original e arquivar a cópia**: a cópia vai para `.trash` e o aviso some; o original fica igual.
- [ ] **Ficar com a cópia**: o original passa a ter o texto da cópia; o texto antigo aparece no Histórico de versões
  da nota; a cópia vai para `.trash`.
- [ ] **Depois** esconde o aviso; uma cópia nova faz ele voltar.
- [ ] Uma cópia `Nota (conflicted copy).md` do Obsidian Sync também aparece, sem data.

## T3 — atalho do sistema para a captura rápida (29/10/2026)

- [ ] GNOME com Wayland (.deb e AppImage): Configurações › Editor e atalhos › Captura rápida › **Criar atalho**.
  Com o app fechado e com ele em segundo plano, <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>N</kbd> abre uma nota nova; o
  atalho aparece em Configurações do GNOME › Teclado › Atalhos personalizados. **Remover** tira o atalho.
- [ ] KDE: **Criar atalho** acrescenta a ação “Captura rápida” ao Runas-Codex do menu; escolher a tecla em
  Configurações do sistema › Atalhos e conferir a nota nova. **Remover** devolve o `.desktop` de antes (ícone e
  links `runas://` continuam).
- [ ] Windows: o cartão explica que o atalho do sistema é só do Linux, sem botão.

## T4 — importar cenas e tokens na mesa (29/10/2026)

- [ ] Mesa › Cenas › **Importar…** › Cena do Universal VTT com um `.dd2vtt` exportado do Dungeondraft: o resumo mostra
  tamanho, paredes, portas e luzes; a cena nova abre com o mapa, as paredes coincidem com as do desenho e as portas
  abrem e fecham. A vista dos jogadores respeita as paredes.
- [ ] Importar o mesmo arquivo duas vezes: as duas cenas ficam inteiras (uma não apaga as paredes da outra).
- [ ] Cena do Foundry: exportar uma cena no Foundry (“Exportar dados”) e importar; paredes, portas secretas, tokens e
  luzes no lugar certo; os avisos pedem o mapa e as imagens dos tokens. Escolher o mapa em **Trocar mapa** encaixa.
- [ ] Tokens em lote: com uma cena aberta, importar uma lista `.json` (exemplo na Ajuda › Mesa): os tokens aparecem
  na cena; sem cena aberta, o diálogo pede para abrir uma.
- [ ] Celular (320 px) e tema claro: o diálogo cabe na tela, com Cancelar e Importar visíveis acima da barra inferior.


## Campanhas: correções da revisão, Elenco (T9) e mapa de missões

- [ ] Sessão com evento na Agenda: mudar a data e a hora no painel da sessão muda também o evento; “Remarcar” do aviso
  de sessão atrasada leva ao mesmo campo. Nota da sessão com texto (“ótima”) mostra o aviso e não grava.
- [ ] Sessões: “Próximas” e “Jogadas”; a busca aparece com mais de 5 sessões; “Usar na Recapitulação” com o resumo da
  anterior.
- [ ] Missões no computador: “Mover para” em cada cartão, pelo teclado; arrastando, a coluna de destino fica tracejada.
- [ ] Painel: “+N” quando passa de 6 missões ativas ou NPCs; apagar relógio pede “Apagar?”; Linhas e Véus com o botão
  Acrescentar; segredos escondidos lembrados ao voltar.
- [ ] Ferramentas: − e + na quantidade do tesouro; “Remover” pede confirmação; ícone novo da aba (também na Wiki).
- [ ] Elenco com muitos NPCs: busca, filtros, agrupar, ordem e “Mostrar mais”; marcar e desmarcar “Apareceu” e conferir
  `(hostil, apareceu)` na nota da campanha no Obsidian; “Novo NPC” cria o artigo e já entra no Elenco; no celular,
  “Filtros e grupos” recolhido.
- [ ] Mapa de missões: nova missão com “Parte de” e “Depende de”; ver no Mapa e na Árvore; a corrente grava `parte_de`;
  “Gerar no Quadro” cria `Mapa de missões.canvas`, abrir no Obsidian, acrescentar um cartão, gerar de novo e conferir
  que o cartão continua.
- [ ] Ferramentas › Nova aventura: escolher cada estrutura, sortear o gancho e uma cena, criar; conferir no Mapa o arco
  e as setas (investigação: pistas abertas → esconderijo → confronto) e, no Obsidian, `parte_de` e `requer` nas notas.
- [ ] Na nota de uma sessão, clicar num link para uma nota que não existe: “Novo NPC” abre com o nome; criar como NPC
  (entra no Elenco, marcado como “apareceu”) e como Lugar.
- [ ] Sessões: o “Diário dos jogadores” aparece no fim quando há entradas guardadas pela sala.
- [ ] Wiki › Ferramentas com o dobro de opções (19.412) e 43 culturas: conferir as culturas novas (coreana com o
  sobrenome antes, finlandesa, húngara com o sobrenome antes, holandesa com “van”/“de”, armênia, georgiana, etíope
  com o nome do pai, havaiana, inuíte, quíchua e mesopotâmica sem sobrenome, e as inventadas halfling, gnoma,
  dracônica, infernal e feérica) e gerar várias vezes NPC, taverna, rumor e sala de masmorra.


## Versão 0.1.0-beta.22 (30/10/2026)

- [ ] Atualizar da beta.21 para a beta.22 pelo botão “Verificar atualizações” no desktop e no Android, sem perder cofre, PIN e preferências.
- [ ] Conferir T1 a T4 (Backups, Cópias de conflito, atalho da captura rápida, importar na mesa) e as seções acima desta: geradores e culturas, T6, R1/T7 e Campanhas.


## E1, T7, R1 no Android, R3 e R4 (30/10/2026)

- [ ] Campanhas › Elenco: “Grade” e “Lista” acima dos NPCs, como nas categorias da Wiki. Na grade, cada NPC é um
  cartão com a imagem do artigo (ou a inicial), atitude, “Apareceu” e o menu ⋯; a escolha continua ao reabrir o app.
  No celular, a grade tem duas colunas.
- [ ] Com Orca, NVDA ou TalkBack: ao abrir uma nota, um artigo, uma sessão, um livro ou um quadro, o leitor anuncia o
  nome como título (h1). No celular, o nome do livro some da barra mas continua sendo lido.
- [ ] Agenda: o link da nota de origem de uma tarefa fica mais fácil de tocar no celular.
- [ ] Sala hospedada no celular (Android): ligar a transmissão, tocar em **Gerar link público**, confirmar e abrir o
  link num aparelho fora da rede (dados móveis de outro celular). O jogador entra com o código; **Testar link**
  responde; com a tela do celular apagada por alguns minutos, o jogador continua conectado; **Desligar** derruba o
  link. O APK novo fica perto de 18 MB maior.
- [ ] Bateria da sala com link público: 30 minutos com a sala aberta sem túnel, com túnel parado e com um jogador
  mexendo no mapa; anotar a porcentagem gasta em cada caso (a meta da ADR 0032 é até 5 % por hora com o túnel parado).
- [ ] O resultado da revisão no Android (job `android-revisao`, artefato `Runas-Codex-android-revisao`): olhar as
  capturas em 320 px, deitado e com texto a 140 %.


## Versão 0.1.0-beta.23 (30/10/2026)

- [ ] Atualizar da beta.22 para a beta.23 pelo botão “Verificar atualizações” no desktop e no Android, sem perder cofre,
  PIN e preferências.
- [ ] Android: “Compartilhar com” um texto e uma foto da galeria continua criando a nota em `Compartilhados`.
- [ ] Android: tocar no widget da Agenda continua abrindo a Agenda.
- [ ] Conferir as seções “E1, T7, R1 no Android, R3 e R4” acima (link público da sala no celular, bateria, TalkBack).

## Lançamento da beta.23: gravação no Windows e teste da sala (30/10/2026)

- [ ] Windows: com o mesmo cofre aberto no Obsidian (ou com o antivírus analisando a pasta), editar uma nota no
  Runas-Codex e gravar várias vezes seguidas. Nenhuma gravação pode falhar com “operation not permitted”; se o
  Obsidian mudar a nota no meio, o app continua avisando que ela “mudou fora do app”.

## Versão 0.1.0-beta.24 (30/10/2026)

A beta.23 não foi publicada; as conferências dela (seção acima) valem para a beta.24.

- [ ] Atualizar da beta.22 para a beta.24 pelo botão “Verificar atualizações” no desktop e no Android, sem perder cofre,
  PIN e preferências.
- [ ] Conferir a gravação no Windows da seção “Lançamento da beta.23” acima.

## Próxima atualização: U1 a U14 (31/10/2026)

- [ ] **U1** Ubuntu: atualizar pelo botão “Verificar atualizações” com o `freedownloadmanager` ainda quebrado no
  sistema. O app deve reiniciar na versão nova (o erro do outro pacote fica só no log). Se o Runas-Codex não instalar,
  a mensagem diz qual pacote quebrou o APT e sugere `sudo dpkg --configure -a`, sem as linhas do `debconf`.
- [ ] **U2/U5** Menus ⋯ abrem inteiros, fora do cartão ou do painel: Elenco em Grade (inclusive na última linha), prévia
  ao lado dos Livros, nota aberta (com “Histórico de versões” e o atalho numa linha só), cartões da Wiki e das mesas.
  Perto da borda de baixo o menu abre para cima. Pelo teclado: seta para baixo abre, Esc e Tab fecham e voltam ao ⋯.
- [ ] **U3** VTT › Criar Sala: ⋯ de uma mesa › Renomear… e Excluir…; a mesa excluída aparece na lixeira do cofre
  (Notas › ⋯ › Lixeira do cofre). Com a sala dessa mesa ligada, excluir é recusado. No Android, o mesmo.
- [ ] **U4** VTT › Entrar Sala: endereço longo de uma sala recente cortado com reticências e a data à direita; arrastar e
  recolher o painel “Detalhes da sala” (o cartão do link ocupa o espaço); ícones das dicas alinhados. Em 320 px.
- [ ] **U6** Wiki: escolher “Editados por último” e um filtro numa categoria, sair e voltar: continuam. “Limpar
  filtros” limpa. No Elenco, situação e atitude também continuam por campanha.
- [ ] **U7** Campanhas › Missões: cartão compacto (ordem ao lado do título); ⋯ com Abrir, Mover para… e Mandar para a
  lixeira (com aviso de quem aponta para a missão). Abrir edita dentro da campanha, com “Voltar às missões” e o painel
  de situação, ligações e recompensa; “+ Missão” abre direto o editor. O mesmo ⋯ no Mapa e na Árvore.
- [ ] **U8** A tela inicial do VTT não mostra mais o aviso “A única parte do app que usa a rede”.
- [ ] **U9** Calendário da Wiki › Ano: meses em miniatura com intercalares numa faixa, estações, lua cheia e
  acontecimentos; tocar no nome abre o mês; tocar num dia mostra o dia no painel; setas, Page Up/Down e Home/End.
  Em 320 px, uma coluna. A escolha Mês | Ano é lembrada.
- [ ] **U10** Wiki: nome, ícone e contagem das categorias no mesmo centro vertical (também com nome em duas linhas).
- [ ] **U11** Mesa: selecionar um token abre as propriedades no trilho direito (no lugar do painel), com “Voltar a …”;
  a imagem e “Trocar” ficam à vista. No celular, abrem na folha de baixo.
- [ ] **U12** Token com 5 barras (por exemplo PV, PA, Sanidade, Mana, Moral): renomear, trocar a cor, subir e descer;
  “Sanidade” aparece como modelo em outro token; com dois tokens selecionados, “Acrescentar barra aos 2 tokens”. Na
  sala, com dois jogadores: “Só o mestre” não aparece para ninguém; “Mestre e dono” aparece só para o jogador dono do
  token; “Todos” aparece num inimigo. Uma mesa antiga com PV/PA/PE abre igual.
- [ ] **U13** Mesa: guardar um token (propriedades ou menu do objeto) e um mapa (Cenas › Guardar mapa na biblioteca);
  em outra mesa, aba Biblioteca: arrastar o token para o mapa e criar uma cena com o mapa (grade, paredes, luzes e
  regiões vêm junto). Exportar a biblioteca e importar o pacote em outro cofre (Importar e exportar). A biblioteca não
  aparece como mesa em Criar Sala.
- [ ] **U14** Mesa › Notas: escrever, trocar de painel, sair da mesa, fechar e reabrir o app: o texto continua.
  “Salvar Sessão” cria a sessão realizada na campanha escolhida, com a data de hoje e o texto em Anotações, e limpa as
  notas se marcado. Os Acontecimentos (rolagens, avisos das regiões) seguem embaixo, com “Copiar para a nota”.

## Versão 1.0.0 (T8, preparada em 31/10/2026)

A lista revisada do que conferir antes da tag está em [`docs/tarefas/concluidas/conferencias-1.0.md`](tarefas/concluidas/conferencias-1.0.md)
(seção A: só num aparelho real; seção B: funções novas desde a beta.21; seção C: o que saiu da lista e por quê).

- [ ] Atualizar de uma beta para a 1.0.0 pelo botão “Verificar atualizações” no Ubuntu (`.deb`), AppImage, Windows e
  Android, sem perder cofre, PIN e preferências.
- [ ] Conferir as seções A e B de `conferencias-1.0.md`; a tag `v1.0.0` sai depois disso (decisão D4).

## Campanhas: sobras da revisão (01/11/2026, ADR 0035)

- [ ] **Hoje no mundo:** Painel › Avançar › 1 dia, 1 semana e 1 mês mudam a data também na Wiki › Calendário (e nos
  calendários sincronizados). Uma sessão com data no mundo depois de hoje, marcada como Realizada, pergunta se o mundo
  avança; “Agora não” não muda nada.
- [ ] **Gravado:** na sessão, data, hora, data no mundo, nota, passos da preparação e resumo mostram “Gravado” ao sair
  do campo. No celular, digitar no resumo e tocar em “Voltar à nota” (sem tocar fora) grava; apagar a tela do celular
  com o campo aberto também.
- [ ] **Desfazer:** apagar um relógio (⋯ › Apagar), tirar um NPC ou uma facção do Elenco, desvincular um personagem e
  remover um item do tesouro: o aviso traz “Desfazer” por 10 s e devolve o item no mesmo lugar. Pelo teclado, o foco
  vai para o “Desfazer” quando o item apagado tinha o foco. Desfazer depois de mexer na nota recusa com aviso.
- [ ] **Relógios:** ⋯ › Editar muda nome, partes e tipo.
- [ ] **Ferramentas:** Tesouro (moedas, acrescentar, ⋯ › Editar e Remover), Iniciativa (turnos, rodadas, encontro) e
  Atividades pela sala funcionam como antes.
- [ ] **Quadro:** ⋯ do quadro › Renomear (os links acompanham) e Mandar para a lixeira; Novo quadro com cada modelo
  (Em branco, Mapa de missões, Mapa de relações, Linha do tempo, Investigação). Abra os `.canvas` no Obsidian.
- [ ] **Ligar missões:** Missões › Mapa: arrastar da bolinha de um cartão até outro grava “Depende de”; tocar na bolinha
  e depois em “Ligar aqui” também (Esc cancela). Ligação repetida ou em ciclo é recusada com aviso.
- [ ] **Pistas e missões:** Painel › Nova pista com “Destrava: …”; revelar a pista de uma missão em Ideias oferece
  ativá-la. A pista aparece no Obsidian como `- [ ] texto → [[Missão]]`.
- [ ] **Relógio da missão:** no painel da missão, Novo relógio; o relógio aparece no cartão (Colunas e Mapa); encher
  uma ameaça oferece “Marcar como Falhou”.
- [ ] **Recompensa:** concluir uma missão com recompensa (⋯, arrastar ou painel) oferece mandar para o Tesouro; o item
  chega com “Recompensa de [[missão]]” nas notas (o tesouro é criado se não existir).
- [ ] **Tela do Mestre › NPC improvisado:** escolher a cultura (lembrada), sortear, “Guardar na wiki”: o artigo nasce
  na wiki da campanha com o segredo num callout e o NPC entra no Elenco como “apareceu”.
- [ ] **O que mudou / Fios soltos:** na preparação de uma sessão planejada, o bloco “Desde a Sessão N”; no Painel, o
  cartão “Fios soltos” (só aparece com 3 sessões jogadas ou pistas de missões encerradas).
- [ ] **Elenco › Relações:** a lista bate com as relações dos artigos; “Gerar no Quadro” cria o Mapa de relações e,
  gerado de novo, mantém os cartões onde você os arrastou.
- [ ] **Missões › ⋯ › Mostrar aos jogadores pela sala:** com a sala ligada, o jogador vê só as missões conhecidas.
- [ ] Tudo em 320 px e no tema claro.

## Versão 1.0.0 lançada (01/11/2026)

- **Aprovado pelo dono em 01/11**: as conferências da 1.0 (seções A e B de
  [`conferencias-1.0.md`](tarefas/concluidas/conferencias-1.0.md)) tiveram êxito.
- Lançada no mesmo dia pelo workflow “Lançar versão” (tag `v1.0.0` no `6b3e96a`), com Linux, Windows e os jobs Android
  verdes: [página da versão](https://github.com/Player07x/Runas-Codex/releases/tag/v1.0.0), com APK, `.deb`, AppImage,
  instalador do Windows e `SHA256SUMS.txt`.
- [ ] Atualizar da beta.24 para a 1.0.0 pelo botão “Verificar atualizações” (Ubuntu, AppImage, Windows e Android) e
  conferir em Configurações › Privacidade e atualizações que a versão instalada é a 1.0.0.
- [ ] As sobras da revisão das Campanhas (seção acima) entraram depois das conferências: conferir no uso real.


## Configurações: trocar de seção sem rolar (atualização depois da 1.0)

- [ ] Em Configurações, role a Ajuda para baixo e clique em Acessibilidade: a página volta ao topo, com o título
  “Configurações” e o índice à vista. Repita indo de outra tela direto para `#/config/acessibilidade` (Ctrl K).
- [ ] Com o leitor de tela (Orca/NVDA), a troca de seção continua anunciando a seção aberta.
- [ ] No celular (320 px): abrir uma seção pela lista começa do topo, com “‹ Configurações” visível.

## Wiki: filtros fechados e “Só categorias”

- [ ] Abrir uma categoria com campos: o painel “Filtros” começa fechado; escolher um filtro mostra “1 ligado” no
  título e o botão “Limpar”, que desliga tudo de uma vez.
- [ ] No início da Wiki, “Só categorias”: as listas de recentes e “a escrever” somem e as categorias viram blocos
  (ícone, nome, quantidade); clicar no bloco abre a categoria. A escolha fica lembrada ao voltar.
- [ ] Em 320 px os blocos ficam em uma coluna, sem quebrar o nome no meio; no tema claro também.

## Campanhas: cartões alinhados e excluir campanha

- [ ] Em Campanhas, cartões com e sem resumo na mesma linha terminam alinhados (rodapé “sessões jogadas” no fim);
  resumo longo corta em 4 linhas.
- [ ] O “⋯” do cartão: Abrir, Personalizar…, Marcar como ativa/pausada/concluída e Excluir campanha…; o resto do
  cartão continua abrindo a campanha.
- [ ] Excluir (pelo cartão ou pelo menu do nome da campanha, dentro dela): o aviso diz quantos arquivos, sessões e
  missões vão; a pasta `Campanhas/<nome>/` vai para `.trash` do cofre (confira no Obsidian) e os artigos da wiki ficam.
- [ ] Em 320 px e no tema claro.

## Notas: pastas do tamanho das notas e menu de contexto

- [ ] Na lista de Notas, as pastas têm a altura e a fonte das notas, com uma segunda linha (“3 notas · 1 pasta”).
- [ ] Botão direito numa pasta: Nova nota aqui, Nova pasta aqui…, Favoritar, Ícone e cor…, Exportar pasta…,
  Renomear ou mover… e Mandar para a lixeira… (o aviso conta as notas). Os 5 botões que apareciam no hover viraram um ⋯.
- [ ] Botão direito numa nota: Abrir numa aba nova, Favoritar, Copiar link da nota, Exportar…, Renomear ou mover…,
  Fixar, cor e ícone… e Mandar para a lixeira…. O ⋯ aparece no hover e com o foco.
- [ ] Teclado: com o foco numa nota ou pasta, Shift+F10 (ou a tecla Menu) abre o menu; Esc fecha e devolve o foco.
- [ ] **Android:** segurar o dedo numa nota ou pasta abre o menu (sem o menu do sistema do link e sem começar a
  arrastar); a dica “Segure uma nota ou pasta…” aparece uma vez e some com “Entendi”.
- [ ] O ⋯ da nota aberta (Fixar, cor e ícone…) continua igual.

## VTT: selo “Sala aberta” e jogador vira o próprio token

- [ ] Com a sala ligada, fora da mesa: em vez do aviso grande embaixo, um selo “● Sala aberta” na barra de cima
  (no celular, só a bolinha). O menu dele tem “Voltar à mesa” e “Encerrar sala…”, que pede confirmação.
- [ ] Carta X acionada: o aviso flutuante continua aparecendo em qualquer tela até “Confirmar pausa”.
- [ ] **Jogador (página da sala, com código de assento):** com “mover” liberado, o botão “Virar meu token” aparece
  nas ferramentas e a tecla F vira o próprio token; o mestre vê o token virado. Token travado pelo mestre ou de outro
  jogador não vira; com “mover” desligado o botão some.
- [ ] Testar no PC e no Android (o Android também hospeda a sala).

## Livros: sumário em árvore (sem o modo Organizar)

- [ ] Abrir um livro com Partes, Capítulos e Seções: as seções aparecem recuadas embaixo do capítulo (setinha fecha e
  abre, lembrado no aparelho); a Parte é um título dourado; o capítulo fechado soma as palavras das seções.
- [ ] Arrastar pelo ⠿: para cima/baixo muda a ordem (a linha azul mostra onde cai); para a direita, sob um capítulo,
  vira seção; para a esquerda vira capítulo; o capítulo leva as seções junto.
- [ ] O ⋯ de cada linha: Nova seção dentro, Novo capítulo depois, Renomear (links atualizados), Duplicar (com as
  seções, “(cópia)”), Subir, Descer, Virar seção / Virar capítulo, Status, Remover… (Tirar do livro → vai para
  “Fora do livro”; Mandar para a lixeira → `.trash`).
- [ ] Teclado na árvore: ↑ ↓, → ←, Enter, Alt+↑ ↓, Alt+→ ← (sem voltar a página), F2, Ctrl+D e Del; o leitor de
  tela anuncia cada movimento.
- [ ] “Mostrar resumos” põe o resumo embaixo de cada capítulo.
- [ ] Os modos Escrever e Diagramar ficam logo depois de “Sumário” e não mudam de lugar ao trocar de modo nem de livro;
  o modo Organizar não existe mais.
- [ ] No Obsidian, a nota do livro continua com a lista `estrutura` reta; só o `tipo` das notas muda ao recuar.
- [ ] No celular: ⠿ e ⋯ sempre visíveis, linhas de 44 px, arrastar pelo ⠿ funciona com o dedo.

## Livros: recuo na primeira linha (U15)

- [ ] Diagramar › Estilo do livro: “Recuo na primeira linha” começa desligado em todos os modelos; ligado, os
  parágrafos seguidos recuam a primeira linha e ficam sem espaço entre si; o primeiro depois de título, imagem, lista,
  citação, callout ou ficha não recua. Conferir em uma e em duas colunas, justificado e à esquerda.
- [ ] “Salvar como modelo” leva o `recuo`; um livro com `recuo: false` desliga o do modelo.
- [ ] Exportar PDF, EPUB e DOCX com o recuo ligado: o recuo aparece nos três (no DOCX, “Primeira linha” no parágrafo).
- [ ] O capítulo no editor e no Obsidian não muda.

## Personalização da wiki e capa do computador (PR `wiki/personalizacao`)

- [ ] Wiki › página inicial › **Personalizar**: escolher cor, ícone e uma capa “Do computador…”; conferir que a imagem
  vira anexo no cofre, que a faixa aparece no topo do cartão (no desktop e no Android) e que a nota
  `Wikis/<Mundo>/<Mundo>.md` ganhou `cor`, `icone` e `capa` (e abre igual no Obsidian).
- [ ] Personalizar uma campanha e uma categoria com imagem “Do computador…”: a capa aparece no cartão e na página.

## Importar do Notion (PR `importar/notion`)

- [ ] Exportar um espaço do Notion em “Markdown & CSV” (com subpáginas) e importar o `.zip` em Importar e exportar:
  a prévia diz “Exportação do Notion reconhecida”, os arquivos entram em `Notion/` sem os códigos nos nomes, os links
  entre páginas e as imagens abrem, e as páginas de um banco de dados mostram as colunas como propriedades.
- [ ] Uma exportação grande (ZIP com `…-Part-1.zip` dentro) e uma com nomes acentuados.
- [ ] Abrir a pasta `Notion/` no Obsidian: links, imagens e propriedades iguais.

## Versão 1.1.0

- [ ] Atualizar da 1.0.0 para a 1.1.0 pelo botão “Verificar atualizações” (Ubuntu, AppImage, Windows e Android) e
  conferir em Configurações › Privacidade e atualizações que a versão instalada é a 1.1.0.
- [ ] As seções acima, de “Configurações: trocar de seção sem rolar” até “Importar do Notion”, entraram nesta versão.

## Maquetes da atualização 1.2.0

- [ ] Abrir `docs/tarefas/concluidas/atualizacao-1.2-maquetes.html` (versão 2, de 08/11) sem internet em 320 px, 768 px e no
  computador; conferir que a página não rola para os lados (as maquetes do computador rolam dentro do próprio quadro),
  que as telas parecem o app de hoje no tamanho real e que o tema claro funciona e fica lembrado ao recarregar.
- [x] Responder as duas perguntas de “O que o João decide”: maquetes aprovadas em 08/11; “Importar de novo da nota”
  segue a recomendação (as barras passam a ser as da nota, mantendo o valor atual das barras de mesmo nome).

## Atualização 1.2.0 · Novo artigo com ficha (PR B, U29)

- [ ] Wiki › Novo artigo no computador: os tipos aparecem em grupos (Pessoas e grupos, Lugares, Coisas, História e
  mundo, Outros), a busca filtra e diz quantos sobraram, e as setas andam entre os tipos.
- [ ] Criar um Personagem preenchendo Espécie (digitar e escolher na lista), Afiliação (duas organizações), Nascimento
  (dia, mês pelo nome e ano) e Retrato: o artigo abre com a ficha preenchida e, no Obsidian, as propriedades aparecem
  com as datas entre aspas e os links como `[[Nome]]`.
- [ ] Os campos da ficha ficam alinhados: rótulos na mesma altura em cada fileira, a mesma borda esquerda do Nome, e a
  data e a Afiliação na largura toda.
- [ ] No celular (ou janela estreita): “Passo 1 de 2 · Tipo e nome”, Continuar sem nome mostra o erro no campo, e o
  passo 2 mostra a ficha com Voltar e Criar artigo.
- [ ] Novo artigo › Mapa exige a imagem (miniaturas do cofre ou “Do computador…”) e abre o mapa criado.

## Atualização 1.2.0 · Relógio do mundo e Missões › Relógios (PR F, U30)

- [ ] Painel da campanha: o cartão “Relógio do mundo” mostra a hora, a data, os períodos (o atual com “agora”) e quanto
  falta para o próximo; “+10 min”, “+1 h” e “Avançar” (até o próximo período, 1 dia, 1 semana, 1 mês, até a data da
  próxima sessão) gravam e o cartão mostra o novo estado. Passar do último período vira o dia.
- [ ] ⋯ › Ajustar data e hora: hora fora do relógio (ex.: 13:00 num relógio de 12 h) mostra o erro no campo; data,
  hora e período salvam juntos. No Obsidian, o bloco `runas-calendario` ganha `hora: "07:30"`, `periodo:` e
  `relogio:` e o resto do bloco fica como estava.
- [ ] ⋯ › Configurar o relógio: trocar horas por volta, renomear, acrescentar, subir, descer e remover períodos; o
  mostrador passa a ter uma marca por hora e o período atual acompanha a troca de nome.
- [ ] Campanha sem wiki (ou wiki sem calendário): o cartão diz o que falta e “Abrir os calendários” leva à Wiki.
- [ ] Missões › “Ver as missões em”: Colunas, Mapa e Relógios (a Árvore saiu). Relógios mostra os da campanha (com
  “Novo relógio”) e os de cada missão, agrupados pela missão. No Mapa, Tab passa pelas missões na ordem dos arcos e
  cada cartão diz a situação, “bloqueada” e o que requer.
- [ ] No celular, a ordem do Painel é: próxima sessão, relógio do mundo, missões ativas, segredos, elenco, limites,
  linha do tempo e estatísticas recolhidas.

## Atualização 1.2.0 · Relações com organograma novo (PR H, U25)

- [ ] Wiki › Relações: “Visão” (Organograma, Árvore genealógica, Teia diplomática) e “Mostrar como” (Gráfico, Lista)
  numa linha; a visão escolhida volta ao reabrir a tela.
- [ ] Organograma de uma organização com cargos (`membro_de: "[[Ordem]] (tesoureira)"`), um líder, alguém com
  `subordinado_a` e um antigo membro (`(ex-guarda)`): os cartões não se cobrem, o antigo membro tem borda tracejada e
  “Antigo membro” escrito, e “N membros” fecha e abre o ramo.
- [ ] Pelo teclado: Tab entra no organograma num nó só, as setas andam (↑ chefe, ↓ subordinado, ← → vizinhos), Enter
  mostra os detalhes à direita, + e − aproximam e 0 enquadra.
- [ ] O painel “Detalhes” mostra cargo, situação, as relações, “Abrir artigo” e “Adicionar” (com o campo “Com quem” que
  sugere artigos); recolher o painel fica lembrado.
- [ ] No celular: a lista vem primeiro; escolher abre o gráfico com o botão de voltar; tocar num nó sobe os detalhes
  por cima, e Esc ou “Fechar os detalhes” devolve ao nó.

## Atualização 1.2.0 · Mapas (PRs J, K, L; U17–U21)

- [ ] Abrir Wiki › Mapas e conferir os cartões com a imagem em faixa e o brasão quando a imagem não existe; “Novo mapa”
  abre o Novo artigo já como Mapa e exige uma imagem.
- [ ] No mapa Bitu, conferir DocumentBar, SaveStatus, trilho com as seis ferramentas, painel recolhível lembrado,
  abas Pinos/Áreas/Camadas/Mapa e a versão dos jogadores. No desktop o painel fica ao lado; até 860 px começa fechado,
  sobe como folha e fecha com Esc sem cobrir a barra inferior.
- [ ] Pelo teclado, testar Tab e setas no trilho, setas/+/-/0 no mapa, pinos (Enter, `Alt`+setas, Shift, Delete e
  Desfazer), popover (NoteCombobox, “Criar…”, Esc devolve o foco) e “Pôr pino no meio da vista”.
- [ ] Desenhar Retângulo, Elipse e Livre, Rota e Rótulo; arrastar formas e editar alças pelo ponteiro e teclado
  (Enter na alça do meio, Delete, Esc). Conferir opacidade, os 12 tons, borda, camada, nota, segredo e eras.
- [ ] Na aba Camadas, esconder/mostrar e criar camada; na aba Mapa, trocar imagem pelo CoverImagePicker, editar escala,
  viagem e camadas de imagem. Pino ligado a nota secreta e camada Segredos não aparece na versão dos jogadores.
- [ ] Conferir o mapa dentro de uma nota (`runas-mapa`) em modo somente leitura: imagem, lista/pinos, abrir nota e mapa
  aninhado continuam funcionando.
- [ ] Não verificado automaticamente: conferência visual lado a lado com a maquete em 1280/320 px, temas escuro/claro,
  leitor de tela e os dois smokes do Electron; executar no ambiente com tela e registrar prints em `docs/tarefas/prints-1.2/`.

## Atualização 1.2.0 · Capa da mesa (PR C, U23)

- [ ] Em VTT › Criar Sala, escolher ⋯ › Capa…, selecionar uma imagem do cofre e conferir a faixa com `object-fit: cover`;
  o número de cenas fica no texto do cartão e as Mesas recentes usam a capa na linha.
- [ ] Usar “Do computador…” e “Tirar a capa”; fechar e reabrir a mesa, recarregar o app e conferir que `mesa.json` mantém
  a capa. Apagar ou mover a imagem deve mostrar “Capa não encontrada” e permitir trocar.
- [ ] Conferir que a capa não aparece no mestre remoto e que Android preserva a mesma operação.
- [ ] Não verificado automaticamente: smoke `vttWorldCover`, Electron, Android e revisão visual em 320 px/tema claro.

## Atualização 1.2.0 · Token ligado a nota (PR D, U22 mesa)

- [ ] Em Biblioteca › Da wiki, conferir a busca, o brasão, o nome e a disposição. Notas de mapa sem imagem de token
  própria não aparecem.
- [ ] Arrastar um artigo da lista para o mapa põe o token onde ele caiu; o **+** põe no centro. Nos dois casos a imagem
  é importada e o token do mestre guarda o `notePath`.
- [ ] Selecionar o token: o campo Nota tem o link para a Wiki e o ⋯ “Mais ações da nota” com **Trocar nota…**,
  **Importar de novo da nota** (as barras com o mesmo nome guardam o valor atual) e **Desvincular**. Um token sem nota
  tem **Ligar a uma nota…**. Nota renomeada ou apagada mostra “nota não encontrada” e permite trocar.
- [ ] Na Vista dos Jogadores o token aparece quando permitido, mas nunca leva o `notePath`; nota secreta não vaza.
- [ ] Não verificado: o ⋯ da nota e o diálogo “Ligar o token a uma nota” no aparelho (no navegador do Claude o painel
  estava escondido e o Pixi não desenha sem animação). O mestre pelo celular não mostra o ⋯ (não tem o cofre).

## Atualização 1.2.0 · Elenco e fileiras (PR E, U28/U33/U34)

- [ ] Em Categorias e no Elenco, “Mostrar mais” acrescenta fileiras inteiras; no celular, conferir a Lista e os alvos
  de toque.
- [ ] NPCs e Facções são duas seções do Elenco (não abas), cada uma com Exibição (Grade/Lista) e, na Grade, Tamanho
  (Pequeno/Médio/Grande), lembrados neste aparelho.
- [ ] Na Grade **Pequena**, o cartão do NPC mostra a atitude e o “apareceu” em etiquetas; o ⋯ tem as atitudes, marcar
  ou desmarcar “apareceu”, abrir a sessão e as ações de sempre. Na facção pequena, a reputação é etiqueta e subir/baixar
  ficam no ⋯.
- [ ] −/+ da reputação preserva o texto entre parênteses e o anúncio diz qual facção mudou.
- [ ] Não verificado: revisão visual em 320 px e tema claro, e o foco no primeiro cartão novo de “Mostrar mais”.

## Atualização 1.2.0 · Sessões e notas do mestre (PR G, U31)

- [ ] Sessões mostram o nome da campanha no eyebrow; as notas novas usam o H1 `Sessão N: Título`, sem repetir o número.
- [ ] **+ Novo → Nota do mestre**: dentro de uma campanha, abre o diálogo nas Sessões dela; fora, com uma campanha só,
  vai direto; com várias, pergunta “Nota do mestre em qual campanha?”. Em cofre só leitura, avisa e não abre.
- [ ] O ⋯ das Sessões e a seção “Notas do mestre” também abrem o diálogo; a nota fica em `Notas do mestre/`, com
  `segredo: true`, e abre no editor.
- [ ] O ⋯ de cada nota do mestre: Abrir, Fixar/Desafixar na Tela do Mestre, **Ligar a uma sessão…** (grava ou tira
  `sessao: "[[Sessão N]]"`) e Mandar para a lixeira.
- [ ] Notas do mestre não entram no diário exportado nem em “Mostrar pela sala”.
- [ ] Não verificado: revisão visual em 320 px e tema claro, e smoke.

## Atualização 1.2.0 · Ferramentas e recentes (PR M, U26/U27)

- [ ] Cada ferramenta gera o artigo da categoria correspondente; “Guardar na wiki…” abre Novo artigo já com nome, tipo e
  conteúdo preenchidos, e permite revisar os campos antes de salvar.
- [ ] A lista de ferramentas e Recentes ficam alinhadas; Recentes persistem ao recarregar e mostram os últimos resultados
  gerados sem duplicar entradas.
- [ ] Conferir no aparelho real a ordem dos sorteios e os campos específicos de cada categoria (dogma, verdade, clima etc.).
- [ ] Não verificado automaticamente: revisão visual, persistência em navegador limpo e conferência de todos os campos da ficha.

## Atualização 1.2.0 · Token na ficha da nota (PR N, U22 nota)

- [ ] Na ficha de um artigo, abrir “Token para a mesa” e conferir a imagem (com o retrato ou o brasão quando falta), o
  tamanho, a disposição e as barras com nome, valor, máximo e Remover.
- [ ] Cada mudança grava as propriedades `token_*`; mudar várias coisas seguidas não mostra “mudou fora do app”.
- [ ] As propriedades de token não viram filtros nem linhas repetidas da ficha.
- [ ] **Importar de um token salvo…** lista os tokens da Biblioteca com busca; escolher um copia a imagem para os anexos
  da nota (`<nome> (token).png`), preenche tamanho, disposição e barras, e o token salvo passa a apontar para o artigo.
- [ ] Não verificado: conferência no Obsidian e a importação no Android.

## Atualização 1.2.0 · Árvore genealógica (PR O, U25)

- [ ] Relações › Árvore genealógica mostra gerações sem sobreposição, casal lado a lado, filhos saindo do meio e irmãos
  na mesma fileira; ciclos não travam.
- [ ] Clicar ou pressionar Enter num nó o põe no centro e anuncia “Centralizado em X”; no nó do centro, abre os
  detalhes. Gerações acima e abaixo (0 a 5) filtram a árvore e são lembradas ao reabrir.
- [ ] A Lista mostra Pessoa, Pais, Cônjuges e Filhos; no celular a lista continua sendo alternativa acessível.
- [ ] Não verificado automaticamente: revisão visual do layout grande, teclado completo, leitor de tela e tema claro.

## Atualização 1.2.0 · Novo NPC e nova facção (PR P, U24/U34)

- [ ] Novo NPC e Nova facção têm Nome com Sortear, sem apagar o texto já digitado, atitude, Ficha (opcional) recolhida
  e a ação principal correta.
- [ ] NPC usa as tabelas dos geradores, facção usa o gerador de facção, e os campos preenchidos entram na nota criada.
- [ ] Conferir que o artigo criado entra automaticamente no Elenco ou nas Facções quando a campanha tem vínculo.
- [ ] Não verificado automaticamente: revisão visual, estados de erro/somente leitura e smoke.

## Atualização 1.2.0 · Clique abaixo das Propriedades (PR A, U16)

- [ ] Abrir uma nota com Propriedades no modo Editar e clicar no meio de várias linhas abaixo do cartão: o cursor cai
  na linha clicada, sem selecionar até a linha de baixo.
- [ ] Com o cursor numa linha aberta (o YAML das Propriedades, uma imagem `![[…]]`), clicar numa linha mais abaixo: o
  texto não pula enquanto o botão está apertado; a linha antiga fecha ao soltar e o cursor fica onde se clicou.
- [ ] Arrastar para selecionar texto e o clique duplo e triplo continuam iguais; nos Livros, o cartão continua
  escondido.
- [ ] Não verificado: mouse de verdade no Windows e toque no Android (o smoke usa eventos sintéticos).

## Atualização 1.2.0 · Geradores ×4 (PR I1/I2, U32)

- [ ] Em Wiki › Ferramentas, gerar várias vezes NPC, Taverna, Gancho, Rumor, Lenda, Masmorra, Divindade, Mercador e
  Aventura: nenhum resultado traz “variante” ou número de cópia, e as frases concordam em gênero (“a lâmina partida”,
  “o elmo partido”).
- [ ] Os nomes das culturas lusófonas continuam os mesmos (249, 250 e 277).
- [ ] O total das tabelas ficou em cerca de 21.000 opções (antes 8.599). O dono decidiu que bastava, abaixo da meta de
  34.396 do plano (ADR 0036).

## Versão 1.2.0

- [ ] Atualizar da 1.1.0 para a 1.2.0 pelo botão “Verificar atualizações” (Ubuntu, AppImage, Windows e Android) e
  conferir em Configurações › Privacidade e atualizações que a versão instalada é a 1.2.0.
- [ ] As seções acima, de “Maquetes da atualização 1.2.0” até “Geradores ×4”, entraram nesta versão.
- [ ] Abrir no Obsidian um artigo com token (`token_*`) e uma nota do mestre ligada a uma sessão (`sessao`): as
  propriedades aparecem como texto e nada quebra.

## Atualização 1.3.0 · Constância e correções (PR A: U36, U40, U41, U44)

- [ ] Passar por Início, Notas, Agenda, Wiki (Artigos, Calendário, Linha do tempo, Mapa), Campanhas, Livros, VTT,
  Importar e Configurações: a barra do topo e as abas da Wiki ficam na mesma altura em todas, também nas páginas
  longas (antes encolhiam de 56 para ~45 px).
- [ ] O título da janela do app fica sempre “Runas-Codex” ao trocar de tela; uma nota aberta em janela própria mostra
  “‹nota› — Runas-Codex”. No Windows, conferir também o nome na barra de tarefas.
- [ ] Na ficha da Wiki (Token para a mesa) e nas propriedades do token da mesa, digitar 1,7 e 2,5: o token fica com
  esse tamanho, centrado na grade; os atalhos 0,5 · 1 · 2 · 3 · 4 continuam a um toque. No celular, os atalhos têm
  44 px.
- [ ] No evento da Agenda, ligar e desligar “Dia inteiro” não salva nem fecha o diálogo.

## Atualização 1.3.0 · Tarefas na Agenda (PR B: U37, U38)

- [ ] Agenda › Tarefas: as tarefas do cofre aparecem em Atrasadas, Hoje, Hábitos, Próximas e, recolhidas, Sem prazo e
  Feitas (7 dias). Nenhuma tarefa aparece em duas seções.
- [ ] Criar “Ler 10 páginas” com **Todo dia**: vai para `Agenda/Tarefas.md` como `- [ ] Ler 10 páginas 🔁 every day 🏁 delete 📅 <hoje>`.
  Concluir: a linha de hoje some e fica só a de amanhã. Abrir a nota no Obsidian com o Tasks: mesma tarefa, mesma regra.
- [ ] Numa tarefa atrasada, o ⊗ (Falhou): a linha ganha `[-]` e `❌ <hoje>`, aparece com o selo “Falhou” em Feitas;
  no Obsidian aparece como cancelada. Numa tarefa que repete, a próxima ocorrência é criada.
- [ ] Editar tarefa: na frente só descrição, estado, prioridade, prazo e repetição (em português); “Mais opções” abre
  sozinho quando a tarefa já tem outra data, id, dependência ou 🏁. A 375 px cabe sem rolagem para os lados.

## Atualização 1.3.0 · Central de avisos (PR C: U45)

- [ ] O sino ao lado do tema mostra a contagem do que não foi visto; ao abrir, a contagem zera e volta só com um aviso
  novo. No celular, o sino fica na barra do topo com 44 px e o painel ocupa a largura da tela.
- [ ] Concluir, Falhou, Adiar para amanhã e Abrir no painel mudam a tarefa na nota de origem (conferir no Obsidian).
- [ ] Em Configurações › Agenda e tarefas, “Avisar das tarefas às” 09:00 (padrão): no dia do prazo chega **uma**
  notificação do sistema por tarefa aberta, no Linux, no Windows e no Android. Um lembrete de evento não chega
  duplicado.
- [ ] Com o PIN das Notas bloqueado, tarefas de notas do espaço Notas não aparecem no sino nem viram notificação.

## Atualização 1.3.0 · Configurar calendário (PR D: U35)

- [ ] Wiki › Calendário › Configurar: renomear um mês, mudar dias, acrescentar uma lua e um feriado. A grade muda na
  hora e o bloco `runas-calendario` da nota tem só essas mudanças (comentários, `hoje:`, `hora:` e correspondências
  ficam iguais). Abrir a nota no Obsidian: o bloco continua legível.
- [ ] Apagar o nome ou deixar um mês com 0 dias: aparece “Não salvo: …” e nada é gravado.
- [ ] Novo artigo › Calendário com cada modelo (Gregoriano, 12×30, 13×28, Em branco): a tela abre na aba Configurar;
  no Gregoriano, 11/11/2026 cai numa quarta.
- [ ] No celular (320 px), o botão Configurar abre o painel por cima, sem rolagem para os lados.

## Atualização 1.3.0 · Tempo de cada campanha (PR E: U39)

- [ ] Numa campanha que segue a wiki, o cartão do relógio diz “segue a wiki”. Clicar +1 h: passa a “tempo desta
  campanha”, a nota da campanha ganha `data_mundo: "…"`, `hora_mundo: "…"` e `periodo_mundo`, e o bloco do calendário
  **não muda** (conferir o `hoje:` e a `hora:` na nota do calendário).
- [ ] Duas campanhas da mesma wiki avançam datas diferentes; Wiki › Calendário › Hoje no mundo lista as duas.
- [ ] Marcar uma sessão como realizada e aceitar “avançar hoje no mundo”: muda a data da campanha, não a da wiki.
- [ ] “Configurar o relógio” (horas e períodos) muda a regra no calendário e vale para todas as campanhas.
- [ ] ⋯ › Voltar a seguir a wiki: as três propriedades somem e o cartão volta a mostrar o “hoje” da wiki.

## Atualização 1.3.0 · Barra das Notas (PR F: U42)

- [ ] Na barra das Notas, cada nota ocupa uma linha só (sem a prévia embaixo); passar o mouse mostra a prévia como
  dica. Na busca, a linha com o trecho encontrado continua aparecendo.
- [ ] As pastas mostram o número de notas num selo à direita e as subpastas têm uma linha-guia à esquerda.
- [ ] Menu “⋯” → “Recolher tudo”: todas as pastas fecham, menos a da nota aberta.
- [ ] No celular (ou tablet), as linhas de nota e pasta têm 44 px e a lista não rola para os lados.

## Atualização 1.3.0 · Diagramação dos livros (PR G1: U43, parte 1)

- [ ] No Valknut (Diagramar › Estilo do livro › Parágrafos), trocar o recuo entre Nenhum, Todos os parágrafos e
  Menos o primeiro depois de título: o recuo vale também dentro das colunas, caixas e fichas; o `recuo: true` que o
  livro já tinha continua igual a “Menos o primeiro”.
- [ ] Trocar o tamanho do recuo e o espaço entre parágrafos (Nenhum a 1½): muda igual no capítulo, nas colunas e nas
  fichas.
- [ ] Página › Tabelas: a Tabela de Carma deixa de dar ¼ da largura para a coluna Descrição vazia; “Ajustar ao
  conteúdo” deixa as tabelas do tamanho do texto.
- [ ] As seções (Runas de Reforço, Magias de Fogo…) não começam mais numa página nova depois de uma página quase
  vazia. No menu “⋯” de uma seção, “Começar em página nova” liga a página nova só dela (grava `nova_pagina:`);
  “Seções em página nova” liga para todas.
- [ ] Exportar em PDF, EPUB e DOCX: o recuo e o espaço saem como na prévia.
- [ ] Abrir no Obsidian um capítulo com `nova_pagina:` e o livro com `recuo: todos`: as propriedades aparecem como
  texto e nada quebra.

## Atualização 1.3.0 · Livros sem gambiarras (PR G2: U43, parte 2)

- [ ] No Valknut, menu ⋯ do livro → **Revisar o livro…**: aparecem as linhas com `\`, o `::: runas-colunas-2`
  vazio e os `::: runas-colunas-1` em volta das tabelas (Começo Rápido e Equipamentos), com o antes e o depois.
- [ ] Marcar uma troca e confirmar: só ela muda; em Escrever → Snapshots do capítulo está a versão de antes. Abrir o
  capítulo no Obsidian: o texto continua certo (os `%% livro: … %%` não aparecem).
- [ ] Depois das trocas, o `\` que saía impresso em Arquétipos some, e a Tabela de Carma (com o título) continua na
  largura toda da página.
- [ ] Ligar **Linhas vazias contam** (Estilo do livro › Parágrafos): as linhas vazias a mais viram espaço na prévia
  e no PDF; desligar volta a juntar.
- [ ] Num capítulo, testar `%% livro: espaco 2 %%`, `%% livro: nova-pagina %%` e `%% livro: largura-toda %%` antes
  de uma tabela num livro de duas colunas.

## Atualização 1.3.0 · Mapa e acessibilidade (PR J: U48)

- [ ] Mapa da Wiki a 1280 px com Configurações › Tamanho do texto em 120% e 140%: as abas do painel (Pinos, Áreas,
  Camadas, Mapa) não ficam escondidas; se não cabem, quebram em duas linhas. Em 100% continuam numa linha.
- [ ] No celular, abrir um mapa em pé e girar para deitado: o mapa se enquadra de novo. Depois de aproximar ou
  arrastar, girar não muda a vista.
- [ ] Com o Orca (Linux) ou o NVDA (Windows), nas Relações › Organograma: cada nó é lido com o cargo e “sob ‹chefe›”,
  e o botão do ramo diz de quem é (“Ramo de ‹nome›: 2 membros”). Na Árvore genealógica: “Pôr ‹nome› no centro (1
  geração acima)”.
- [ ] Gráfico global com `?cofre-grande=10000` (ou um cofre grande) num computador **sem placa de vídeo** (ou com o
  Chrome em `--disable-gpu`): as ligações somem enquanto o gráfico se acomoda e voltam quando ele para; arrastar e
  aproximar respondem. Num computador com placa de vídeo o gráfico continua igual.

## Atualização 1.3.0 · Limpeza do repositório (PR K: U49)

- [ ] No GitHub, abrir `docs/tarefas/README.md`: ele mostra só o que está aberto e aponta para `concluidas/` e
      `docs/historico/`. Clicar em dois ou três links de uma tarefa concluída (por exemplo, `concluidas/rumo-a-1.0.md`
      → ADR, `docs/04`) e ver que abrem.
- [ ] Abrir o app (Notas, Calendário da Wiki, grafo): nada some com a remoção do código sem uso (`MoonIcon`,
      `NoteEditor`, `NotePanels`, `lib/fictional-calendar`, `lib/graph`, que ninguém importava).
- [ ] As imagens dos PRs antigos continuam abrindo (elas são lidas do branch de cada PR, não da `main`).

## Versão 1.3.0

- [ ] Atualizar da 1.2.0 para a 1.3.0 pelo botão “Verificar atualizações” (Ubuntu, AppImage, Windows e Android) e
  conferir em Configurações › Privacidade e atualizações que a versão instalada é a 1.3.0.
- [ ] As seções acima, de “Constância e correções (PR A)” até “Limpeza do repositório (PR K)”, entraram nesta versão.
- [ ] Abrir no Obsidian uma campanha com tempo próprio (`data_mundo`) e um capítulo com `nova_pagina:`: as
  propriedades aparecem como texto e nada quebra.

## Atualização 1.4.0 — PR A (pacotes em pedaços, U50)

- [ ] No desktop, em Importar / Exportar › Levar para outro aparelho, exportar o **cofre inteiro** (562 MB no seu) e a
  **wiki Cronos** com as imagens: o diálogo de salvar abre antes, o andamento aparece arquivo por arquivo, e no fim a
  tela diz o tamanho do pacote e avisa que ele só abre na 1.4 ou mais nova.
- [ ] Cancelar o diálogo não cria arquivo; fechar o app no meio da exportação não deixa um `.parcial` na pasta.
- [ ] Importar esse pacote noutro cofre (ou numa cópia): a prévia aparece, e as notas e imagens chegam iguais.
- [ ] Um pacote pequeno exportado pela 1.4 continua abrindo na 1.3 (por exemplo, no celular ainda não atualizado).
- [ ] No Android nada muda neste PR: os limites antigos continuam até o PR A2.

## Atualização 1.4.0 — PR A2 (pacotes em pedaços no Android, U50)

- [ ] No celular, em Importar / Exportar › Levar para outro aparelho, exportar uma **wiki com imagens** (por exemplo,
  a Cronos, ~253 MB) ou o cofre inteiro: o seletor de onde salvar abre antes, o andamento aparece arquivo por
  arquivo, o app não fecha sozinho, e no fim a tela diz o tamanho e o aviso de “só abre na 1.4 ou mais nova”.
- [ ] Abrir esse pacote no computador (com o PR A): a prévia aparece, e as notas e imagens chegam iguais.
- [ ] Cancelar o seletor não cria arquivo. Sair do app (fechar pela lista de recentes) no meio de uma exportação
  grande: o arquivo incompleto some da pasta escolhida (alguns provedores, como o Google Drive, podem não deixar
  apagar; diga se sobrar algum).
- [ ] Um arquivo de mais de 64 MB no cofre aparece como “passa do limite por arquivo” e não trava a exportação.

## Atualização 1.4.0 — PR B (exportar por itens, U51/U52)

- [ ] Em Importar / Exportar › Exportar, a aba **Por itens** abre primeiro: aparecem suas wikis (Cronos, Valknut, Ordem
  x Caos…), livros, mesas do VTT, a biblioteca da mesa, campanhas, a Agenda e as outras pastas, cada um com notas,
  arquivos e tamanho.
- [ ] Marcar só a **wiki Cronos** e exportar: o resumo antes do botão diz quantas notas e quanto vai sair; no fim
  aparece “Conferido: N notas escolhidas estão no pacote”. Abrir o pacote noutro cofre (ou no Obsidian, se for ZIP):
  as notas da Cronos e as imagens de `Anexos/Imagens` que ela usa estão lá, e a Valknut não (com “Incluir notas
  ligadas” desligado).
- [ ] Marcar um **livro** com capítulo fora da pasta dele: o capítulo e a capa entram. Marcar uma **mesa**: a capa
  entra e a campanha não.
- [ ] Aba **Por notas**: a árvore abre e fecha pastas pelo teclado (Tab até a seta, Enter); marcar uma nota deixa a
  pasta com o traço (meio marcada); o leitor de tela lê “Pasta X: 3 de 10 marcados”. Digitar no filtro mostra os
  caminhos inteiros e os botões “Selecionar os filtrados” / “Desmarcar os filtrados”.
- [ ] No celular (ou a 320 px), as duas abas cabem sem rolar para os lados, e cada linha tem altura de toque.

## Atualização 1.4.0 — PR C (importar por itens, U53)

- [ ] Exportar a **wiki Cronos** por itens (PR B) e importar o pacote noutro cofre (ou neste): a prévia abre em
  **Por itens** e mostra “Cronos” com notas, arquivos e tamanho, e “Não está no cofre” ou “Já está no cofre”.
- [ ] Importar de novo o mesmo pacote no mesmo cofre: o item diz “N iguais”; com “Adicionar só o que falta”, o botão
  fica em 0 arquivo(s). Editar uma nota da Cronos no cofre e importar de novo: aparece “1 diferente”; “Substituir o
  diferente” pede para salvar o pacote de segurança antes e só troca essa nota.
- [ ] “Importar como cópia” com o nome “Cronos 2”: a wiki **Cronos 2** aparece na Wiki, com página inicial, links
  entre os artigos funcionando e as imagens (as mesmas de `Anexos/Imagens`, sem cópia).
- [ ] Um pacote da **1.3** (ou um ZIP do Obsidian) também aparece por itens, deduzidos pelas pastas. A aba
  **Por arquivos** continua como antes (“Quando já existe” e a lista de arquivos).
- [ ] Mesa: importar a cópia de uma mesa com outro nome; ela aparece no VTT com o nome novo, e a original não muda.
- [ ] Durante a gravação, a linha de estado mostra “Gravando X de Y · A MB de B MB”.
- [ ] No celular (ou a 320 px), a prévia por itens cabe sem rolar para os lados, e a ação e o nome da cópia ficam
  embaixo do item.

## Atualização 1.4.0 · Importar sob demanda (PR C2)

- [ ] No Android, importar um `.runas` maior que 96 MB (por exemplo a wiki Cronos, ~253 MB, exportada pela 1.4): a
  prévia abre, a importação grava todos os arquivos com o progresso em MB e o app não fecha por falta de memória.
- [ ] No Android, um pacote com um arquivo maior que 64 MB (o mesmo teto da exportação no celular): a prévia recusa
  com uma mensagem, e nada é gravado. Um arquivo de 58 MB (um `.kra`) entra.
- [ ] No desktop, importar um pacote grande (≥ 500 MB): o uso de memória do app (Monitor do sistema) fica bem abaixo
  do tamanho do pacote durante a prévia e a gravação.
- [ ] Um `.runas` com uma imagem adulterada (trocar um byte dentro do ZIP): a prévia recusa (“A integridade … não
  confere”). Um ZIP do Obsidian com uma imagem estragada: a gravação para nessa imagem e diz quantos arquivos entraram.

## Atualização 1.4.0 · Atalhos e seleção de várias notas (PR D: U54, U55)

- [ ] Wiki › ⋯ › “Exportar wiki como pacote…”: abre Importar / Exportar › Exportar › Por itens com a wiki marcada.
  O mesmo com Livros › ⋯ do livro › “Exportar livro como pacote…”, Campanhas › ⋯ do cartão › “Exportar campanha…” e
  VTT › Criar Sala › ⋯ da mesa › “Exportar mesa…”.
- [ ] Notas › ⋯ de uma nota › “Exportar como pacote…” e ⋯ de uma pasta › “Exportar pasta como pacote…”: abre Por notas
  com a nota ou a pasta marcada, e o resumo diz “de 1 nota ou pasta marcada”.
- [ ] Notas no computador: Shift + clique em duas notas mostra a barra “2 notas selecionadas”; clicar em outras marca e
  desmarca; Esc cancela; “Exportar seleção…” leva as notas marcadas. Ctrl + clique continua abrindo em aba nova.
- [ ] Notas no celular: segurar uma nota › “Selecionar várias”, depois tocar nas outras; a barra tem botões de 44 px.
- [ ] Leitor de tela no modo de seleção: cada nota é lida como caixa de marcar (“marcada” / “não marcada”), e Espaço
  marca.

## Atualização 1.4.0 · Agenda no celular (PR E: U56–U59)

- [ ] No celular (ou numa janela de 360 px), Agenda › Mês: o período, as setas, o “Hoje” (ícone) e o ⋯ cabem numa
  linha; as cinco visões numa linha de ícones com rótulo; a grade começa logo abaixo, sem o título “Agenda” repetido.
- [ ] Com as suas rotinas diárias: o dia mostra só os eventos únicos (sessão, prova, consulta) como pontos, até 3 e
  “+N”; as rotinas viram uma linha fina na base da célula. No ⋯, “Mostrar as rotinas no mês” volta a pôr as rotinas
  como pontos (depois dos únicos) e o app lembra a escolha neste aparelho.
- [ ] Dias de outro mês com o número apagado; no computador o mês continua com os nomes dos eventos, como antes.
- [ ] Agenda › Tarefas no celular: cada tarefa numa linha (caixa, texto e ⋯) com prazo, repetição, prioridade em texto
  (“Alta”) e a nota embaixo; não aparece mais “🏁 mantém”. No ⋯: Editar, Adiar um dia, Marcar como falhou (vencidas),
  Transformar em hábito (só nas diárias que guardam as feitas), Outros estados e datas, Abrir a nota. Tocar no texto
  abre Editar tarefa.
- [ ] “Transformar em hábito” numa tarefa diária com `🏁 keep`: a linha passa a `🏁 delete` (no Obsidian também) e,
  ao concluir, só a próxima fica.
- [ ] Nova tarefa no celular: o campo e o “+” numa linha; a data e “Todo dia” aparecem ao tocar no campo.
- [ ] O botão flutuante: no Mês, Semana, Dia e Lista cria um evento; em Tarefas, leva ao campo de nova tarefa. O botão
  “Evento” do cabeçalho some no celular. Rolando até o fim, nada fica embaixo do flutuante (nem o “Painel da agenda”).
- [ ] Leitor de tela (TalkBack ou Orca) no ⋯ da tarefa: “Ações da tarefa: ‹texto›”, e os itens são lidos como menu.
- [ ] Tema claro: a linha fina das rotinas, o “+N” e os números apagados continuam legíveis.

## Atualização 1.4.0 · Telas no celular (PR F: U61, U62, U64–U68)

- [ ] No celular (ou numa janela de 360 px), artigo da wiki: abaixo da barra do topo vem **uma** faixa (wiki ▾, tela ▾,
  olho da Visão do mestre e ⋯) e o cabeçalho do artigo (voltar, título, ponto de Salvo, Ler/Editar, Painel e ⋯); o
  título do texto aparece a uns 200 px do topo. A 320 px nada sai para os lados.
- [ ] O artigo da wiki abre em **Leitura** no celular. Tocar no lápis passa para Editar; o app lembra a troca neste
  aparelho e os próximos artigos abrem como você deixou. No computador nada muda (abas Leitura/Editar/Código).
- [ ] No ⋯ da nota, no celular: “Ver o código Markdown” (e, no código, “Editar com prévia”). Notas e sessões de
  campanha com a mesma barra de uma faixa.
- [ ] Sessão de campanha no celular: campanha ▾, tela ▾ e o ícone da Tela do Mestre numa faixa só.
- [ ] A barra do topo no celular mostra só a página atual (“Sessão 3”, “Festa da Aurora”); com leitor de tela a trilha
  inteira continua sendo lida.
- [ ] Início da wiki: o cartão tem “Novo artigo” e um ⋯ com “Nova categoria…” e “Personalizar…”; o rótulo diz só
  “Wiki” (sem a pasta). Campanhas: o rótulo diz “Espaço Campanhas”.
- [ ] Buscas das Notas e da wiki: o campo diz “Buscar notas” / “Buscar na wiki”; o “?” ao lado explica `tag:`,
  `path:` etc. e fecha com Esc ou tocando fora. A sintaxe continua funcionando igual.
- [ ] Alvos de 44 px no celular: grupos da barra das Notas (Favoritos, Bases, Tags, A escrever), “Hoje no mundo” no
  início da wiki, o link “Agenda” do Início e os títulos dos cartões de Campanhas.
- [ ] Notas no celular: some a faixa “Lista de notas”; fica só “Notas” com o ⋯. A dica “Segure uma nota…” some sozinha
  depois do primeiro toque longo (ou no “Entendi”). A lista tem folga no fim para o “+” não cobrir a última nota; com
  uma nota aberta o “+” flutuante não aparece (o + da barra do topo continua criando).

## Atualização 1.4.0 · Livro no celular (PR G: U63)

- [ ] No celular (ou numa janela de 360 px), abrir um livro: a barra tem voltar, “Sumário”, o ponto de Salvo, “Ler” e
  **um** ⋯ só. A 320 px “Sumário” e “Ler” ficam só com o ícone e nada sai para os lados.
- [ ] O sumário abre como folha da largura toda (nenhum pedaço do texto aparecendo ao lado) e fecha ao escolher um
  capítulo.
- [ ] O ⋯ junta as ações do capítulo (Formatar, Inserir…, Histórico, Exportar…) e as do livro (Apoio, Novo capítulo,
  Metadados, Exportar o livro, Revisar, Foco, máquina de escrever, Excluir livro). O leitor de tela diz “Ações do
  capítulo e do livro”.
- [ ] “Apoio…” no ⋯ abre o apoio em folha inteira; o botão do Apoio aparece na barra só enquanto ele está aberto, para
  fechar.
- [ ] “Ler” abre a página do cursor, como antes. Entre 641 e 860 px (tablet) a barra continua como na 1.3.

## Notas: ⋯ e pastas lembradas (1.4.0, PR H)

- [ ] Tema escuro e claro, com mouse: passar sobre uma nota e sobre uma pasta da árvore. O ⋯ fica dentro da linha, na
      cor dela, sem caixa saindo para cima ou para baixo; o fim do nome some num degradê curto.
- [ ] Abrir o ⋯ pelo teclado (Tab até a nota, depois Tab até o ⋯): a linha fica na mesma cor do degradê.
- [ ] Fechar duas pastas e abrir uma subpasta; fechar e abrir o app: as pastas voltam como estavam. Trocar para
      “Cofre inteiro” e voltar: cada escopo lembra as suas.
- [ ] Abrir uma nota de dentro de uma pasta fechada (pela busca ou por um link): a pasta abre para mostrar a nota, mas
      ao reabrir o app ela volta fechada.
- [ ] “Recolher tudo” e reabrir o app: tudo continua recolhido.
- [ ] Renomear uma pasta fechada (e arrastar outra para dentro de uma pasta): a escolha de aberta ou fechada vai junto.

## Wiki: categoria em páginas (1.4.0, PR I)

- [ ] Numa categoria grande (a de Personagens da Cronos), a grade mostra fileiras inteiras (48 com 8 colunas) e a
      navegação aparece em cima e embaixo: “‹ Anterior · 1 2 … 9 · Próxima ›” e “Página 1 de 9 · 1–48 de N artigos”.
- [ ] Clicar em “Próxima” embaixo: a tela sobe para o começo da lista e o Tab seguinte sai do primeiro artigo da
      página nova. Com leitor de tela, a mudança de página é anunciada uma vez.
- [ ] Sair da categoria e voltar (e fechar e abrir o app): volta na mesma página. Buscar, trocar a ordem ou ligar um
      filtro volta para a página 1.
- [ ] Alargar e estreitar a janela: o número por página muda para fechar as fileiras, sem cair numa página vazia.
- [ ] No celular (A21) a 320–360 px: a navegação quebra em duas linhas se precisar, sem rolagem para os lados, com
      alvos de 44 px; trocar de página fica leve (no máximo 60 capas na tela).

## Relações cruzadas e dos dois lados (1.4.0, PR J)

- [ ] Numa organização, Relações › Adicionar › “Membros” e um personagem: a frase diz “X é membro de Organização”;
      com “Gravar também em X” ligado, o personagem passa a mostrar “Membro de: Organização”, e o organograma da
      organização mostra o membro (antes, declarar na organização não aparecia).
- [ ] Mentor: no personagem B, “Mentor” = A. Com a caixa ligada, A ganha “Discípulos: B”. Desligar a caixa, fechar e
      abrir o app: ela continua desligada.
- [ ] Remover (o × ao passar o mouse, ou pelo Tab): numa relação escrita nas duas notas, o diálogo pergunta se remove
      também da outra; numa escrita só do outro lado (↩), avisa que sai de lá.
- [ ] Editar a outra nota no Obsidian com o app aberto e depois adicionar uma relação com ela: o app recusa a gravação
      desatualizada e avisa, sem perder o texto do Obsidian.
- [ ] Wiki › Ferramentas › Conferir relações: “Relações de um lado só” lista o que falta, desmarcar um item e gravar
      o resto; “Relações invertidas” acha uma organização com “Membro de” um personagem e inverte para “Membros”.
      Conferir no Obsidian que as propriedades (`membros`, `discipulos`…) aparecem como listas de links.

## Organograma com muitos membros (1.4.0, PR K)

- [ ] Uma organização com 10 ou mais membros: em Relações › Organograma, os membros sem subordinados ficam em colunas
      de até 4 (líder primeiro, depois os membros, por último os antigos), e não numa fila só de lado a lado.
- [ ] O zoom começa enquadrado quando cabe a 60 % ou mais; se não couber, começa a 100 % no topo. “Enquadrar” e as
      teclas + − 0 continuam funcionando.
- [ ] Arrastar o fundo do organograma com o mouse move a vista; Ctrl + roda do mouse aproxima no ponto do cursor;
      duplo clique no fundo aproxima. Clicar num cartão continua abrindo os detalhes.
- [ ] “Encontrar no organograma”: digitar o nome de um membro e Enter seleciona o cartão, rola até ele e mostra os
      detalhes. No celular (360 px), o campo e os botões de zoom cabem sem rolagem para os lados.

## Propriedades recolhidas no modo Editar (1.4.0, PR L: U77)

- [ ] Abrir uma nota com propriedades no modo Editar (PC e celular): no topo aparece só a barra “Propriedades · n”.
      Tocar nela abre a tabela; tocar de novo recolhe. O cursor não entra no YAML.
- [ ] Com o cursor no começo da primeira linha do corpo, Backspace não junta o `---` com o texto; seta para cima e
      Ctrl Home não levam o cursor para dentro das propriedades. Colar no topo da nota cola no corpo.
- [ ] “Editar como texto” (dentro da tabela aberta) mostra o YAML; editar um valor, clicar no corpo: volta a barra
      com o valor novo, e o Obsidian abre a nota igual.
- [ ] Configurações › Editor e atalhos › Propriedades no documento: “Abertas” abre a tabela já aberta, “Escondidas”
      não mostra nada no topo (as propriedades continuam no painel Propriedades). Vale para a próxima nota aberta e
      é por aparelho.
- [ ] Ctrl A e Delete numa nota com propriedades ainda apaga tudo (inclusive o frontmatter), como antes.

## Versão 1.4.0

- [ ] Atualizar da 1.3.0 para a 1.4.0 pelo botão “Verificar atualizações” (Ubuntu, AppImage, Windows e Android) e
  conferir em Configurações › Privacidade e atualizações que a versão instalada é a 1.4.0.
- [ ] As seções acima, de “PR A (pacotes em pedaços)” até “Propriedades recolhidas no modo Editar (PR L)”, entraram
  nesta versão.
- [ ] Exportar um pacote `.runas` maior que 128 MB na 1.4.0 e abrir na própria 1.4.0 (a 1.3.0 recusa pacotes desse
  tamanho, de propósito).
- [ ] Abrir no Obsidian uma organização com `membros:` e um personagem com `discipulos:` gravados pelo app: as
  propriedades aparecem como listas de links e nada quebra.

## Consertos visuais pequenos (1.5.0, PR V1: U84, U85, U88, U92, U102)

- [ ] Windows e Linux: andar por Notas, Agenda, Wiki e Configurações; o título da janela fica sempre “Runas-Codex”.
      Uma nota aberta em janela própria continua com o nome dela.
- [ ] Gráfico (Notas e Wiki): abrir e dar zoom logo de cara, antes de ele parar de se mexer; o zoom fica. O botão de
      enquadrar continua enquadrando tudo.
- [ ] VTT › Criar Sala, com uma mesa que tem capa: o ícone do mapa não aparece por cima do nome da mesa.
- [ ] Celular (ou janela estreita): concluir uma missão com recompensa; o aviso cabe na tela, o botão “Mandar a
      recompensa para o Tesouro” fica embaixo da mensagem, inteiro, e o aviso não some enquanto o dedo ou o mouse
      está nele.
- [ ] Celular: os números do menu “Mais” (Wiki, Campanhas, Livros) são os mesmos da barra lateral do computador.
- [ ] Início: um evento pessoal com contagem regressiva aparece como “Próximo evento · <categoria>”; uma sessão de
      campanha continua “Próxima sessão · <campanha>”.

## Painéis: botão na barra e celular (1.5.0, PR V2: U87, U97)

- [ ] Computador, Agenda: recolher o “Painel da agenda”. A faixa estreita à direita some, o calendário ocupa a
      largura toda e o botão “Painel” aparece no fim da barra do período (depois de Mês · Semana · Dia · Lista ·
      Tarefas). Clicar nele abre o painel; o foco vai para o botão de recolher do painel, e de volta ao fechar.
- [ ] Computador, Wiki › Calendário: o mesmo, com o botão “Detalhes” depois de “Configurar”.
- [ ] Celular, Agenda: recolher o painel, tocar num dia com eventos; o painel do dia sobe com os eventos. As setas do
      teclado só mudam o dia escolhido.
- [ ] Celular, Livros: com o Sumário aberto, ⋯ › “Exportar o livro…”; o Sumário fecha e o formulário de exportação
      aparece.

## Abas da nota no celular (1.5.0, PR V3: U81, R2)

- [ ] Celular (ou janela com até 640 px), Notas, com duas ou três notas em abas: a faixa de abas não aparece mais em
      cima da nota. Na barra da nota há um quadradinho com o número de abas; tocar nele abre a folha “Abas abertas”.
- [ ] Na folha: tocar no nome troca de aba e fecha a folha; ⋯ mostra Fixar, Abrir à direita, Abrir embaixo, Fechar as
      outras e Fechar; × fecha a aba; “Empilhar as abas” e o botão de workspaces (no canto) continuam ali.
- [ ] A barra da nota fica só com os botões (voltar, abas, salvo, leitura, painel, ⋯); o nome continua na barra do
      app e a pasta aparece na folha. O texto começa mais alto do que na 1.4.
- [ ] Com a nota dividida (Abrir à direita), a folha mostra “Painel ativo” e “Fechar este painel”.
- [ ] Tablet ou janela entre 641 e 860 px, e o computador: a faixa de abas continua como antes.

## Quadro e Tesouro no celular (1.5.0, PR V4: U96, U106)

- [ ] Celular, Campanha › Quadro: a barra mostra Texto, Nota, Ligar e “Mais”, sem nomes por cima uns dos outros.
      “Mais” tem Imagem do cofre, Link, Grupo, Selecionar vários, Ajustar altura, Apagar selecionado, o zoom e
      Enquadrar tudo; com um cartão escolhido, também as cores (a atual marcada).
- [ ] Computador, Quadro: a barra continua igual à da 1.4.
- [ ] Celular, Campanha › Ferramentas › Tesouro do grupo: cada item é um cartão com quantidade (− e +), portador,
      notas e os botões “Editar” e “Remover”. Uma recompensa de missão aparece como “Recompensa de <link>”, e o
      link abre a missão na campanha.
- [ ] Computador, Tesouro: a tabela continua, e a origem da recompensa também vira link na coluna Notas.

## Wiki no celular e evento que cruza a meia-noite (1.5.0, PR V5: U101, U105)

- [ ] Celular, Wiki (abertura em “Categorias e artigos”): logo abaixo da busca há o índice das categorias; tocar em
      “Personagens” abre a categoria sem rolar pela prévia das outras. No computador, o índice não aparece.
- [ ] Celular, Wiki › Novo artigo, nos dois passos: “Continuar” e “Criar artigo” ficam presos no rodapé da folha,
      mesmo com a ficha longa. Outros diálogos longos (Novo evento) também ficam com o rodapé à vista.
- [ ] Agenda: criar um evento das 23:00 às 07:30. No painel do dia em que começa: “23:00 até 07:30 de amanhã”; no dia
      seguinte: “continua de ontem, até 07:30”. Na Lista, o mesmo texto no dia em que começa.

## Avisos de erro (1.5.0, PR V6: U107)

- [ ] Provocar um erro (por exemplo, Importar › Plugins de RPG do Obsidian › escolher como calendário um arquivo
      `.json` quebrado): o aviso aparece com o ícone de alerta vermelho e a borda avermelhada, não com o ✓ verde, e
      fica uns 6 s (para enquanto o ponteiro ou o foco estão nele).
- [ ] Um aviso de sucesso (salvar algo, “Copiado.”) continua com o ✓ verde.
- [ ] Com leitor de tela (NVDA ou TalkBack), o aviso de erro é lido na hora, começando por “Erro:”.

## Token ligado a uma nota e nomes das barras (1.5.0, PR P: U94, U95)

- [ ] No VTT do computador, criar um token, mudar o nome dele (ex.: “Sentinela”) e acrescentar uma barra; depois
  “Ligar a uma nota…” com um personagem da Wiki que tenha retrato e `token_barras`. O nome e a barra que você pôs
  ficam; a imagem vem da nota; o aviso diz “Da nota: imagem” e “Desfazer” volta o token sem nota.
- [ ] Com um token novo (nome “Token”, sem imagem), ligar à mesma nota: nome, imagem, tamanho, disposição e barras
  vêm todos da nota.
- [ ] “Trocar nota…” para outro personagem: o que ainda era da nota anterior troca; o que você mudou fica.
- [ ] “Importar de novo da nota…” pergunta antes; ao confirmar, troca tudo pelo da nota (o valor das barras de mesmo
  nome fica) e o aviso tem “Desfazer”.
- [ ] Com o leitor de tela (NVDA ou TalkBack), os campos de uma barra dizem “Nome da barra”, “PV atual” e
  “PV máximo”; os nomes das faixas e playlists do painel Áudio também têm nome.
- U94: ligar ou reimportar o token, mover o token e mudar o PV, e só então clicar em Desfazer no aviso: volta só o que veio da nota; a posição e o PV ficam. Remover o token e clicar em Desfazer: o token não volta e aparece "Nada para desfazer".

## Recompensa no painel da missão e NPC da wiki (1.5.0, PR Q: U93, U100)

- [ ] Concluir uma missão com recompensa e deixar o aviso sumir: no painel da missão (no celular, pelo botão do
  painel na barra da nota) aparece “Mandar para o Tesouro”. Ao tocar, o item entra no Tesouro do grupo, a missão
  ganha `recompensa_enviada: "AAAA-MM-DD"` e o botão vira “Já está no Tesouro (desde …)”.
- [ ] Voltar a missão para “Ativa” e concluir de novo: o aviso não oferece mandar a recompensa outra vez.
- [ ] Abrir a missão no Obsidian: `recompensa_enviada` aparece como propriedade de texto com a data entre aspas.
- [ ] Elenco › “NPC da wiki”: a lista começa só com personagens; “Todos os tipos” mostra lugares, mitos e o resto.
  Em Facções, a lista começa nas organizações.
- [ ] “Novo NPC”: “Já apareceu na campanha” começa desmarcado.
- U93: concluir uma missão com recompensa, clicar em "Mandar para o Tesouro" no painel e depois no aviso "Mandar a recompensa para o Tesouro" (e também dar clique duplo no botão): o item entra uma vez só no Tesouro do grupo.

## Repetição de eventos na Agenda (1.5.0, PR S: U98)

- [ ] Novo evento › Repetir: aparecem “Todo dia” e “Dias úteis”; a regra RRULE ficou em
  “Avançado (regra RRULE)…”.
- [ ] “Dias úteis” com “Termina: Número de vezes” = 5, começando numa terça: aparecem terça a sexta e a
  segunda seguinte, e o painel do evento diz “Dias úteis, 5 vezes”.
- [ ] “Toda semana” com “Termina: Numa data”: grava `endRecur` como antes; editar o evento mostra a mesma data.
- [ ] Abrir no Obsidian (Full Calendar) um evento “Todo dia” e um “Dias úteis, 5 vezes”: os dois aparecem nos mesmos
  dias que no app.


## Revisão 1.5 S — preservar recorrências ao editar (17/11/2026)

- Pular uma data de uma série semanal (inclusive Dias úteis), editar só o título e conferir que a data continua ausente. A gravação mantém RRULE quando há datas puladas.
- Regras importadas com horário/fuso no UNTIL ou COUNT acima de 999 ficam em Avançado, preservadas ao editar outros campos. O limite dos controles simples não encurta essas séries.

## Barra da seleção sempre por cima (1.5, conserto pedido em 17/11)

- [ ] Livros › Escrever, com o Sumário aberto: selecionar a primeira palavra de uma linha. A barra da seleção
      (Negrito… Comentar, Citar da Wiki, Converter em ficha, Mais) aparece inteira, sem nada cobrindo o começo dela.
- [ ] Com o Apoio aberto, selecionar a última palavra de uma linha: a barra aparece inteira, por cima do painel quando
      não cabe na coluna do texto.
- [ ] Janela estreita do computador (uns 900 px): a barra continua inteira, por cima dos painéis.
- [ ] Rolar o texto com um trecho selecionado: a barra acompanha; com o trecho fora da vista, ela some; ao voltar,
      reaparece.
- [ ] Abrir o menu ⋯ (ou qualquer botão da barra da tela) com um trecho selecionado: a barra some na hora, sem ficar
      por cima do menu.
- [ ] Teclado: Alt+F10 entra na barra, as setas andam, Esc ou Tab voltam ao texto com a seleção mantida.
- [ ] O mesmo em Notas, artigo da Wiki e sessão de campanha (modo Editar).

## Botões repetidos (1.5, pedido de 17/11)

- [ ] Celular, uma missão aberta (Campanhas › Missões › missão): no topo não há mais “< Voltar às missões”; o “<” da
      barra da nota volta às missões (o leitor de tela diz “Voltar às missões”). Na sessão, o “<” diz “Voltar às
      sessões”; no artigo da Wiki, “Voltar para a Wiki”.
- [ ] Missão e sessão no celular e com a janela estreita (até 1100 px): não há mais o botão redondo do painel no canto
      de baixo; o painel abre pelo “Painel” da barra da nota. Dentro do painel não há mais “Voltar à nota”: fecha pelo
      botão de recolher da barra do painel (o foco volta ao “Painel”).
- [ ] Na sessão, no celular: digitar no resumo e fechar o painel pelo botão de recolher, sem tocar fora do campo:
      o texto fica gravado (antes isso era feito pelo “Voltar à nota”, que saiu).
- [ ] Início sem sessão marcada: o cartão mostra só “Marcar sessão”, que abre as Sessões da campanha ativa editada
      por último (sem campanha ativa, o botão não aparece). Saiu o botão “Agenda” do cartão e o link “Agenda” de “No
      horizonte”: a Agenda fica no cartão Agenda dos Espaços. Em Centelhas, “E mais N na nota” virou texto (o “Abrir a
      nota” fica no título).
- [ ] Início da Wiki: cada categoria abre pelo título (com a seta “>”); saiu o “Ver todos os N” / “Abrir a categoria”
      de baixo. “Hoje no mundo” virou só a data (o calendário fica na aba Calendário). “Nova wiki…” ficou só no
      seletor de wikis (saiu do ⋯ “Ações da wiki”).
- [ ] Visão geral da campanha: os cartões Missões ativas, Elenco e Linha do tempo não têm mais “Quadro de missões”,
      “Ver tudo” e “Sessões” (são as abas logo acima); o “+N” do fim de cada cartão virou texto (“+2 NPCs na aba
      Elenco”).
- [ ] Ficaram de propósito (dizer se quer mudar): o X e o “Cancelar” dos diálogos; o mesmo item em duas listas
      diferentes (por exemplo, um artigo na categoria e nos Recentes); a trilha do topo (Campanhas › … › Missões)
      junto das abas; e o “Remarcar” do aviso de sessão atrasada.
- [ ] Livros › Escrever no computador: a barra tem um símbolo por botão. Sumário (lista), Ações do capítulo (arquivo
      com engrenagem, no lugar do segundo ⋯), Prévia ao lado (duas colunas), Foco, Apoio (painel) e um ⋯ só, o do
      livro. Sumário e Prévia abertos aparecem como botão ligado (fundo ciano). No celular, o ⋯ que junta capítulo e
      livro continua ⋯.
- [ ] Em Notas, Wiki e Campanhas, o menu da nota (Ações da nota) também virou o ícone de arquivo, no computador e no
      celular; o ⋯ fica para o módulo (Ações das notas, Ações da wiki). Na Wiki, a aba Artigos ganhou ícone de jornal
      (o de biblioteca fica só no seletor de wikis) e o menu do início da Wiki (Nova categoria, Personalizar) ganhou o
      ícone de ajustes. No Elenco, “NPC da wiki” e “Facção da wiki” têm o ícone da Wiki (o “+” fica para criar e
      para subir a reputação).

## Atualização 1.5 — F/U82: smoke local isolado

- Rodar os smokes de leitura e gravação sem `--user-data-dir`, com o app instalado aberto e preferências próprias.
  Os resultados devem ser iguais aos de um perfil vazio e as preferências do app instalado devem ficar intactas.
- Conferir no Windows que a pasta `runas-smoke-*` informada no início do log some após o processo encerrar,
  inclusive quando o roteiro falha; PDFs, pacotes e a cópia gravável ficam todos dentro dela.
- Com `--user-data-dir` explícito, o perfil fornecido é conservado; só os temporários do roteiro são apagados.
- PRs de celular ou transferência exigem `android-vault` verde antes do merge.

## Atualização 1.5 — A1/U76: linha de base de desempenho

- Repetir no A21 físico o roteiro Notas → Wiki com capas → Livro → Mesa e comparar os números com o relatório
  da máquina de desenvolvimento. Os números locais e do CI não substituem a medição no aparelho de referência.
- O roteiro usa exclusivamente dados sintéticos: 10 mil notas, categoria com 420 artigos/capas e volume total
  de 1,3 GB. Não copiar o cofre real nem conteúdo pessoal para relatórios públicos.
- A1 só mede e estabelece orçamento; as otimizações ficam para A2, depois dos outros PRs da 1.5.

## Atualização 1.5 — O/U91: revisão de segurança

- Conferir os smokes e artefatos dos instaladores Windows/Linux após a atualização do Electron.
- No app instalado, copiar link/código e receber lembretes da Agenda; páginas não devem ganhar câmera, microfone,
  localização ou notificações. As notificações explícitas do app usam a ponte nativa.
- Conferir o relatório de `npm audit` no CI: altos/críticos impedem aceite; moderados ficam registrados.
- João: revisar a proposta MIT e os direitos dos trechos reaproveitados em `docs/seguranca.md` antes de adotar
  licença ou inscrever o projeto em assinatura gratuita. Nenhuma licença foi adotada neste PR.
- João: se houver detecção real do instalador, usar o passo a passo de envio à Microsoft. Não enviar dados do cofre.

Atualização da revisão O em 17/11: o João aprovou MIT para o código próprio. O PR inclui `LICENSE` e os campos
de licença dos pacotes. A escolha de licença está resolvida; conferir direitos/avisos de terceiros e elegibilidade
para a assinatura gratuita continua pendente antes da inscrição na Foundation.

## Atualização 1.5 — B/U83 e U103: Configurações e Markdown

- Trocar entre todas as seções de Configurações no computador e no celular; só a escolhida deve ficar montada,
  com o mesmo conteúdo e as mesmas ações. A lista inicial do celular continua sendo a lista de seções.
- Em Renomear imagem, chegar por Tab ao campo Pasta da imagem: as sugestões só são preparadas ao focar o campo.
- Exportar o Guia de Valdris em Markdown: capítulo que já começa com seu próprio título não deve repeti-lo.
  O ZIP Markdown continua preservando os arquivos originais, como antes.


## Revisão 1.5 B — roteiro Android de atualizações (17/11/2026)

- O roteiro agora abre Editor antes de conferir a ausência de atalhos e entra em Privacidade pelo índice antes de verificar/instalar. Desde a montagem de apenas uma seção, procurar esses controles em `/config` falhava; não era falha do instalador.
- Conferir no Android físico: Configurações → Editor; voltar ao índice → Privacidade e atualizações → Verificar. O CI `android-vault` valida instalação, cancelamento, recusas de APK e preservação do cofre SAF.

## Início 1.5 — somente maquete U46 (17/11/2026)

- Conferir a comparação antes/depois de `docs/tarefas/atualizacao-1.5-inicio-maquete.html`, em 1280 e 360 px, nos dois temas e três cenários. O cartão mobile foi compactado após o comentário do João.
- Aprovar ou ajustar a proposta antes de implementar o Início. A maquete não grava nem abre notas reais; fluxos reais, Android físico e integração ficam para depois da aprovação.

## 1.5 J1/U80 — arquivos grandes no Android

- Em Android físico, exportar/importar uma mesa com áudio de 92 MB e uma pasta com ZIP avulso de 270 MB, nos modos direto e SAF. Conferir reprodução do áudio e integridade do ZIP.
- Cancelar/falhar uma importação e conferir que o arquivo original fica intacto; trocar cofre ou revogar gravação durante a operação.
- O android-vault precisa passar antes de mesclar. O teste automatizado exercita a ponte real e compara SHA-256 dos arquivos sintéticos. Limite por arquivo: 512 MB; ainda há um Uint8Array por arquivo no renderer.

- U80: conferir também lixeira/restauração de um arquivo de 270 MB pelo SAF; a restauração agora usa fluxo, preserva o original em conflito e não mantém o antigo teto de 50 MB.
- U80: no Android, abrir uma mesa com 3 ou mais cenas e exportar um livro com 3 ou mais imagens para DOCX e EPUB. Antes, a terceira leitura simultânea era recusada ("Aguarde os arquivos que já estão em transferência."); agora espera a vez.

## Atualização 1.5 — Contador das pastas de Notas (pedido de 17/11)

- Em Notas › Cofre inteiro, conferir que a bolinha soma as subpastas e as notas diretamente dentro de cada pasta. Cada subpasta conta uma vez; seus descendentes não entram de novo na pasta-mãe. A dica e o nome acessível detalham pastas e notas.
- Conferir depois de criar, mover e remover itens, e no escopo Espaço Notas. O número é o que aparece ao abrir a pasta (subpastas + notas); anexos e arquivos ocultos ficam fora, como na lista. As pastas vazias criadas na sessão entram na conta. Evidência com dados de exemplo em docs/testes-1.5-contagem-pastas.md.

## 1.5 M/U91 — gravação bloqueada pela segurança do sistema

- No Windows, ligar o Acesso controlado a pastas (Segurança do Windows › Proteção contra ransomware) com o cofre em Documentos:
  - ao abrir o cofre aparece o aviso “O Windows bloqueou a gravação”;
  - Configurações › Cofre › Testar gravação diz o passo que falhou;
  - “Abrir a proteção do Windows” abre a página certa, também com o Windows em outro idioma.
- Com a pasta bloqueada, editar uma nota:
  - aparece “Não gravado” e o passo a passo;
  - fechar o app pergunta antes;
  - reabrir o app traz o texto de volta.
- Liberar o app no Acesso controlado a pastas com a nota aberta: em até um minuto a nota grava sozinha e mostra “Salvo”.
- Com texto não gravado, mudar a mesma nota no Obsidian e reabrir no app: aparece “Há um texto desta nota que não foi gravado”, com “Recuperar o meu texto” e “Descartar”.
- Renomear uma pasta com muitas notas ligadas por links: tudo continua igual, só um pouco mais lento nos lotes grandes (ritmo de gravação).

## 1.5 C/U78 — Sair da mesa

- Na Vista do jogador (computador e Android), entrar com um código, clicar em “Sair da mesa” (ícone de porta na barra de ferramentas) e confirmar: a página volta ao lobby com o campo do código. Entrar com outro código funciona; “Continuar como espectador” também.
- No painel Jogadores do mestre, o assento do jogador que saiu volta a “Disponível” ou “Ficha anexada”, sem precisar de “Limpar”.
- Pôr o mesmo “Controlado por” em dois tokens: os dois se movem pelo jogador, e o painel mostra “controla 2 tokens: confira o ‘Controlado por’”.
- Com o mestre remoto e na sala hospedada no Android: o mesmo sair e entrar.

## Atualização 1.5 — G: aviso de atualização (U90, ADR 0038)

- [ ] Com a 1.5 instalada e uma versão mais nova publicada: abrir o app e, uns 4 s depois, ver **Atualizar para 1.x**
      em dourado no fim da barra lateral (Windows, AppImage, `.deb` e Android, no **Mais**, com um ponto no botão).
- [ ] Clicar no item: as notas abertas gravam, o item mostra “Baixando N %” com a barra fina e a instalação segue como
      no botão de Configurações (Windows abre o instalador; Linux reinicia; Android abre o instalador do sistema).
- [ ] Fechar e abrir de novo no mesmo dia: o item continua, sem nova consulta. Depois de atualizar, o item some.
- [ ] Configurações › Privacidade e atualizações › **Procurar atualizações sozinho** desligado: no dia seguinte, o app
      não consulta e o item não aparece; “Verificar” continua funcionando.
- [ ] Sem internet ao abrir: nenhum erro aparece; na próxima abertura com rede, a consulta acontece.
- [ ] Barra lateral recolhida (Ctrl+\\): o item vira só o ícone, com o nome ao passar o mouse; leitor de tela lê
      “Atualizar para a versão 1.x: baixa, confere e instala”.

## Atualização 1.5 — N: Android com menos permissões (U91, item 5)

- [ ] Celular sem o Runas-Codex com “acesso a todos os arquivos”: Configurações › Cofre › **Abrir pasta…** abre direto o
      seletor de pastas do Android (sem passar pelas configurações do sistema); o cofre abre e grava.
- [ ] Quem já usa o acesso a todos os arquivos: depois de atualizar, o mesmo cofre abre como antes. Ao trocar de pasta
      por **Abrir pasta…**, passa a usar o seletor.
- [ ] **Escolher com acesso total** (avançado): o Android pede o acesso nas configurações dele; ao liberar, o seletor
      abre e o cofre usa o acesso direto. Recusar oferece o seletor, como antes.
- [ ] Tirar a permissão da pasta (Configurações do Android › Apps › Runas-Codex › limpar padrões/armazenamento, ou um
      app de limpeza) e abrir o app: aparece “O Android tirou a permissão da pasta do cofre” com **Escolher de novo**;
      o seletor abre já na pasta e, confirmando, o cofre volta sem perder nada.
- [ ] Com a nota aberta e a permissão tirada, editar: o aviso “Não gravado” traz **Escolher a pasta de novo**, e depois
      de confirmar a nota grava sozinha.
- [ ] Tirar o “acesso a todos os arquivos” nas configurações do Android com um cofre aberto por ele: ao abrir o app,
      Configurações › Cofre mostra “O Android tirou o acesso a todos os arquivos do Runas-Codex”.

## Atualização 1.5 — Propriedades pelo teclado (E/U79)

- No modo Editar, usar Tab desde o menu da nota: deve parar em “Propriedades · n” antes do editor. Enter/Space abre e fecha; com a tabela aberta, Tab chega a “Editar como texto”. Alt+P no editor ou na barra alterna a tabela e foca seu botão.
- Conferir a mesma nota na Wiki, Campanhas e Livros. Código, Escondidas, somente leitura e notas sem frontmatter mantêm seus estados. Ctrl+Home/Backspace não podem estragar o YAML recolhido.
- Evidência automatizada do Electron em docs/testes-1.5-e.md: 320/390/1366 px, claro/escuro, aberto/recolhido, teclado nativo e bytes preservados. Teclado físico Android e leitor de tela físico ainda não conferidos.
- U79: abrir uma nota com propriedades, ir com Tab da barra de propriedades até o texto e digitar: o texto entra no começo do corpo, e o YAML fica intacto.

## Versão 1.5.0

- [ ] Atualizar da 1.4.0 para a 1.5.0 pelo botão “Verificar atualizações” (Ubuntu, AppImage, Windows e Android) e
  conferir em Configurações › Privacidade e atualizações que a versão instalada é a 1.5.0.
- [ ] O ícone novo (a runa azul) aparece no menu do sistema, na barra de tarefas, no atalho do Android (ícone redondo e
  quadrado) e na tela de abertura do Android. No Windows, se o ícone antigo continuar no atalho, é o cache de ícones.
- [ ] As seções acima, de “Consertos visuais pequenos (1.5.0, PR V1)” até “Propriedades pelo teclado (E/U79)”, entraram
  nesta versão.
- [ ] Com a 1.5.0 instalada e a próxima versão publicada, o aviso “Atualizar para …” aparece sozinho na barra lateral
  (uma consulta por dia), e não aparece com a consulta automática desligada.

## Versão 1.5.1

- [ ] Com a 1.5.0 instalada, o aviso “Atualizar para 1.5.1” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.5.1 em Configurações › Privacidade e atualizações. O app em si é o
  mesmo da 1.5.0.
- [ ] O job “Orçamento de desempenho” do CI variou de 8,5 s a 15,2 s para abrir o cofre sintético com o mesmo código
  (teto de 12,7 s) e falhou duas vezes no PR #172, que só mexia no CI. Rever o teto ou a medição na A2.

## Atualização 1.6 — Consertos visuais (PR V: U121, U120, U112)

- [ ] Barra lateral no computador: recolher e abrir algumas vezes (botão e Ctrl+\). O botão fica no alto, à direita,
  sempre na mesma altura e à mesma distância da borda; só a runa muda (grande ao lado do nome, aberta; pequena abaixo do
  botão, recolhida). O Início não sobe nem desce. Conferir também com “Controles maiores” e “Mostrar rótulos junto aos
  ícones” ligados, e com a janela baixa (a barra com rolagem).
- [ ] Configurações: passar por todas as seções no índice. A página não anda para o lado, “Conflitos de sincronização”
  fica numa linha só quando escolhido, e em Acessibilidade há espaço entre a descrição e “Leitura”/“Prévia”.
- [ ] Celular (até 560 px): nos seletores de nota (ligar nota à campanha, inserir modelo, busca de tarefas, imagens da
  nota), um nome com pasta longa fica ao lado do ícone, sem descer para a linha de baixo.

## Atualização 1.6 — Relógios com o número de partes digitado (pedido de 18/11)

- [ ] Missões › Relógios › ⋯ › “Editar nome, partes e tipo…”: o campo Partes aceita qualquer número de 2 a 24. Fora disso
  (ou vazio), aparece “Digite um número de 2 a 24.” e o Gravar fica desligado. Com menos partes que as preenchidas, o
  relógio fica cheio.
- [ ] “Novo relógio”: o mesmo campo, começando em 6; Enter cria o relógio.
- [ ] No celular, o campo abre o teclado numérico.

## Atualização 1.6 — Cartões da Wiki e organograma livres (PR W1: U114, U117)

- [ ] Wiki › “Só categorias”: nenhum nome de categoria cortado no meio (“Acontecimentos”, “Personagens”, “Organizações”),
  sem o “›”; embaixo do nome, “n artigos” e, se houver, “· n a escrever”. Conferir também com o texto a 140 %.
- [ ] Relações › Organograma: abre centrado; arrastar o fundo (ou um cartão) move o desenho para qualquer lado;
  Ctrl + roda e a pinça aproximam; “Enquadrar” e a tecla 0 voltam ao centro. Clicar num cartão sem arrastar ainda abre
  os detalhes; arrastar começando num cartão não abre. Setas e Tab levam o desenho junto com o foco.
- [ ] Relações › Árvore genealógica: os mesmos controles (Afastar, %, Aproximar, Enquadrar, arrastar, + − 0); ao pôr outra
  pessoa no centro, a árvore enquadra de novo.
- [ ] No celular: um dedo arrasta o organograma e a árvore, dois dedos aproximam; tocar num nome ainda funciona.

## Atualização 1.6 — Elenco refeito (PR E/U115)

- [ ] Campanha › Elenco no computador: uma barra só (Buscar no elenco, Filtros e exibição, Adicionar, ⋯), abas Todos,
  Jogadores, NPCs, Facções e Relações com o número de cada uma. Clicar num cartão abre o painel à direita; clicar de
  novo, ✕ ou Esc fecha, e o foco volta ao cartão.
- [ ] No painel de um NPC: mudar a atitude, marcar “Já apareceu” (desligado quando uma sessão já cita o NPC), os links
  “Visto em” e as relações; “Abrir artigo” e “Tirar da campanha” (o aviso traz “Desfazer”).
- [ ] No painel de um personagem de jogador: “Trocar jogador” e “Desvincular” (agora sem pergunta, com “Desfazer” no
  aviso). Na facção, o − e o + continuam no cartão e também no painel.
- [ ] “Adicionar”: digitar parte de um nome lista personagens e organizações da wiki fora do elenco (NPC ou facção num
  clique; “Jogador” vincula como personagem de jogador); “Criar” abre Novo NPC, Nova facção ou Personagem de jogador
  já com o nome digitado.
- [ ] Filtros e exibição: Situação, Atitude, Agrupar, Ordem, Lista/Grade e tamanho dos cartões; o que estiver em uso
  aparece como etiqueta com ✕ abaixo das abas e no número do botão. As escolhas de antes (Grade, ordem) continuam.
- [ ] No celular (Android): as abas quebram em duas linhas, o painel sobe de baixo, os filtros abrem por cima da barra
  de navegação; nada rola para os lados a 320 px.

## Atualização 1.6 — Detalhes da nota sem rolagem para os lados (pedido de 18/11)

- [ ] Notas › uma nota com links de outros espaços (por exemplo, uma sessão citada por um evento da Agenda) e o painel
  Detalhes da nota na largura padrão: nenhuma barra de rolagem horizontal, nem nas abas nem no conteúdo. Nomes longos
  terminam em “…” e a etiqueta do espaço encolhe.
- [ ] Com o painel estreito, as abas não escolhidas mostram só o ícone e o número (o nome aparece ao passar o mouse);
  alargando o painel (arrastar a borda) os nomes voltam.

## Atualização 1.6 — Ferramentas do mundo e da campanha (PR F/U118)

- [ ] Wiki › Ferramentas: abas Geradores, Tabelas da wiki e Conferir a wiki, cada uma com o número. Em Geradores, os 15
  em quatro faixas de pílulas; as opções e o Gerar ficam na linha do título; Recentes abertos à direita (clique usa de
  novo). Gerar 5, Usar um, Guardar na wiki… abre o Novo artigo com o tipo certo.
- [ ] Tabelas da wiki: cada tabela num cartão com Rolar; o resultado aparece embaixo. Numa wiki sem tabelas, a aba
  mostra um exemplo e o caminho (menu / do editor › Tabela rolável).
- [ ] Conferir a wiki: “De um lado só” e “Invertidas” com a lista inteira na tela (sem caixa com rolagem); desmarcar e
  Gravar/Inverter grava só o que ficou marcado.
- [ ] Campanha › Ferramentas: as quatro ferramentas em abas no topo, a escolhida com a largura toda e lembrada.
- [ ] No celular: o gerador num seletor (“Taverna (Lugares)”), as abas quebram em linhas, Recentes no fim.

## Atualização 1.6 — Ajuda com tela própria (PR H/U119)

- [ ] Barra lateral › Ajuda (abaixo de Configurações; no celular, em ⋯ Mais): tópicos com a busca à esquerda, o artigo
  no meio e “Nesta página” à direita, cada um rolando por si. Clicar num título de “Nesta página” leva até ele.
- [ ] Links antigos: Configurações › “Ajuda e exemplos”, o Ctrl K “Ajuda e notas de exemplo” e o “Como usar na Ajuda”
  das Ferramentas da Wiki abrem /ajuda (o endereço /config/ajuda/… também).
- [ ] Ajuda › Exemplos › “Notas de exemplo e tour”: Rever o tour, Adicionar as que faltam e Remover funcionam como antes.
- [ ] No celular: /ajuda é a lista de tópicos; tocar abre o artigo com “‹ Tópicos”, “Nesta página” recolhido e o
  próximo tópico no fim. Nada rola para os lados a 320 px.

## Atualização 1.6 — Busca com Páginas (B/U116)

- [ ] Ctrl K e digitar o nome de uma campanha: o grupo “Páginas” vem antes de “Notas”, com a campanha (“Campanha ·
  Painel”) e os atalhos Sessões, Missões, Elenco e Quadro embaixo do nome. Enter abre o Painel; cada atalho abre a aba.
- [ ] Digitar o nome de um NPC que está no Elenco de uma campanha: aparecem o artigo, “… no Elenco” e, se ele for membro
  de uma organização, “… no organograma”. Enter abre a página; Ctrl Enter abre a nota no editor das Notas.
- [ ] Digitar “acess”, “backups” ou “calendário”: as telas fixas aparecem em Páginas (os comandos que só levavam a uma
  tela saíram de Comandos).
- [ ] No celular (320 px), os atalhos da campanha têm 44 px e quebram a linha sem rolagem para os lados.

## Atualização 1.6 — Imagem em todas as categorias da Wiki

- [ ] Abrir um artigo de Construção, Idioma, Acontecimento, Guerra, Era (e os outros tipos que não tinham imagem) e,
  em Detalhes › Ficha › Editar, escolher uma imagem no campo “Imagem”: ela aparece no topo da ficha, no cartão da
  categoria e no Elenco, como o retrato do personagem.
- [ ] Numa categoria criada por você (Wiki › Nova categoria), a ficha também tem “Imagem”, mesmo que a categoria tenha
  sido criada antes desta versão sem esse campo.
- [ ] No Obsidian, um artigo com `imagem: "[[arquivo.png]]"` continua abrindo igual (a propriedade é só texto).

## Atualização 1.6 — Sala: assentos, quedas e Reconectar (D/U89)

- [ ] Com a sala aberta e dois jogadores dentro, clicar em “+ Assento”: aparece “Jogador 3” com código novo, e os dois
  primeiros continuam conectados.
- [ ] “Remover Jogador 3” com alguém nele pede confirmação e desconecta só esse jogador; o código dele deixa de valer.
  Com o assento vazio, remove sem perguntar. Não dá para ter menos de 1 nem mais de 12.
- [ ] Gerar o link público e matar o processo `cloudflared` (Gerenciador de Tarefas / `pkill cloudflared`): a mesa
  mostra a faixa “O link público caiu. Abrindo outro túnel…”, vem uma notificação do sistema e, em alguns segundos, a
  faixa traz o link novo com “Copiar aviso para os jogadores”. Os jogadores entram pelo link novo com o mesmo código.
- [ ] Sem internet, o túnel não volta: depois de três tentativas a faixa oferece “Reconectar”.
- [ ] Trocar o computador de Wi-Fi com a sala aberta: em até 10 s a faixa avisa que o endereço mudou e mostra o link da
  rede local novo.
- [ ] No Android, matar o túnel (modo avião por alguns segundos): a faixa aparece e o túnel é reaberto sozinho.

## Atualização 1.6 — Mestre remoto completo (K/U47)

- [ ] No computador, abrir uma mesa, ligar a sala e copiar o link do mestre (painel Sala › Mestre remoto). No celular,
  VTT › Entrar Sala: colar a mensagem inteira com o link. O texto embaixo do campo diz “Link do mestre remoto” e o
  botão vira “Entrar como mestre remoto”; a mesa do mestre abre (no Android, pelo navegador).
- [ ] No mestre remoto, a aba Biblioteca lista os itens do cofre do computador, com miniatura. Pôr um token e um mapa
  na cena funciona; “Guardar na biblioteca” num token do celular aparece na biblioteca do computador.
- [ ] No mestre remoto, Notas › “Salvar Sessão” lista as campanhas do cofre do computador e cria a sessão em
  `Campanhas/<campanha>/Sessões/`, que aparece no computador.
- [ ] Com o app do computador fechado na tela de outra coisa (sala aberta), a biblioteca continua funcionando; com a
  sala encerrada, o celular avisa para abrir o app.
- [ ] No token ligado a uma nota, o ⋯ do mestre remoto tem “Desvincular”.
- [ ] Um link de mestre de fora da rede local e do túnel (ex.: `https://exemplo.com/master?m=…`) é recusado no Entrar Sala.

## Importar direto (1.6, J2/U104)

- [ ] Em Importar e exportar › Importar, o botão de escolher arquivos vem primeiro. As explicações de origem (pacotes,
  ZIPs, Notion) e a pasta dos arquivos avulsos ficam em “De onde importar e onde entram os arquivos avulsos”,
  recolhido, e abrem pelo teclado (Enter ou espaço).
- [ ] Depois de importar, aparece “Abrir o que entrou”, com até 4 atalhos:
  - um pacote com uma wiki abre a wiki;
  - uma campanha abre o Painel dela;
  - um livro abre o livro;
  - uma mesa do VTT abre “Criar mesa”;
  - notas soltas abrem em Notas.
  Escolher outro arquivo apaga os atalhos da importação anterior.
- [ ] No celular (320 px), os atalhos e o resumo recolhido têm 44 px de altura e não criam rolagem para os lados.

## Android: arquivos grandes em pedaços e “Testar gravação” (1.6, T/U109 e U110)

- [ ] No Android, importe um pacote `.runas` (ou um ZIP) com um áudio ou vídeo grande (100 MB ou mais). A prévia e a
  gravação terminam sem o app fechar, e o arquivo abre igual no cofre. O binário vai do pacote para a ponte em
  pedaços de 2 MB; nem a conferência do manifesto junta o arquivo inteiro na memória da tela.
- [ ] No Android, importe um arquivo grande escolhido avulso (fora de pacote): ele também é gravado em pedaços.
- [ ] Um pacote com a imagem corrompida é recusado e nada fica pela metade no cofre.
- [ ] Android, Configurações › Cofre: “Testar gravação” está disponível e diz “A gravação funciona nesta pasta.”, com
  a pasta escolhida pelo seletor (SAF) e com o acesso a todos os arquivos. Depois do teste, não fica nenhum arquivo
  “Runas-Codex teste de gravação …” no cofre nem na lixeira (`.trash`), e o Obsidian não mostra nada novo.
- [ ] Com o cofre em somente leitura, o botão fica desativado (“Libere a gravação para testar.”).

## Nome da nota no título e primeiro modelo (1.6, R/U99)

- [ ] Notas › Nova nota (ou Ctrl N): a nota “Sem título” abre com o nome selecionado no topo. Digitar e apertar
  Enter renomeia na mesma pasta; a aba, a migalha e os links para a nota acompanham.
- [ ] Clique no nome de uma nota já existente: ele vira campo. Esc desfaz; sair do campo com um nome válido renomeia;
  com um nome inválido (`:`, vazio, nome que já existe na pasta), o Enter mostra o aviso em vermelho e sair do campo
  volta ao nome de antes.
- [ ] “Renomear ou mover…” continua no ⋯ da nota para mudar de pasta. O nome com `/` no título pede para usar ele.
- [ ] No celular (Android e 320 px), a nota nova mostra o nome selecionado numa linha própria da barra, com o teclado
  aberto; depois de confirmar, a barra volta a ter só os botões (o nome fica na barra do app, como antes).
- [ ] Com o cofre em somente leitura, o nome é texto comum, sem campo.
- [ ] ⋯ › Inserir modelo… num cofre sem modelos: “Criar o primeiro modelo” cria `Templates/Modelo.md` (ou na pasta de
  modelos configurada no Obsidian) com `{{title}}`, `{{date}}` e `{{time}}`, e abre com o nome selecionado. No
  Obsidian, o plugin Modelos acha a nota.

## Atualização 1.6 — Início com “Mesa de hoje” (L/U46)

- [ ] Com uma sessão marcada para hoje numa campanha ativa, o Início abre com “Mesa de hoje” no topo: horário, quanto
      falta, preparação e presença. “Abrir campanha” só aparece quando a campanha não está ativa.
- [ ] O bloco **Hoje** mostra os eventos do dia, as tarefas atrasadas ou de hoje e os hábitos. Marcar uma tarefa pelo
      Início grava o `[x]` na nota (conferir no Obsidian) e some da lista; o mesmo com um hábito.
- [ ] **Campanhas ativas** mostra a data e a hora do mundo de cada campanha, igual ao Painel; a campanha sem
      calendário diz “Sem calendário do mundo”.
- [ ] Centelhas: o botão só com ícone captura a ideia em `Notas/Entrada.md`; o leitor de tela o anuncia como
      “Capturar ideia”.
- [ ] No celular (Android, 360 px), sem rolagem para os lados, com os alvos de toque grandes; tema claro e escuro.

## Atualização 1.6 — Smoke do Windows e auditoria (W/U111, U113)

- [ ] Nos próximos PRs, o job **windows** do Release não falha mais em `paste.link` (o smoke agora espera a nota
      colada chegar ao disco, até 10 s, em vez de 1,5 s fixos).
- [ ] O job **audit** do CI passa sem nenhuma exceção (`.github/auditoria-excecoes.json` vazio): o GitHub retirou o
      aviso do picomatch em 18/11.
- [ ] O job **android-room** falhou em 5 das 15 execuções da 1.6, em PRs que não mexem na sala (esperas de 60 s no
      emulador: crachá “Jogador 1” e “Nenhum aparelho conectado”). Rodar de novo o job resolve; conserto à parte.

## Atualização 1.6 — Miniaturas e orçamento pela mediana (A2/U86, U76, U108)

- [ ] Wiki › categorias com capa e Campanhas: as capas dos cartões e os retratos (brasões) aparecem nítidos e mais
      rápidos a partir da segunda visita. Trocar a imagem no disco (mesmo nome) mostra a nova.
- [ ] A pasta `miniaturas` fica nos dados do app (Linux `~/.config/Runas-Codex/miniaturas`, Windows
      `%APPDATA%\Runas-Codex\miniaturas`), nunca no cofre; o Obsidian não vê nada novo.
- [ ] GIF, SVG e WebP continuam aparecendo inteiros (sem miniatura).
- [ ] O job “Orçamento de desempenho” do CI mostra no `summary.json` os três valores de cada número e reprova só pela
      mediana.

## Atualização 1.6 — Paleta Runa (P/U122)

- [ ] Configurações › Aparência › Paleta temática › “Runa · ardósia e runa acesa”: fundo azul-ardósia e botões em
      ciano no escuro; fundo claro e azul-petróleo no claro. Conferir Início, Notas, Wiki, Campanhas e a Mesa.
- [ ] Com “Contraste alto” ligado (Acessibilidade), a Runa continua legível nos dois temas.
- [ ] No celular (Android, 360 px), a paleta vale também na barra inferior e nos menus.


## Conferência das correções integradas da 1.6

- [ ] Em 320, 390 e 1366 px, buscar um personagem, um evento, uma mesa e **Atalhos**. Conferir o painel ou seção
  correspondente. Voltar da Ajuda para Tópicos por teclado e abrir Filtros na Linha do tempo em 320 e 390 px.
- [ ] Com um NPC aberto no Elenco, reordenar a lista de NPCs no Obsidian e conferir que o painel mantém a ficha.
- [ ] No Android, importar um binário grande já existente e comparar conteúdo igual e diferente. Na opção Substituir,
  conferir a recuperação pelo .runas de segurança. Cancelar a escolha do destino deve preservar o cofre.
- [ ] No Android, colar o link do mestre em **Entrar Sala** e conferir a aba integrada, o retorno ao aplicativo,
  a biblioteca remota e **Salvar Sessão**. Repetir com link LAN e público, quando disponível.


## Sala Android — reconexão e rede virtual no CI

- [ ] Com um mestre remoto conectado, usar **Desconectar** no anfitrião. O navegador deve oferecer **Tentar de novo**
  e o anfitrião deve continuar sem mestre até uma nova entrada explícita. Conferir no Android e no desktop.
- [ ] Conferir o job `android-room` em execuções independentes. O Chrome do AVD ainda entra e sai pelo link LAN
  anunciado pela sala, usando o modelo anterior de rede virtual do emulador.

## Versão 1.6.0

- [ ] Com a 1.5.1 instalada, o aviso “Atualizar para 1.6.0” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.6.0 em Configurações › Privacidade e atualizações.
- [ ] Conferir na 1.6.0 instalada (Windows, Linux e Android) as seções “Atualização 1.6” acima, a “Conferência das
  correções integradas da 1.6” e a “Sala Android — reconexão e rede virtual no CI”.

## android-room sem Wi-Fi no emulador (depois da 1.6.0)

- [ ] Nos próximos Releases, o job `android-room` não cai mais com `fetch failed` / `other side closed` nem com o
  jogador em “Reconectando…”. A causa das quedas da 1.6: o tráfego do job entra pelo `redir` na rede celular do
  emulador (`eth0`, 10.0.2.15); 30 s depois de o Wi-Fi ficar pronto, o Android rebaixava essa rede e cortava as conexões
  da sala no meio do teste. O job agora desliga o Wi-Fi do emulador antes de abrir o app. Em aparelho de verdade isso
  não acontece: os jogadores entram pelo endereço do Wi-Fi, que é a rede padrão.
- [ ] Se aparecer o aviso “O Android do emulador rebaixou a rede celular…” no resumo do job, a causa voltou.

## Parentes na Wiki (1.7)

- [ ] Num personagem da Wiki, Detalhes do artigo › Relações › Adicionar: o grupo **Família** traz, além de Pais, Filhos,
  Cônjuges e Irmãos, os novos Meio-irmãos, Avós, Netos, Bisavós, Bisnetos, Tios, Sobrinhos, Primos, Sogros, Genros e
  noras, Cunhados, Padrastos e madrastas, Enteados, Pais adotivos, Filhos adotivos, Padrinhos e Afilhados.
- [ ] Escolher **Tios** e outro personagem: a frase diz “X é tio ou tia de Y”; com “Gravar também” marcado, a outra nota
  ganha `sobrinhos:` e mostra **Sobrinhos**. Conferir no Obsidian que as duas notas têm a propriedade como lista de links.
- [ ] Wiki › Relações › Árvore genealógica: tios, padrastos, padrinhos e sogros ficam na linha dos pais; primos, cunhados
  e meio-irmãos na da pessoa; sobrinhos e enteados na dos filhos; avós e netos duas linhas acima e abaixo (sem traço de
  ligação, só a posição).

## Versão 1.7.0

- [ ] Com a 1.6.0 instalada, o aviso “Atualizar para 1.7.0” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.7.0 em Configurações › Privacidade e atualizações.
- [ ] Conferir na 1.7.0 instalada a seção “Parentes na Wiki (1.7)” acima.

## Árvore genealógica com os parentes (1.7.1)

- [ ] Num personagem com `tios` e `primos` (por exemplo Prismeus), Wiki › Relações › Árvore genealógica: um traço
  tracejado azul liga a pessoa a cada parente, com o parentesco escrito numa etiqueta (“tio ou tia”, “primo ou
  prima”). Entre parentes da mesma linha, a curva passa por baixo, sem cruzar as caixas.
- [ ] Se o primo é filho do tio, a linha cheia de filiação liga os dois (o primo fica embaixo do tio).
- [ ] A Lista da árvore tem a coluna “Irmãos e outros parentes” (“Tios: …; Primos: …”), dos dois lados.
- [ ] Tema claro e escuro, e no celular (390 px) sem rolagem para os lados; passar o mouse numa caixa mostra o
  parentesco (“1 geração acima, tio ou tia”).

## Versão 1.7.1

- [ ] Com a 1.7.0 instalada, o aviso “Atualizar para 1.7.1” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.7.1 em Configurações › Privacidade e atualizações.
- [ ] Conferir na 1.7.1 instalada a seção “Árvore genealógica com os parentes (1.7.1)” acima.

## Botão Painel nas Notas

- [ ] Com uma nota aberta nas Notas e a janela larga (mais de 1180 px), o botão **Painel** da barra da nota recolhe e
  abre o painel “Detalhes da nota”, como no artigo da Wiki. Antes ele não fazia nada nessa largura.
- [ ] Com a janela estreita (ou no celular), o mesmo botão abre e fecha a camada com os detalhes; recolher pelo botão
  da barra do painel também fecha a camada.

## Versão 1.7.2

- [ ] Com a 1.7.1 instalada, o aviso “Atualizar para 1.7.2” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.7.2 em Configurações › Privacidade e atualizações.
- [ ] Conferir na 1.7.2 instalada a seção “Botão Painel nas Notas” acima.

## Calendários da Wiki (depois da 1.7.1)

- [ ] Wiki › Calendário com dois ou mais calendários: escolher outro na lista e clicar **Tornar padrão**. Aparece o
  selo “Padrão” e a lista marca “(padrão)”. Sair da Wiki, voltar a Calendário: abre o escolhido, não o Rúnico. No
  Obsidian, a nota inicial da wiki (`Wikis/<wiki>/<wiki>.md`) tem `calendario: "[[Nome do calendário]]"`; se a nota
  não existia, foi criada com o modelo da wiki.
- [ ] Com dois calendários sincronizados, abrir o mês do aniversário de alguém que nasceu no outro: aparece “Nome
  (idade · SIGLA)” no dia certo deste calendário.
- [ ] Sincronizar › **Conferir a sincronização**: a frase “Hoje aqui… é … no …” bate com a conversão; nas luas de mesmo
  nome nos dois calendários, a diferença da lua cheia aparece e **Acertar no …** / **Acertar aqui** reescrevem o
  `cheia_em` (conferir no bloco da nota). Em **Mover a ligação**, +1 dia mostra a prévia (aniversários e “hoje” mudam
  um dia), **Desfazer** volta e **Gravar** muda a `data_no_outro` (ou `data`) da correspondência.
- [ ] Campanha › Painel › Relógio do mundo › ⋯ › **Ajustar data e hora**: com dois calendários na wiki aparece
  **Calendário**. Trocar converte a data (se sincronizados) ou começa no “hoje” do outro com um aviso. Salvar: o cartão
  passa a dizer o outro calendário e a nota da campanha ganha `data_mundo` com a sigla dele. O Início mostra a data da
  campanha no calendário dela.

## android-revisao: link público resolvido sem o cache do runner

- [ ] Nos próximos Releases, o job `android-revisao` não cai mais com `fetch failed` logo depois de “o link público
  leva a chave da sala”. A causa provável: o nome `*.trycloudflare.com` só existe depois que a Cloudflare o publica;
  consultado antes disso, o DNS do runner guardava o “não existe” por até 60 s e as 20 tentativas falhavam na hora. O
  teste agora espera o nome existir em resolvedores públicos (1.1.1.1 e 8.8.8.8) e acessa o link por eles.
- [ ] Se voltar a falhar, o `tunel/resultado.json` do artefato traz `dns` (o que o DNS do runner e o público
  respondiam), `timings.dnsMs` e `retries` (a causa de cada tentativa, como `ENOTFOUND` ou `ETIMEDOUT`).

## Correção: a página rolava inteira no Elenco (depois da 1.7.2)

- [ ] Numa campanha com facções suficientes para ficarem abaixo da dobra, abrir **Elenco → Todos** e rolar rápido para
      cima e para baixo várias vezes: a barra lateral não sobe, não aparece faixa vazia embaixo e só a lista rola.
- [ ] Repetir com a janela maximizada e restaurada, e no celular (a barra de baixo continua no lugar).

## Correção: botões “Usar” dos geradores

- [ ] Em Wiki › Ferramentas, gerar 10 tavernas (ou outro gerador de texto longo): os botões de copiar e **Usar** ficam
      dentro de cada cartão, alinhados na mesma coluna. No celular, eles vão para uma linha abaixo do texto.

## Versão 1.7.3

- [ ] Com a 1.7.2 instalada, o aviso “Atualizar para 1.7.3” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.7.3 em Configurações › Privacidade e atualizações.
- [ ] Conferir na 1.7.3 instalada as seções “Calendários da Wiki”, “Correção: a página rolava inteira no Elenco” e
  “Correção: botões “Usar” dos geradores” acima.

## Smoke do Linux sem travar o Release

- [ ] Nos próximos Releases, o passo “Smoke no app empacotado” do linux termina em poucos minutos. Se o app não fechar,
  o log mostra “Smoke: o app não fechou 15 s depois do resultado; saindo à força.” e o smoke com gravação roda em
  seguida; se ainda assim travar, o passo falha em 5 min com a lista dos processos vivos, em vez de esperar 30 min.

## Desempenho do calendário, das relações e da abertura

- [ ] Em um cofre com muitos artigos, abrir Wiki › Calendário, mudar entre mês e ano, navegar para outro ano e
      selecionar dias. Conferir as marcações de eventos recorrentes e os aniversários em calendários ligados.
- [ ] Em Sincronizar, escolher outro calendário, deslocar a ligação um dia nos dois sentidos e conferir as datas
      da prévia. Gravar e desfazer numa cópia de teste do cofre.
- [ ] Na árvore genealógica, trocar a pessoa do centro, aumentar as gerações e comparar com a aba Lista.
      Conferir relações escritas nos dois lados e referências a personagens de outra wiki.
- [ ] Com um cofre grande no Windows e no Android, comparar com a 1.6.0 a abertura, a busca e as mudanças feitas pelo
      Obsidian. No Android, testar também o cofre aberto pelo seletor do sistema. Conferir a primeira abertura do
      Livro, da Mesa, do Gráfico e das Ferramentas da Wiki após abrir o aplicativo.

## Abertura da Wiki, da Mesa e do Gráfico

- [ ] No Windows, abrir a Wiki com retratos nas prévias e depois abrir os artigos. Conferir os retratos em telas de
      alta densidade. Abrir uma Mesa pela primeira vez, alternar para outra e voltar. Conferir a cena lembrada.
- [ ] Num Android físico com cofre grande, comparar com a 1.6.0 o tempo até o índice aparecer e a primeira abertura do
      Gráfico, com e sem passagem pela lista de Notas. Voltar ao app após editar uma nota em outro aplicativo e
      conferir se a mudança aparece.

## Mapas: voltar à lista de áreas

- [ ] Num mapa da Wiki, abrir Painel › Áreas e escolher uma área, rota ou rótulo. No alto do editor, “Voltar às áreas”
  volta à lista sem rolar até o fim; o que foi digitado fica gravado e a linha da forma fica com o foco. No celular,
  o botão tem altura de toque e a lista aparece sem rolagem para os lados.
- [ ] Com a ferramenta Medir, arrastar de um pino a outro (e de uma área a outra): a régua mede, nenhum pino ou área
  é escolhido e nenhum cartão de pino abre. A distância aparece na ponta da régua e na barra de cima. Tocar em dois
  pontos sem arrastar também mede. No celular, arrastar com o dedo mede em vez de mover o mapa.

## Versão 1.7.4

- [ ] Com a 1.7.3 instalada, o aviso “Atualizar para 1.7.4” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.7.4 em Configurações › Privacidade e atualizações.
- [ ] Conferir na 1.7.4 instalada as seções “Desempenho do calendário, das relações e da abertura”, “Abertura da Wiki,
  da Mesa e do Gráfico” e “Mapas: voltar à lista de áreas” acima.

## Ajustes de 24/11 (Wiki, VTT, Elenco e painéis)

- [ ] Criar uma wiki nova e um artigo em Condições: a categoria aparece com cor, ícone, descrição e a capa desenhada
  (círculo com o ícone). Em “Só categorias” e na página da categoria. Os artigos sem imagem mostram o ícone da
  categoria no lugar da inicial. Nas wikis que já existem (Valknut, Cronos), o que foi escolhido em Personalizar
  continua igual; só os campos vazios ganham o padrão.
- [ ] No ⋯ da Wiki, “Excluir esta wiki…”: a pasta vai para a lixeira do cofre (.trash) e a Wiki abre outra. Testar numa
  wiki de teste.
- [ ] O número ao lado de Wiki, na barra lateral, conta as wikis (4 no cofre do João), não os artigos.
- [ ] Em Notas, a alça de largura da lista fica depois da barra de rolagem (na borda) e continua no lugar ao rolar a
  lista. A linha que aparece ao passar o mouse é fina. O mesmo no painel Detalhes da nota, na barra lateral e nos
  painéis da Wiki, da Agenda e do VTT.
- [ ] O “?” da busca de Notas abre a ajuda inteira, por cima da barra lateral.
- [ ] No VTT, “Mostrar artigo pela sala” com um artigo que tem imagem (Martim Avarik): no navegador do jogador o texto
  vem formatado (títulos, negrito, listas) e a imagem aparece no lugar e no tamanho do artigo. Fechar a apresentação
  e conferir que a imagem deixa de abrir pelo link. Testar também com a sala no Android.
- [ ] No artigo de um local, preencher “Fica em” na ficha (ou criar um local com “Fica em”): o outro local ganha
  “Contém” na hora, e Ferramentas › Conferir relações não lista mais essa relação. Trocar o “Fica em” tira o “Contém”
  do lugar antigo. Com “Gravar também na outra nota” desmarcado no Adicionar, a ficha também grava só de um lado.
- [ ] No Elenco, em Grade, os três tamanhos e a Lista: nos médios e grandes, a imagem num quadrado dentro do cartão com
  o ícone da atitude no canto (aliado, amigável, neutro, desconfiado, hostil); nos pequenos, o quadradinho com o ícone
  no canto e o nome sem quebrar no meio da palavra. Sem o selo “ainda não apareceu”: quem já apareceu tem o cartão
  esverdeado; quem não apareceu, tracejado. Um personagem com `status: morto` (ou `morte_mundo`) fica com o cartão
  escuro e uma caveira ao lado do nome. Os cartões da mesma fileira têm a mesma altura.
- [ ] Botão “Reputação”: escolher um jogador, subir e baixar com alguns NPCs e facções e Gravar. Escolher dois: o − e
  o + mudam os dois, e o número do meio é a média. A nota da campanha ganha a seção “## Reputação” com uma linha por
  par (`- [[Ilsa]] com [[Aldren Vael]]: +2`), que o Obsidian mostra como lista de links. Renomear um NPC atualiza
  a linha.
- [ ] Filtros e exibição › “Reputação de”: com um jogador, o cartão mostra a reputação dele; com dois ou mais, a média
  com uma casa (1,4 pinta um ponto inteiro e 40% do próximo). A etiqueta “Reputação: …” tira o filtro.
- [ ] ⋯ › “Escala da reputação…”: trocar para −6 a +6 dobra os valores marcados; −3 a +9 mostra 3 pontos à esquerda e
  9 à direita. ⋯ › “Importar reputação…”: de outra campanha com os mesmos personagens, importa (com proporção se a
  escala for outra) e oferece Desfazer; sem ninguém em comum, avisa que não há o que importar. Testar o caso do NPC de
  uma campanha que virou jogador noutra.
- [ ] Facções antigas com `(+1)` na nota da campanha continuam mostrando esse valor para quem ainda não tem reputação
  própria com elas.
- [ ] Relógios: o campo de partes não tem mais as setas e só aceita números; uma ameaça aceita até 100 partes (o
  relógio vira uma fatia contínua), um progresso até 24.

## Sala: “Testar link” logo depois de gerar o link público

- [ ] No Android e no desktop, ligar a transmissão, gerar o link público e tocar em “Testar link” no mesmo instante.
  Se o endereço ainda não existir no DNS, o painel diz isso e pede para tentar de novo daqui a um minuto (em vez de
  “O link não respondeu”). Depois de um minuto, “Testar link” mostra “O link responde”.
- [ ] Com a internet do aparelho desligada depois de gerar o link, “Testar link” mostra a mesma mensagem, que termina
  pedindo para conferir a internet deste aparelho.

## Calendário: ciclo da lua com decimais

- [ ] Num calendário com `ciclo: 29.530589` (a Lua real), abrir Calendário › Configurar: o bloco continua com
  29.530589, sem virar 30. Mudar o ciclo de uma lua para um número com vírgula ou ponto e conferir que a fase do dia
  muda de acordo.

## Versão 1.8.0

- [ ] Com a 1.7.4 instalada, o aviso “Atualizar para 1.8.0” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.8.0 em Configurações › Privacidade e atualizações.
- [ ] Conferir na 1.8.0 instalada as seções “Ajustes de 24/11 (Wiki, VTT, Elenco e painéis)”, “Sala: “Testar link”…” e
  “Calendário: ciclo da lua com decimais” acima, em especial a
  reputação numa campanha de verdade e o artigo no VTT com a sala aberta.

## Ajustes de 25/11 (campanha, VTT, Elenco e links automáticos)

- [ ] Campanha › Sessões: abrir uma nota do mestre (pela lista, pelo ⋯ › Abrir, ao criar uma nova e pelo “Abrir a
  nota” da Tela do Mestre) abre dentro da campanha, com a aba Sessões marcada e “Voltar às sessões”; o painel ao lado
  liga a nota a uma sessão e fixa na Tela do Mestre. O diário de um jogador abre do mesmo jeito.
- [ ] Elenco em Grade: Pequenos, Médios e Grandes têm o mesmo cartão (imagem em cima, ícone da atitude no canto);
  na tela cheia cabem 7, 6 e 5 por fileira. No celular, 3, 2 e 2, sem rolagem para os lados.
- [ ] VTT: o botão de porta no menu da esquerda abre a lista de portas, portas secretas e paredes da cena. Clicar no
  nome leva até ela e abre as propriedades; os botões abrem/fecham e trancam; “Trancar todas”, “Destrancar todas” e
  “Fechar todas” valem para as portas comuns.
- [ ] Porta trancada aparece com cadeado para o mestre e para o jogador; o jogador que clica vê “A porta está trancada:
  só o mestre abre.”. Destrancada, o jogador (entrou com o código) abre e fecha clicando no ícone, e a névoa muda para
  todos. Espectador sem código não abre. Portas secretas e paredes não aparecem para os jogadores; portas fora da
  visão também não.
- [ ] Sala › Cena transmitida › “Cena do token de cada jogador”: com os tokens dos jogadores 1 e 2 na cena 1 e o do
  jogador 3 na cena 2, o jogador 3 vê a cena 2 e os outros a cena 1. Levar o token do jogador 3 para a cena 1 (por
  uma região de teleporte, por exemplo) troca a cena só dele. Conferir no desktop e na sala aberta no Android.
- [ ] Notas e Wiki: no painel Links (aba Links do artigo), “Apelidos” no topo; “+ Apelido” acrescenta (Enter), o ×
  tira, e um nome que já é de outra nota é recusado com aviso. No Obsidian, a nota mostra `aliases` nas propriedades.
- [ ] ⋯ da nota › “Criar links automáticos…”: lista nomes e apelidos de outras notas (e notas citadas que ainda não
  existem) que aparecem sem link, agrupados, com só a primeira de cada marcada. “Criar N links” troca no texto
  (Ctrl+Z desfaz no modo Editar); apelido vira `[[Nota|apelido]]`. Código, títulos, links e endereços ficam de fora.
- [ ] Segurar e arrastar um cartão de categoria da Wiki, um item do menu da esquerda ou uma imagem de nota não leva mais
  o endereço interno (`file://…`). Os arrastes de propósito continuam: árvore de notas, abas, tarefas, quadro de
  missões e biblioteca do VTT.

## Versão 1.8.1

- [ ] Com a 1.8.0 instalada, o aviso “Atualizar para 1.8.1” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.8.1 em Configurações › Privacidade e atualizações.
- [ ] Conferir na 1.8.1 instalada a seção “Ajustes de 25/11 (campanha, VTT, Elenco e links automáticos)” acima, em
  especial as portas e a cena por token com a sala aberta e jogadores de verdade.

## Smoke do Linux que não fechava (26/11)

- [ ] Fechar o app várias vezes no Linux (pelo X da janela e por “Sair” na bandeja), com uma nota aberta: nenhuma
  caixa “A JavaScript error occurred in the main process” (`Object has been destroyed`) aparece, e o processo some
  (`pgrep -f runas-codex` não mostra nada depois de alguns segundos). O mesmo no Windows.
- [ ] Nos próximos Releases, o passo “Smoke no app empacotado” do job `linux` termina em cerca de 2 min, sem
  “não terminou em 5 min”. Se uma exceção aparecer no fechamento, o log mostra “Smoke: exceção não tratada no processo
  principal” com a pilha, e o smoke falha na hora em vez de travar.

## Atualização 1.9 — A: menu da direita da mesa

- [ ] Na mesa, o trilho da direita tem oito abas: Cenas, Biblioteca, **Portas e paredes**, **Áreas**, **Luz e névoa**,
  Áudio, Notas e Sala. O botão “Lista de portas e paredes” saiu do menu da esquerda.
- [ ] Portas e paredes: a mesma lista de antes (trancar, destrancar e fechar todas; abrir e trancar cada porta).
  Tocar numa linha leva o mapa até o objeto e abre os campos dele embaixo da linha; tocar de novo fecha.
- [ ] Áreas: lista as áreas com o que cada uma faz; o olho mostra ou esconde dos jogadores, o botão de energia ativa ou
  desativa. Tocar numa linha abre os campos ali mesmo (não abre as propriedades por cima do painel).
- [ ] Luz e névoa: névoa de guerra, escuridão, luz do dia, “Lembrar as áreas exploradas” e “Redefinir áreas
  exploradas” saíram da configuração da cena e estão aqui; embaixo, a lista de luzes (acender e apagar, campos na linha).
  Ctrl+Z desfaz uma mudança da névoa.
- [ ] A ferramenta “Regiões” agora se chama **Áreas** (atalho G continua); áreas novas nascem com o nome “Área”.
- [ ] Trocar de cena com o painel aberto não fecha o painel (computador e celular).
- [ ] Celular (320 px): a fileira de abas rola para o lado dentro dela mesma; a tela não rola para os lados.

## Atualização 1.9 — B: selecionar e redimensionar paredes e áreas

- [ ] Com a aba **Portas e paredes** aberta, “Selecionar e mover” arrasta uma parede ou porta inteira (encaixa em meias
  células; Alt solta), seleciona várias com uma caixa (só paredes e portas, nunca tokens) ou com Shift, e Shift + setas
  empurra a seleção uma célula. Clicar no ícone da porta continua abrindo e fechando.
- [ ] O mesmo com a aba **Áreas** (as áreas) e **Luz e névoa** (as luzes).
- [ ] “Selecionar todas” em cada aba e Ctrl+A no mapa selecionam todos os objetos da aba aberta (sem aba, Ctrl+A pega
  os tokens, imagens, desenhos e notas).
- [ ] A seleção ganha uma caixa com quatro alças: arrastar um canto estica as paredes e áreas juntas a partir do canto
  oposto, encaixando na grade (Alt solta; Shift mantém a proporção). Luzes só mudam de lugar. Um Ctrl+Z volta tudo.
- [ ] Com a aba fechada, nada muda: Selecionar e mover não pega paredes, áreas nem luzes.
- [ ] Celular: as alças dos cantos respondem ao toque.

## Atualização 1.9 — C: névoa por área

- [ ] Luz e névoa › **Nova área de névoa** cria uma área “Névoa” (sempre à vista) no meio da tela e abre os campos; a
  lista “Névoa por área” mostra o que cada uma muda. Com a aba aberta, a área se move e se redimensiona pelo mapa.
- [ ] Névoa de guerra desligada na área: com “Ver como os jogadores” e na página do jogador, a área aparece mesmo sem
  aliado vendo, e os tokens dentro dela também. Ligada numa cena sem névoa: só a área fica coberta.
- [ ] Luz do dia desligada na área (cena com dia): o aliado só vê ali com luz ou alcance no escuro. Ligada (cena sem
  dia): a linha de visão dentro da área fica iluminada.
- [ ] Escuridão própria: a área fica mais clara ou mais escura que o resto, para o mestre e os jogadores.
- [ ] Lembrar exploração desligada na área: ao sair, a área volta a ficar coberta; ligada numa cena sem exploração,
  só ela lembra.
- [ ] **Revelar agora** e **Cobrir de novo** (com exploração ligada) mudam o que os jogadores veem na hora.
- [ ] Com 20 áreas de névoa na cena, mover tokens continua fluido (computador e celular).

## Atualização 1.9 — D: câmera do jogador

- [ ] Sala aberta, um token “Jogador” controlado pelo Jogador 1: ao entrar com o código, a câmera começa centrada no
  token, mostrando uns 8 quadros (token de 1 quadro) ou uns 16 (token Grande). Trocar de cena (cena do token) faz o mesmo.
- [ ] Com dois tokens do mesmo jogador: a câmera fica no último que ele escolheu (tocar no token); sem escolha, no
  último que se moveu.
- [ ] Botão **Seguir meu token** (alvo) na barra do jogador: ligado, a câmera acompanha o token quando ele anda
  (inclusive quando o mestre o move); arrastar o mapa solta e avisa. A escolha fica salva no aparelho.
- [ ] Painel Sala › Câmera dos jogadores › “Câmera sempre no token”: o jogador com token não arrasta mais o mapa, o
  botão do alvo fica preso (tocar avisa que o mestre prendeu) e afastar para no “Afastamento máximo” escolhido. Tokens
  mais longe (inimigos revelados) continuam aparecendo. Desligar devolve a câmera livre.
- [ ] Com a trava ligada, “Puxar a câmera para o ponto do mestre” não move quem tem token na cena; quem assiste sem
  token é puxado.
- [ ] Girar o celular ou mudar o tamanho da janela com a câmera presa: o token continua no meio.
- [ ] Mestre remoto pelo celular: a seção “Câmera dos jogadores” funciona igual.

## Atualização 1.9 — F: régua do mestre para todos

- [ ] Com a sala aberta, medir com a ferramenta Régua: jogadores e espectadores veem a régua (dourada, com a medida) e
  ela continua na tela deles depois de soltar, até a próxima medida ou a troca de ferramenta.
- [ ] Ferramenta Régua › botão de pessoas (“Todos veem a régua” / “Régua só para você”) e painel Sala › “Mostrar a minha
  régua a jogadores e espectadores”: os dois mudam juntos; desligado, a régua some da tela dos jogadores na hora e as
  próximas medidas ficam só na tela do mestre.

## Atualização 1.9 — E: configurações da sala

- [ ] Ligar a sala com 4 jogadores, cena do token, áudio desligado e câmera presa; desligar; fechar e abrir a mesa (e o
  app): o painel Sala já mostra 4 jogadores e, ao ligar, a sala volta com as mesmas opções.
- [ ] Uma mesa nova começa com as últimas configurações usadas neste aparelho.
- [ ] Configuração da sala › Salvar como… “Mega dungeon”; mudar as opções; escolher “Mega dungeon” na lista: as opções
  voltam (com a sala desligada, valem ao ligar). Excluir tira a predefinição só deste aparelho.
- [ ] Exportar gera `Sala — <nome>.json`; Importar esse arquivo em outro aparelho ou mesa aplica e cria a predefinição.
  Um `.json` qualquer é recusado com aviso.
- [ ] Depois de uma sessão com link público, a sala desligada lembra disso, mas o link só abre com nova confirmação.
- [ ] O arquivo `outros.json` da mesa ganha o documento `sala`; nenhum `.md` novo aparece no cofre.

## Atualização 1.9 — G: sem telemetria e Enviar relatório

- [ ] O selo “Offline · cofre local” sumiu do menu lateral (computador, recolhido e tablet) e do “Mais” do celular.
- [ ] Configurações › Privacidade e atualizações: sem a linha “Telemetria”; com “Relatório de problema · Enviar
  relatório…”. A Ajuda mostra “Enviar relatório…” no topo do índice e o tópico Privacidade explica o relatório.
- [ ] Enviar relatório: a janela mostra versão, sistema, tela e erros desta sessão; escrever em “O que aconteceu?”
  atualiza o texto; editar o texto mantém a edição. Nenhum caminho com o seu nome de usuário ou a pasta do cofre aparece.
- [ ] “Enviar pelo GitHub” abre o navegador do sistema (no computador e no Android) na página de novo problema,
  já preenchida; nada é enviado sem você clicar em “Submit new issue” lá.
- [ ] Copiar e Salvar como arquivo (`relatorio-runas-codex.md`) funcionam.
- [ ] Quando um erro acontece, aparece o aviso “Algo deu errado no app.” com o botão “Enviar relatório”.

## Versão 1.9.0

- [ ] Com a 1.8.1 instalada, o aviso “Atualizar para 1.9.0” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.9.0 em Configurações › Privacidade e atualizações.
- [ ] Conferir na 1.9.0 instalada as seções “Atualização 1.9” acima (A a G), em especial a câmera travada,
  a régua para todos e a configuração lembrada da sala com a sala aberta e jogadores de verdade (desktop e Android).

## Revisão da 1.9 (27/11)

- [ ] Ctrl+A ou arrastar o mouse não seleciona menus e títulos; campos, editor e texto das notas, artigos, livros e
  Ajuda continuam selecionáveis (PR #227).
- [ ] Enviar relatório com uma nota aberta: “Onde” mostra só o módulo (`/notas`, `/wiki`…), sem o caminho da nota; um
  erro que cite uma nota mostra `<nota>.md` no lugar do nome, no texto e no título do GitHub.
- [ ] Redimensionar a janela não faz aparecer “Algo deu errado no app.” (o aviso do ResizeObserver não conta mais).
- [ ] Aba Luz e névoa aberta: clicar no mapa numa área sem névoa própria abre as propriedades dela no trilho (com
  “Voltar a Luz e névoa”); “Selecionar todas” das luzes pega só as luzes; Ctrl+A pega as luzes e as áreas de névoa.
- [ ] Com uma aba da cena aberta, uma imagem sozinha selecionada mostra só as alças dela (tamanho e giro), sem a caixa
  do grupo por cima.
- [ ] Página do jogador: arrastar a borda da janela para redimensionar continua fluido com névoa na cena, e a câmera
  presa ao token volta a centralizar nele.
- [ ] Sala: o aviso “Na última sessão desta mesa você usou o link público” some depois de uma sessão sem o link.
- [ ] Trocar de cena com o painel da direita aberto: no computador ele continua aberto; no celular (e no tablet em pé)
  ele fecha para mostrar a cena nova (decisão de 27/11; vale no lugar do item “computador e celular” da seção A).

## Logo em recorte

As capturas de como ficou (ícones do sistema, barra lateral nas paletas e o celular em 320 px) estão em
`docs/imagens/logo-recorte/`.

- [ ] Barra lateral: a logo (a pedra com a runa ᚱ vazada) aparece na cor de destaque da paleta (Órbita lavanda,
  Floresta verde, Brasa laranja, Runa ciano), nos temas escuro e claro. Recolhida e no tablet, fica com 32 px, inteira.
- [ ] Estados vazios (por exemplo, Campanha › Sessões sem sessão) mostram a mesma logo, na cor de destaque.
- [ ] Desktop instalado (Linux e Windows): o ícone do instalador, do menu de aplicativos e da barra de tarefas é o
  ladrilho escuro com a pedra ciano. Com “Continuar na bandeja ao fechar a janela” ligado, a bandeja mostra a versão
  pequena (sem a rachadura), nítida.
- [ ] Android: o ícone da tela inicial mostra a pedra inteira em qualquer formato do launcher (redondo, quadrado,
  gota); a abertura mostra a pedra no fundo escuro; o lembrete da Agenda mostra a silhueta da pedra com a runa vazada
  na barra de status.
- [ ] Navegador (`npm run dev`): o favicon da aba é a logo pequena, ciano com o sistema no tema escuro e petróleo no claro.

## Ajustes de 28/11 (Ignorar Escuridão e andar com WASD)

- [ ] Mesa › token › Visão e luz: marcar “Ignorar Escuridão” num token Jogador ou Aliado numa cena com névoa, escuridão
  alta e sem luz. Na página do jogador, a sala do token aparece inteira e sem escuridão, com os tokens que estão nela;
  o outro lado de uma parede ou porta fechada continua coberto pela névoa. Desmarcado, volta a ver só o que tem luz
  (ou o alcance de “Enxerga no escuro”).
- [ ] Página do jogador com assento e token: com “Seguir meu token” desligado, WASD e as setas movem a câmera, como
  antes. Ligado (ou com a câmera presa pelo mestre em Sala), as mesmas teclas andam com o token uma célula por toque;
  segurando, anda uma célula a cada fração de segundo e a câmera vai junto. Contra uma parede, porta fechada ou a
  borda, o token para e aparece o motivo. Com “Jogadores movem tokens” desligado, as teclas avisam e não andam.

## Versão 1.9.1

- [ ] Com a 1.9.0 instalada, o aviso “Atualizar para 1.9.1” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.9.1 em Configurações › Privacidade e atualizações.
- [ ] Conferir na 1.9.1 instalada a seção “Ajustes de 28/11 (Ignorar Escuridão e andar com WASD)” acima, com a sala
  aberta e jogadores de verdade (desktop e Android).

## Sincronização 1.10 — telas (PR E)

Dá para conferir já no navegador (`npm run dev`): lá a rede é de mentira e um “Desktop de exemplo” faz o papel do
outro aparelho. Os aparelhos de verdade entram quando chegarem os PRs C (desktop) e D (Android).

- [ ] Configurações: não há mais “Sala do VTT” nem “Ajuda e exemplos” (as duas têm item no menu principal);
  o endereço antigo `#/config/ajuda` ainda leva à Ajuda. A busca acha “Sincronização”.
- [ ] Configurações › Sincronização › “Adicionar aparelho”: aparecem o QR e, em “Na mesma rede”, o Desktop de exemplo.
  “Parear” mostra o mesmo código de 6 dígitos para conferir; “Os números são iguais” termina em “Pareado com…”.
- [ ] “Ver a prévia”: os quatro blocos (chegam, vão, iguais, diferentes) com as contas certas e “arquivo” no singular
  quando é um só. “Fazer o backup e sincronizar” cria o backup em Configurações › Backups e a nota do Desktop de
  exemplo aparece em Notas.
- [ ] Linha de estado: no fim da barra lateral (só o ícone com a barra recolhida) e no topo do “Mais” no celular
  (375 e 320 px). Antes da primeira rodada fica dourada, “Falta a primeira rodada”, com um ponto no botão “Mais”;
  depois, “Sincronizado · agora · Desktop de exemplo”. Tocar nela abre Configurações › Sincronização.
- [ ] “Esquecer” pede confirmação e tira o aparelho da lista; a linha de estado some quando não sobra nenhum par.

## Sincronização 1.10 — conflitos, pausa e mesa aberta (PR F)

No navegador, `npm run dev` com `?sincronizacao-exemplo` no endereço: o Desktop de exemplo traz outra versão de
“Notas/Caderno.md”, apaga 63 notas depois da primeira rodada e muda uma cena de cada mesa criada.

- [ ] Parear e fazer a primeira rodada: aparece “Duas versões de “Caderno””, com “a do aparelho Desktop de exemplo, de
  01/10 às 09:00” no fuso de Brasília (o nome do arquivo diz 120000, em UTC). “Revisar” mostra o caminho da cópia e a
  nota sobre a hora em UTC.
- [ ] Logo depois a sincronização pausa: “Ela mandaria 63 arquivos para a lixeira, quase todos de Wikis/Reinos”, no
  topo e em Configurações › Sincronização. “Ver a lista” mostra os 63 em ordem (Reino 2 antes de Reino 10).
  “Manter os arquivos” tira a pausa e as notas ficam; recarregando e repetindo, “Mandar para a lixeira” põe as 63 na
  `.trash`.
- [ ] Criar uma mesa no VTT e ficar nela: a linha de estado diz “Mesa aberta · “X” recebe ao fechar”; ao sair, a cena
  do Desktop chega. Com a sala ligada e a pessoa em Configurações: o aviso da mesa aparece e nada chega; desligando a
  sala, chega em menos de um segundo.
- [ ] Celular a 320 px: os avisos de conflito e de pausa e a janela da lista cabem sem rolar para o lado.
- [ ] Três aparelhos de verdade (Linux, Windows e Android, depois dos PRs C e D): a mesma nota editada em dois com a
  rede desligada vira cópia com o nome do outro aparelho e a hora certa no fuso local.
- [ ] Apagar uma pasta com mais de 50 notas num aparelho: o outro pausa e mostra a lista. “Manter os arquivos” devolve
  as notas ao primeiro na rodada seguinte; “Mandar para a lixeira” as põe na `.trash` do segundo.
- [ ] Desktop e Android, mesa aberta na tela e com a sala ligada, outro aparelho muda uma cena dela: a mesa aberta não
  muda; ao sair com a sala desligada, a cena nova aparece ao reabrir.
- [ ] Desktop: com a janela de jogador aberta (também a de “Entrar Sala”) e algo chegando para a mesa, sair dela fecha a
  janela de jogador junto. Ver se isso atrapalha o jogo.

## Sincronização 1.10 — casca do Android (U127)

O emulador do CI (job `android-vault`, `mobile/tests/sync-shell.cdp.mjs`) já confere o TLS 1.3 mútuo com a chave do
AndroidKeyStore, o download retomado e publicado, as mesas na lixeira, o servidor com Range, o serviço em primeiro
plano e o link `runas://parear`, contra um par em Node. Falta em aparelhos de verdade, com as telas do PR E:

- [ ] Celular Android 10+ e desktop na mesma rede Wi-Fi: com Configurações › Sincronização aberta, cada um aparece na
  lista da rede do outro em até 30 s (farol UDP na 30211).
- [ ] QR “Adicionar aparelho” do desktop lido pela câmera do sistema no Android: abre o Runas-Codex direto no
  pareamento, com o app já aberto, em segundo plano e fechado (o link espera o cofre abrir).
- [ ] Rodada com o app na tela: aparece a notificação “Sincronizando o cofre” e ela some uns 10 s depois do fim.
  Trocar de app no meio da rodada: ela vai até o fim. Fechar o app pela lista de recentes: a notificação some.
- [ ] Android 14 e 15: a notificação aparece sem erro (serviço do tipo `dataSync`); a primeira rodada de um cofre
  grande termina.
- [ ] Cofre escolhido pelo SAF (sem acesso a todos os arquivos): baixar uma nota, apagar uma nota e perder um conflito
  numa mesa (`.runas/mesas/…`) funcionam; a versão que perdeu aparece na Lixeira.
- [ ] Cofre de 5 mil notas: a primeira rodada calcula o SHA-256 sem travar a interface. Desligar o Wi-Fi no meio de um
  anexo grande e religar: a rodada seguinte retoma o anexo de onde parou.
- [ ] Android 9 ou mais antigo: a sincronização avisa “A sincronização precisa do Android 10 ou mais novo (TLS 1.3).”
  e o resto do app segue igual.
- [ ] Pela VPN (Tailscale ou WireGuard), com os dois aparelhos fora da mesma rede Wi-Fi: com o par feito pelo QR, a
  rodada conecta pelo endereço da VPN.
- [ ] Reinstalar o app (ou limpar os dados) muda o id do aparelho: o desktop pede para parear de novo.

## Atualização 1.10 — C: sincronização no desktop

Depende das telas (PR E). O que segue precisa de dois computadores (o notebook Linux e o desktop Windows) com a mesma
versão instalada, na mesma rede.

- [ ] Windows: na primeira vez que a sincronização liga (Configurações › Sincronização › Adicionar aparelho), o
  firewall pergunta. Permitir em rede privada; depois disso o notebook acha o desktop na lista da rede.
- [ ] Parear pela lista da rede: o código de 6 dígitos é o mesmo nas duas telas; a primeira rodada traz as notas, os
  anexos e as mesas para os dois lados, e as preferências do Obsidian (`.obsidian`) não viajam.
- [ ] Link do QR: no Linux, abrir um link `runas://parear?…` (por exemplo, colado no navegador) abre o app instalado,
  já em Configurações › Sincronização, pareando como convidado; com o app já aberto, a janela vem para a frente. O
  mesmo no Windows.
- [ ] Bandeja: com “Continuar na bandeja ao fechar a janela” ligado, fechar a janela no desktop e editar uma nota no
  notebook. Em poucos segundos a edição chega ao desktop (abrir a janela para conferir), sem esperar minutos.
- [ ] Anexo grande (uns 200 MB): desligar o Wi-Fi no meio da cópia e ligar de novo. A rodada seguinte continua de onde
  parou (o pedaço fica em `~/.config/runas-codex/sincronizacao/parciais` ou `%APPDATA%\runas-codex\sincronizacao\parciais`)
  e o arquivo chega inteiro.
- [ ] Trocar de cofre em Configurações › Cofre com um par por perto: nada do cofre novo aparece no par, e nada do par
  cai no cofre novo (outro cofre só sincroniza depois de parear de novo com ele).
- [ ] Cofre em somente leitura: a rodada não grava e mostra “Cofre em somente leitura”.
- [ ] Pela VPN (Tailscale ligado nos dois e a opção da VPN ligada nos dois): com um aparelho fora da rede de casa, o
  link do QR leva também o endereço 100.x do Tailscale e o pareamento passa por ele; depois, “Sincronizar agora”
  alcança o outro. (Pelo Tailscale o farol não passa: o par é achado pelo endereço lembrado do pareamento.)

## Atualização 1.10 — G: endereço digitado e “Testar conexão”

Precisa do notebook Linux, do desktop Windows e do celular Android com a mesma versão instalada; os itens da VPN
precisam do Tailscale nos aparelhos.

- [ ] Pela VPN, com o celular fora do Wi-Fi de casa (dados móveis) e “Aceitar a VPN pessoal” ligada nos dois: no
  celular, “Adicionar aparelho” › “Pelo endereço” com o 100.x que o notebook mostra. O código é o mesmo nas duas
  telas; depois de parear, o endereço aparece como “digitado” nas opções do notebook e “Sincronizar agora” alcança.
- [ ] O mesmo digitando o nome do MagicDNS (`notebook.<rede>.ts.net`). Com a opção da VPN desligada no celular, a tela
  diz para ligá-la; desligada só no notebook, diz para ligar “Aceitar a VPN pessoal” no notebook.
- [ ] Firewall do Windows bloqueando o Runas-Codex: no notebook, “Testar conexão” do desktop diz “não respondeu. Pode
  ser um firewall bloqueando a porta 30210 em …”. Depois de permitir em rede privada, diz “Conectou”.
- [ ] Desktop com o app fechado: “Testar conexão” diz “recusou a conexão: nada escuta nessa porta”. Desktop desligado
  ou fora da rede: “não respondeu” ou “está fora do alcance desta rede” (depende do sistema).
- [ ] Nomes `.local` (mDNS): `desktop.local` digitado no notebook (Avahi) e no Windows acha o aparelho; no Android,
  onde o `.local` depende da versão, a tela diz “Não achei” quando não resolve, e o IP funciona.
- [ ] Android: “Testar conexão” e “Pelo endereço” a partir do celular (a sonda e o nome passam pelo plugin), com os
  três casos acima (conectou, recusou, não respondeu). Este plugin só foi compilado pelo CI.
- [ ] Outro aparelho no IP lembrado (por exemplo, o roteador deu o IP do desktop para o celular): “Testar conexão”
  diz que o certificado é de outro aparelho, e nada é sincronizado com ele.

## Atualização 1.10 — H: testes de ponta a ponta da sincronização

O CI agora roda dois desktops de verdade na mesma máquina (Linux e Windows), o app no emulador contra um desktop
(cofre em acesso direto e pelo SAF) e o orçamento com 10 mil notas, tudo pelo loopback. O que segue fica de fora porque
precisa de rede de verdade, de aparelhos físicos ou de olhos na tela.

- [ ] Link do QR no aparelho convidado: abrir o `runas://parear?…` (câmera no Android, link colado no desktop) com o
  app em outra tela. A janela “Adicionar aparelho” abre sozinha em Configurações › Sincronização e mostra o mesmo
  código de 6 dígitos do outro aparelho, com “Os números são iguais”. Antes desta versão o código só aparecia no
  anfitrião.
- [ ] Notebook Linux e desktop Windows na mesma rede Wi-Fi, sem VPN: o roteiro do CI à mão (parear, primeira rodada,
  editar, renomear e apagar dos dois lados, um conflito, apagar umas 60 notas de uma vez). A exclusão em massa pausa no
  outro com a lista, “Manter os arquivos” devolve as notas e “Mandar para a lixeira” as põe na `.trash`.
- [ ] Celular Android de verdade com o desktop, pela rede Wi-Fi (o CI passa pelo adb): pareamento pelo QR, primeira
  rodada nos dois sentidos e uma edição de cada lado chegando sozinha, com o cofre em acesso direto e com o cofre
  escolhido pelo SAF.
- [ ] Cofre de 10 mil notas num computador mais fraco que o runner do CI: a primeira rodada termina, a interface não
  trava durante a varredura e a rodada sem mudanças é quase instantânea. Anotar os tempos ao lado dos de
  `desktop/benchmarks/sincronizacao-orcamento.json`.
- [ ] Fechar o app num aparelho e abrir de novo: o outro volta a mostrá-lo como disponível e a próxima edição
  atravessa. Se ficar o aviso “… não respondeu” até a próxima mudança, anotar quanto tempo durou (o farol do mesmo
  endereço não pede uma rodada nova por 3 min).

## Versão 1.10.0

- [ ] Com a 1.9.1 instalada, o aviso “Atualizar para 1.10.0” aparece na barra lateral (ou pelo botão “Verificar
  atualizações”), e a atualização termina com a 1.10.0 em Configurações › Privacidade e atualizações. No Android,
  o APK novo instala por cima do antigo e o cofre continua aberto.
- [ ] Configurações sem as seções “Sala do VTT” e “Ajuda e exemplos”; Ajuda › “Sincronizar aparelhos” abre e os
  nomes dos botões citados batem com a tela.
- [ ] Conferir na 1.10.0 instalada, nos aparelhos de verdade, as seções “Sincronização 1.10” e “Atualização 1.10” acima
  (telas, conflitos e pausa, Android, desktop, endereço digitado e “Testar conexão”, e o roteiro do H à mão).

## 1.10.1 — atualização com a API do GitHub no limite

- [ ] Numa rede em que `curl -s https://api.github.com/rate_limit` mostra `"remaining": 0` no `core` (ou depois de
  esgotar com umas 60 consultas): Configurações › Privacidade e atualizações › **Verificar** no desktop (Linux e
  Windows) mostra a versão nova em vez de “O GitHub limitou as consultas”, e **Baixar e instalar** termina.
- [ ] O mesmo no Android: a versão nova aparece, o APK baixa, a soma confere e o instalador do Android abre.
- [ ] Com a API respondendo normalmente, nada muda: a versão nova aparece e instala como antes.

## 1.10.1 — Configurações rápidas

- [ ] No seu cofre, no desktop: trocar entre as seções das Configurações (principalmente **Obsidian e anexos** e
  **Aparência**) responde na hora, sem a espera de alguns segundos da 1.10.0.
- [ ] O mesmo no celular Android.
- [ ] Obsidian e anexos › Imagens do cofre › **Reunir imagens existentes**: o número entre parênteses bate com as
  imagens fora de `Anexos/Imagens`, a lista aparece ao abrir e **Mover** reúne as imagens com os links atualizados
  (num cofre de teste ou com backup).
- [ ] Conflitos de sincronização: as cópias cujo original sumiu continuam marcadas como tal.

## 1.11.0 — sincronização mais leve

- [ ] Configurações › Privacidade e atualizações › **Enviar relatório…** com a sincronização ligada e pareada: o texto
  traz “Sincronização: últimas varreduras” com a hora, o tipo (cofre inteiro ou arquivos gravados), quantos arquivos
  e quantos ms cada uma levou, sem nome de arquivo. Mande um desses do PC e um do celular depois de uns minutos de uso.
- [ ] Com o PC e o celular pareados e “Sincronizar sozinho” ligado, digitar alguns minutos numa nota grande do seu
  cofre: a digitação não trava a cada pausa como na 1.10, e o texto chega ao outro aparelho uns 3 s depois de parar.
- [ ] Mudar uma nota pelo Obsidian (ou outro app de arquivos) com o Runas-Codex aberto: a mudança chega ao outro
  aparelho. No celular, mudar um arquivo com o app em segundo plano e voltar ao app: chega também.
- [ ] Renomear uma pasta com várias notas e mandar outra para a lixeira: no outro aparelho a pasta aparece com o nome
  novo e a nota vai para a `.trash`.
- [ ] Editar uma mesa do VTT, sair dela (sala desligada) e conferir que a mudança chega ao outro aparelho (até 10 min
  no pior caso, pela varredura de garantia).
- [ ] Fechar o app logo depois de editar e abrir de novo: a rodada seguinte leva a edição ao outro aparelho, sem
  conflito nem cópia a mais.
- [ ] No celular Android com o cofre grande: com o PC pareado, abrir o app, editar notas dos dois lados e conferir que
  tudo chega como antes; no relatório de problema do celular, as varreduras depois da primeira levam bem menos tempo
  que a primeira (a ponte leva só o que mudou).
- [ ] Trocar de cofre no celular com a sincronização ligada e voltar: nada do primeiro cofre aparece no segundo e a
  rodada seguinte não acusa exclusões.

## Versão 1.10.1

- [ ] Atualizar da 1.10.0 para a 1.10.1 no desktop (Linux e Windows) e no Android, pelo aviso da barra lateral ou por
  **Verificar atualizações**; Configurações mostra 1.10.1 depois de reiniciar.
- [ ] Conferir na 1.10.1 instalada as seções “1.10.1 — atualização com a API do GitHub no limite” e “1.10.1 —
  Configurações rápidas” acima, e o relatório com as varreduras de “1.11.0 — sincronização mais leve” (entrou na 1.10.1).
- [ ] Um diagrama Mermaid numa nota continua aparecendo igual (DOMPurify 3.5.1).

## 1.11.0 — conflitos em lote

- [ ] No seu cofre com as centenas de cópias (de preferência numa cópia do cofre ou depois de um backup), abrir
  Configurações › Conflitos de sincronização: o bloco **Resolver em lote** aparece no topo, termina de comparar em
  poucos segundos e as contagens por tipo somam o total de cópias.
- [ ] **Ver a lista**: abrir umas cinco notas de tipos diferentes com **Comparar** e conferir se o tipo bate com o
  que aparece (iguais pelo fim de linha, uma contém a outra, trechos diferentes, mesmo trecho). Os filtros por pasta,
  por aparelho e “só os que precisam de você” mudam a contagem “N de M arquivos”.
- [ ] **Aplicar as sugestões**: a barra de progresso anda, o app continua respondendo durante o lote e, no fim, só
  sobram os que precisam de você. Conferir duas notas do tipo “trechos diferentes”: as linhas dos dois lados estão
  lá, sem repetir. As cópias estão em `.trash`.
- [ ] **Desfazer o lote**: as cópias voltam da lixeira e as notas mudadas voltam ao texto de antes (a contagem volta
  ao número de antes).
- [ ] Marcar só “Os dois mudaram o mesmo trecho” e usar **Mesclar todos**: cada nota ganha um aviso
  `> [!conflito]` com os dois trechos e o nome do aparelho; no Obsidian, o aviso aparece como callout. Desfazer.
- [ ] **Usar a mais recente, mesclando** nos mesmos: fica o trecho da versão mais nova, sem aviso. Desfazer.
- [ ] **Ficar com a mais nova** e **Ficar com as cópias** com uma imagem em conflito: a imagem que fica é a
  esperada e a outra está em `.trash`. Desfazer põe as duas de volta.
- [ ] No celular Android (320–375 px): o bloco cabe sem rolar para os lados e os botões são fáceis de tocar.
- [ ] Depois do lote, a sincronização manda as mudanças para o outro aparelho e não cria cópias novas.

## 1.11.0 — conflitos que se resolvem sozinhos

Faça num cofre de teste ou com backup, com o PC (desktop) e um segundo desktop pareados. O celular ainda não junta
sozinho: no Android, os conflitos continuam virando cópia como antes.

- [ ] Primeira sincronização de dois cofres que já tinham as mesmas notas, uma delas salva no Windows (CRLF) e a outra
  no Linux (LF): nenhuma cópia `.sync-conflict-…` aparece por causa só do fim de linha.
- [ ] Depois de uma rodada completa, desligar a rede de um dos dois. Editar o começo de uma nota num aparelho e o fim
  da mesma nota no outro; religar e esperar a rodada: a nota fica com as duas edições nos dois aparelhos, sem cópia de
  conflito (a cópia passageira vai para a `.trash`).
- [ ] O mesmo, mas mudando a mesma linha dos dois lados: aparece a cópia de conflito, como na 1.10, e Configurações ›
  Conflitos de sincronização mostra as duas versões.
- [ ] Repetir a edição em trechos diferentes mais uma vez com a mesma nota: continua juntando (a base acompanha a
  última versão que os dois aparelhos tinham).
- [ ] As bases ficam fora do cofre, junto com o índice da sincronização (`sincronizacao/cofres/…/base-00.json` …
  `base-3f.json` na pasta de dados do app): nada novo aparece no cofre nem no Obsidian.

## Versão 1.11.0

- [ ] Atualizar da 1.10.1 para a 1.11.0 no desktop (Linux e Windows) e no Android, pelo aviso da barra lateral ou por
  **Verificar atualizações**; Configurações mostra 1.11.0 depois de reiniciar.
- [ ] Na 1.11.0 instalada, conferir as seções “1.11.0 — sincronização mais leve”, “1.11.0 — conflitos em lote” e
  “1.11.0 — conflitos que se resolvem sozinhos” acima, com os aparelhos pareados já na 1.11.0.
- [ ] Os aparelhos que estavam pareados na 1.10.1 continuam pareados depois de atualizar e a primeira rodada não cria
  cópias novas.

## 1.11.1 — pausa da exclusão em massa

- [ ] No celular, com a sincronização pausada por exclusão em massa vinda do PC, tocar **Mandar para a lixeira**: os
  arquivos da lista vão para a `.trash` e o aviso some. Se o PC não responder, aparece o erro da rodada (por exemplo
  “JOAONOTE não respondeu…”), não “apagou mais coisa”, e a lista continua para tentar de novo.
- [ ] O mesmo com **Manter os arquivos**: o aviso some e, na rodada seguinte, os arquivos voltam ao PC.
- [ ] Tocar um dos dois enquanto uma rodada automática está andando: o botão espera essa rodada e a que leva a sua
  escolha, e só então avisa o resultado.

## 1.11.1 — backup com imagens e anexos

- [ ] Configurações › Backups no computador: ligar **Incluir imagens e anexos**, tocar **Fazer agora** e abrir o ZIP
  mais novo em **Abrir pasta**: estão as notas e as imagens de `Anexos/` (abrem iguais), e nada de `.trash`. O título
  da linha muda para “Backup das notas e dos anexos”.
- [ ] Reiniciar o app: a opção continua ligada e o backup agendado também leva os anexos.
- [ ] No celular: a mesma caixa aparece em Configurações › Backups; ligada, **Fazer agora** gera um ZIP maior (o
  aviso diz onde ele fica). Num cofre grande (centenas de MB), o app continua respondendo enquanto o backup sai.
- [ ] Desligar a caixa: o próximo backup volta a ter só o texto.

## 1.11.1 — a pausa segura só as exclusões

- [ ] Com o PC e o celular pareados, apagar no PC mais de 50 arquivos de uma vez e, logo depois, editar outra nota no
  PC: o celular mostra o aviso “JOAONOTE apagou muita coisa de uma vez” com a lista, e a nota editada chega ao celular
  mesmo antes de você responder. Nada da lista sai do celular até a resposta.
- [ ] Responder **Mandar para a lixeira**: os arquivos vão para a `.trash` do celular e, depois de uma volta, os dois
  cofres têm os mesmos arquivos (dá para conferir com um ZIP de cada lado).
- [ ] O celular que ficou para trás na 1.11.0 (pausa das 77 exclusões): depois de atualizar, as notas novas e
  editadas no PC chegam ao celular já na primeira rodada, mesmo antes de responder à pausa.

## Versão 1.11.1

- [ ] Atualizar da 1.11.0 para a 1.11.1 no desktop (Linux e Windows) e no Android, pelo aviso da barra lateral ou por
  **Verificar atualizações**; Configurações mostra 1.11.1 depois de reiniciar.
- [ ] No celular que estava com a pausa das 77 exclusões vindas de JOAONOTE: **Mandar para a lixeira** resolve (ou
  mostra o erro de verdade); conferir as seções “1.11.1 — pausa da exclusão em massa” e “1.11.1 — backup com imagens e
  anexos” acima.

## Runas-Tome 0.1 — prévia pela paleta (ADR 0041)

- [ ] No desktop (Linux e Windows), abrir a paleta (busca do topo) e escolher **Abrir o Runas-Tome (prévia)**: abre a
  tela “Runas-Tome” com o aviso “Em construção”, a caixa “Editor em construção”, **Versão do Tome 0.1.0** e **Aberto
  no Runas-Codex**. A migalha e o título da aba dizem “Runas-Tome”.
- [ ] Nos temas claro e escuro, a caixa do Tome usa as cores do app e o texto continua legível.
- [ ] No celular, a mesma tela pela busca do topo, sem rolagem para os lados em 320 px.
- [ ] O menu lateral não mudou: o Tome só aparece pela paleta.

## Runas-Tome 0.2 — o auxiliar dos capítulos viaja (ADR 0041, fase 5)

O editor do Tome ainda não grava capítulos; estes testes usam um auxiliar posto à mão.

- [ ] A paleta abre **Abrir o Runas-Tome (prévia)** com **Versão do Tome 0.2.0**.
- [ ] No PC, criar a pasta `.runas/tome/` no cofre e pôr nela um arquivo `teste1.json` com o texto `{}`. Depois de
  sincronizar com o celular, o arquivo aparece em `.runas/tome/` no celular (pelo app Arquivos do Android, na pasta do
  cofre). Apagar no PC: depois da rodada, ele vai para a `.trash` do celular.
- [ ] Outros arquivos em `.runas/tome/` (por exemplo `teste.txt` ou uma subpasta) não viajam.
- [ ] A sincronização continua sem erro no Relatório de problema depois dessas rodadas, no PC e no celular.

## Runas-Tome 0.4 — ferramentas do editor (ADR 0041, fase 4)

Num capítulo de teste (não num livro de verdade), no PC:

- [ ] A faixa mostra as abas Início, Inserir, Layout e Referências; as setas, Home e End passam entre elas. Com o
  cursor numa tabela aparece a aba Tabela.
- [ ] Negrito, itálico, sublinhado, alinhamento, entrelinhas e capitular aparecem no papel. Salvar, sair e abrir de
  novo: a formatação volta, e o Obsidian mostra o texto como antes.
- [ ] Ctrl+F e Ctrl+H acham e trocam um termo no capítulo inteiro; Ctrl+Z desfaz o "Substituir todas" de uma vez.
- [ ] Uma lista numerada: Tab e Shift+Tab mudam o nível; Enter num item vazio sai da lista.
- [ ] Inserir uma tabela, mesclar duas células e salvar: no Obsidian ela continua uma tabela; no Tome a mescla volta.
- [ ] Inserir uma nota de rodapé: ela aparece no pé da página com o número certo; "Voltar à chamada" volta ao texto.
- [ ] Inserir o sumário: os títulos aparecem com a página. Editar um título muda o sumário.
- [ ] Inserir uma referência cruzada a um título de outra página e escolher "Título e página": o número confere com o
  título. No Obsidian, ela é um link que leva ao título.
- [ ] Com um leitor de tela (Orca ou NVDA), digitar no começo de um capítulo longo não trava.

## Runas-Tome 0.3 — capítulos abertos no Tome (ADR 0041, fase 5)

Use um cofre de teste ou uma cópia: a prévia grava os capítulos de verdade.

- [ ] A paleta abre **Abrir o Runas-Tome (prévia)**: a tela lista os capítulos de `Livros/` (e as notas com a
  propriedade `tome`), com “Editor instalado: versão 0.3.0” no cabeçalho.
- [ ] Tocar num capítulo abre o capítulo direto nas páginas; digitar, aplicar sublinhado ou cor num trecho e tocar
  **Salvar** mostra “Documento salvo.” sem o cursor pular nem o texto sumir.
- [ ] Depois de salvar, o `.md` do capítulo ganha a linha `tome: <id>` no frontmatter e o Obsidian mostra o texto
  igual; a pasta `.runas/tome/` do cofre ganha `<id>.json`.
- [ ] Sair e abrir o capítulo de novo no Tome: o sublinhado e a cor voltam.
- [ ] Em Livros, no menu ⋯ do livro, **Abrir o capítulo no Runas-Tome (prévia)** abre o capítulo selecionado.
- [ ] Editar o capítulo no Obsidian com ele aberto no Tome e tocar **Salvar** no Tome: aparece o aviso de que o
  capítulo mudou fora do Tome, e o texto do Obsidian não se perde.
- [ ] Sincronizar com o celular depois de salvar: o `.md` e o `.runas/tome/<id>.json` chegam lá; abrir o capítulo no
  Tome do celular mostra a mesma formatação.
- [ ] No celular, a tela do Tome cabe em 320 px sem rolagem para os lados e **Salvar** grava como no PC.
- [ ] Com o cofre em somente leitura, o capítulo abre, aparece o aviso “Somente leitura” e não há botão Salvar.

## Link público da sala conferido e Tailscale Funnel (ADR 0042)

No PC, com uma mesa aberta e a transmissão ligada:

- [ ] **Gerar link público** pela Cloudflare: o link e o QR só aparecem depois de “Gerando link…”, e o link abre no
  celular em dados móveis. Se a Cloudflare falhar como em 15/12, o painel tenta outros túneis e, depois de 3, explica
  que a Cloudflare não está publicando links (em vez de mostrar um link que não abre).
- [ ] **Testar link** com um link que não abre explica a causa (nome não publicado, certificado do provedor, DNS
  deste computador atrasado ou erro 530), sem só repetir o código do erro.
- [ ] Sem o Tailscale instalado, a opção “Tailscale Funnel” aparece desabilitada, com a dica de instalar.
- [ ] Com o Tailscale instalado, conectado e com o Funnel ligado na rede (no Linux, uma vez:
  `sudo tailscale set --operator=$USER`): escolher **Tailscale Funnel**, gerar o link e abrir no celular em dados
  móveis. O endereço `https://<computador>.<rede>.ts.net` é o mesmo na próxima sessão; só a chave `?k=` muda.
- [ ] Com o Funnel desligado no painel do Tailscale: gerar o link mostra o endereço do painel para ligar o Funnel.
- [ ] Desligar a transmissão (ou fechar o app) encerra o Funnel: `tailscale funnel status` não lista mais a porta.

## Versão 1.12.0

- [ ] Atualizar da 1.11.1 para a 1.12.0 no desktop (Linux e Windows) e no Android, pelo aviso da barra lateral ou por
  **Verificar atualizações**; Configurações mostra 1.12.0 depois de reiniciar.
- [ ] Conferir as seções “Link público da sala conferido e Tailscale Funnel (ADR 0042)” e “Runas-Tome 0.3”/“Runas-Tome
  0.4” acima (a prévia do Tome num cofre de teste ou numa cópia).

## Link público: espera pelo endereço da Cloudflare (ADR 0042, adendo de 16/12)

Enquanto a Cloudflare atrasa os endereços dos túneis novos (desde 15/12):

- [ ] No PC, **Gerar link público** pela Cloudflare: o painel diz “O túnel já abriu; falta a Cloudflare publicar o
  endereço dele (esperando há N min)”, o número sobe a cada minuto e o link e o QR aparecem sozinhos quando o endereço
  existe (de 2 a 20 minutos). O link abre no celular em dados móveis.
- [ ] Durante a espera, **Desligar** funciona e a espera some do painel.
- [ ] No celular, a mesma coisa: o link só aparece quando abre, com a espera no painel.
- [ ] Quando a Cloudflare voltar a publicar na hora, o link aparece em segundos, sem a mensagem de espera.

## Versão 1.12.1

- [ ] Atualizar da 1.12.0 para a 1.12.1 no desktop (Linux e Windows) e no Android, pelo aviso da barra lateral ou por
  **Verificar atualizações**; Configurações mostra 1.12.1 depois de reiniciar.
- [ ] Conferir a seção “Link público: espera pelo endereço da Cloudflare (ADR 0042, adendo de 16/12)” acima, no PC e
  no celular.

## Runas-Tome 0.9 (imagens, formas e caixas de texto)

Num cofre de teste ou numa cópia, abrindo um capítulo em **Tome**:

- [ ] **Inserir → Imagem** escolhe um arquivo; a imagem entra no cursor e vira anexo na pasta de anexos das notas
  (Configurações › Cofre), com o link curto no `.md` (`![[Mapa.png]]`). Colar (Ctrl+V) uma imagem dá o nome
  “Imagem colada …” e arrastar um arquivo para a página também insere.
- [ ] Inserir a mesma imagem duas vezes não cria um segundo anexo.
- [ ] Salvar, fechar e abrir o capítulo de novo: as imagens voltam, no mesmo tamanho; um capítulo com `![[…]]` de
  imagens que já estavam no cofre abre com elas.
- [ ] O capítulo abre em **Notas** e no Obsidian com a imagem no lugar.
- [ ] Formas, separadores e caixas de texto (Inserir) funcionam e voltam ao abrir de novo.
- [ ] Num cofre somente leitura, o botão Imagem fica desativado.
- [ ] No Android, a mesma inserção de imagem e a reabertura do capítulo.

## Runas-Tome 0.10 (links do cofre no editor)

Num cofre de teste ou numa cópia, abrindo um capítulo em **Tome**:

- [ ] Os nomes dos artigos da Wiki (e os apelidos deles) aparecem sublinhados de leve no texto; os `[[links]]`,
  sublinhados.
- [ ] Parar o mouse num nome ou num `[[link]]` mostra a prévia da nota, como em Notas; sair do link fecha.
- [ ] Ctrl + clique (ou Alt+Enter com o cursor no link) abre a nota. Com o capítulo alterado, salva antes de sair.
- [ ] Um `[[link]]` para uma nota que não existe avisa “não existe no cofre” e fica no capítulo.
- [ ] Num cofre somente leitura, abrir um link sai do capítulo sem tentar salvar.

## Mapas da Wiki e nota da Wiki no VTT (19/12)

Mapas (Wiki › Mapas):

- [ ] Com muitos mapas, a lista rola até o último; nada fica cortado embaixo. (No 1.13.0 não rolava: o leiaute de tela inteira ainda valia para /wiki/mapa; corrigido em 21/12.)
- [ ] Os cartões têm a mesma altura: um mapa alto (caverna, torre) é recortado na capa, como os cartões de artigo.

Nota da Wiki dentro do VTT (mestre com o cofre aberto):

- [ ] Toque duplo num token ligado a uma nota abre a aba **Nota** no painel da mesa, sem sair da cena.
- [ ] Nas propriedades do token, **Ver nota** abre a mesma aba; **Token** volta para as propriedades.
- [ ] A ficha, a imagem e o texto inteiro aparecem; os segredos ficam marcados como “Só o mestre”.
- [ ] **Trechos do mestre** esconde e mostra os segredos (para compartilhar a tela).
- [ ] Um link dentro da nota abre a outra nota no próprio painel; **Voltar** retorna.
- [ ] **Abrir na Wiki** leva para o artigo, para editar.
- [ ] No celular, a folha do painel sobe até perto do topo enquanto a nota está aberta, e rola.
- [ ] No mestre remoto (sem o cofre), o botão **Ver nota** não aparece e o toque duplo não abre nada.

## Tailscale Funnel embutido (ADR 0042, adendo da noite de 16/12)

Conferido pelo dono em aparelhos de verdade, menos o Android (relato de 21/12/2026).

Num PC **sem** o Tailscale instalado (ou com ele, tanto faz: o app não usa o do sistema):

- [x] Em “Saída do link público”, **Tailscale Funnel** aparece habilitado, sem “(não instalado)”.
- [x] **Gerar link público** pelo Tailscale na primeira vez: o painel mostra “entre numa conta Tailscale”, o endereço
  num campo, **Copiar** e **Entrar no Tailscale**, que abre o navegador. Entrar (Google, Microsoft ou GitHub) e voltar:
  sem clicar em nada, o painel passa para **Ligar o Funnel** (se a rede ainda não tiver o Funnel) e, depois de ligar,
  o link `https://runas-codex.<rede>.ts.net/?k=…` e o QR aparecem sozinhos. Abre no celular em dados móveis.
- [x] Desligar e ligar a sala e gerar de novo: não pede login nem Funnel, e o endereço é o mesmo (só a chave muda).
- [x] Com o link da Cloudflare sendo gerado (ou aberto), trocar a saída para **Tailscale Funnel** pergunta se gera
  já pelo Funnel; confirmando, a espera da Cloudflare some e o link sai pelo Funnel, sem mensagem de erro.
- [x] Fechar o app com o link do Funnel aberto: o link deixa de abrir e não fica nenhum `runas-funnel` rodando.
- [x] No painel do Tailscale (login.tailscale.com/admin/machines), o computador aparece como `runas-codex`.
- [x] Windows: o mesmo fluxo, sem pedido de administrador.

## Versão 1.13.0

- [ ] Atualizar da 1.12.1 para a 1.13.0 no desktop (Linux e Windows) e no Android, pelo aviso da barra lateral ou por
  **Verificar atualizações**; Configurações mostra 1.13.0 depois de reiniciar.
- [ ] Conferir as seções “Runas-Tome 0.9”, “Runas-Tome 0.10”, “Mapas da Wiki e nota da Wiki no VTT” e “Tailscale
  Funnel embutido” acima, no PC e no celular.

## Sincronização com a janela fechada no PC (vai na 1.14.0)

Precisa do PC (Linux e Windows) e do celular pareados, com o mesmo cofre.

- [ ] Em **Configurações › Sincronização**, o cartão **Em segundo plano** mostra **Continuar na bandeja ao fechar a
  janela** e **Abrir com o sistema, já na bandeja**. Ligar ou desligar a bandeja ali muda também a de **Agenda e
  tarefas**, e vice-versa.
- [ ] Num PC sem par e com a bandeja desligada, parear o celular: a bandeja liga sozinha, com um aviso. Desligar e
  parear outro aparelho não liga de novo.
- [ ] Com a bandeja ligada, fechar a janela: o ícone fica na bandeja. Passar algum tempo (mais de 10 min) e editar uma
  nota no celular: ela chega ao PC sem abrir a janela. Editar uma nota no PC por fora (outro editor) e conferir que
  chega ao celular.
- [ ] O menu do ícone mostra o estado (“Sincronizado · há N min · <celular>”; com o celular desligado, “Nenhum aparelho
  por perto”) e **Sincronizar agora** faz uma rodada. No Windows, a mesma frase aparece ao passar o mouse no ícone.
- [ ] Com a janela escondida, abrir o Runas-Codex de novo pelo menu de aplicativos (Linux) ou pelo atalho (Windows): a
  janela volta.
- [ ] **Abrir com o sistema**: ligar, sair do app e entrar de novo na sessão (ou reiniciar). O app abre só na bandeja,
  sem janela, e sincroniza. Conferir no AppImage, no .deb e no Windows. No Linux, o arquivo é
  `~/.config/autostart/runas-codex.desktop`; no Windows, o app aparece em Configurações › Aplicativos › Inicialização.
- [ ] Desligar a bandeja com **Abrir com o sistema** ligado: as duas desligam, e o arquivo de autostart some.
- [ ] No GNOME sem a extensão AppIndicator (Fedora, por exemplo): com a bandeja ligada, fechar a janela e abrir o app
  pelo menu de aplicativos traz a janela de volta.

## Livros no Runas-Tome (ADR 0041, fase 5, opção A)

No PC (Linux e Windows) e no celular, com um livro que já existia antes desta versão:

- [ ] Abrir o livro em **Livros**: o primeiro capítulo abre no Tome, com a trilha Livros › livro › capítulo na barra
  do livro. O sumário em árvore fica no painel de capítulos, à esquerda. "Capítulo X de Y" aparece embaixo.
- [ ] Trocar de capítulo pelo sumário depois de escrever: o texto fica salvo, e a contagem de palavras do sumário muda.
  Fechar o app e abrir de novo: o texto continua lá.
- [ ] O `.md` do capítulo continua abrindo no Obsidian como antes. A pasta `.runas/tome` só ganha um arquivo depois de
  salvar o capítulo no Tome.
- [ ] Um capítulo guardado fora de `Livros/` (em Notas, por exemplo) também abre no Tome, sem "Esta nota não é um
  capítulo".
- [ ] **Novo capítulo** no fim do sumário cria o capítulo, liga no livro e abre ele no Tome.
- [ ] **Diagramar** abre a prévia paginada com o Estilo do livro e a Capa. Exportar PDF, EPUB e DOCX funciona.
  **Escrever** volta ao mesmo capítulo.
- [ ] O menu **⋯** do livro (ou **Ações**, na janela estreita) tem Metadados, Exportar pacote, Revisar e Excluir livro.
- [ ] No celular: o painel de capítulos abre pelo botão da faixa, por cima da página, e escolher um capítulo troca o
  texto.

## Aba Wiki do Tome e capítulo que salva sozinho (ADR 0041, fase 5)

No PC e no celular, com um capítulo de livro aberto em **Livros**:

- [ ] Digitar e esperar uns segundos sem clicar em Salvar: a barra mostra **Salvo**. Digitar e ir logo para outra
  tela (Início, Notas): ao voltar, o texto está lá.
- [ ] Digitar e fechar o app em seguida: o app pergunta antes de fechar. Escolhendo continuar, o texto fica salvo.
- [ ] No tema escuro, as caixas do capítulo ("Leia em voz alta", "Para o mestre") aparecem claras, com o texto legível.
- [ ] Abrir o painel da direita › **Wiki** › **Links**: aparecem as notas que citam o capítulo e os links dele. Clicar
  numa nota abre ela, e o capítulo fica salvo.
- [ ] **Propriedades**: mudar o status ou o resumo grava no `.md` sem perder o texto, e a propriedade `tome` não
  aparece.
- [ ] **Segredos**: um callout `> [!segredo]` do capítulo aparece, e **Ir para** leva à seção dele. Diagramar com
  **Versão dos jogadores** deixa o segredo de fora.

## Renomear com o livro aberto no Tome (ADR 0041, fase 5)

- [ ] Com um capítulo aberto em **Livros** que tem um `[[link]]` para outra nota, renomear a outra nota (pelo menu
  do sumário ou pela árvore de Notas): o link no capítulo aberto muda para o nome novo, sem aviso de conflito, e
  salvar depois funciona.
- [ ] Renomear o próprio capítulo aberto: ele continua aberto, com o nome novo na trilha, e com o que estava escrito.
- [ ] Digitar no capítulo e renomear outra nota logo em seguida, antes de a barra mostrar **Salvo**: o texto
  digitado fica salvo.

## Conferência do livro (ADR 0041, fase 5)

- [ ] Num livro com um link para uma nota que não existe e uma imagem que não está no cofre, **Ações do livro ›
  Revisar o livro…** mostra os dois em **Conferência**, com a linha de cada um.
- [ ] **Abrir o capítulo** fecha o diálogo e abre o capítulo no Tome; corrigir o link e abrir Revisar de novo tira o
  item da lista.
- [ ] Um item do sumário que aponta para uma nota apagada aparece como **Item do sumário sem nota**, com **Abrir os
  metadados do livro**.
- [ ] No celular (ou a 375 px), o diálogo cabe sem rolar de lado e os botões têm 44 px.

## PDF de um capítulo com folhas de tamanhos diferentes (ADR 0041, fase 5)

- [ ] No PC, num capítulo aberto em **Livros**, pôr **Layout › Quebras › Seção na próxima página** no meio do texto
  e, com o cursor depois da quebra, **Layout › Página › Vale para: Esta seção › Paisagem › Aplicar**.
- [ ] **Ações do livro › PDF do capítulo, como no Tome…**: o PDF salvo tem as páginas de antes da quebra em pé e as
  de depois deitadas, com o mesmo texto e a mesma formatação da tela.
- [ ] Com o tema escuro do Codex, o papel do PDF continua claro.
- [ ] No Android: o mesmo menu abre o diálogo de impressão (as folhas saem todas no papel escolhido ali; o PDF fiel
  no celular é da fase 7).

## Versão 1.14.0

- [ ] Atualizar da 1.13.0 para a 1.14.0 no desktop (Linux e Windows) e no Android, pelo aviso da barra lateral ou por
  **Verificar atualizações**; Configurações mostra 1.14.0 depois de reiniciar.
- [ ] Conferir as seções “Sincronização com a janela fechada no PC”, “Livros no Runas-Tome”, “Aba Wiki do Tome e
  capítulo que salva sozinho”, “Renomear com o livro aberto no Tome”, “Conferência do livro” e “PDF de um capítulo com
  folhas de tamanhos diferentes” acima, no PC e no celular.
- [ ] Tome 0.12.2: com o cursor no fim de um parágrafo de um capítulo, **Layout › Quebras › Seção na próxima página**;
  a seção nova começa no parágrafo seguinte. Salvar, trocar de capítulo e voltar: a quebra e a página da seção
  continuam lá.
- [ ] Pacote e backup: salvar um capítulo no Tome com alguma formatação (colunas, uma seção em paisagem), exportar o
  livro em **Transferir** e importar como cópia noutro cofre: a cópia abre com a mesma formatação, e mudar a cópia não
  muda o original. Fazer um backup e abrir o ZIP: `.runas/tome/` está lá.
- [ ] Aviso de sincronização: com um aparelho pareado e desligado, esperar uma rodada automática (10 min): nenhum aviso
  vermelho. **Sincronizar agora** mostra o motivo; o **X** dispensa o aviso, e com a barra recolhida o aviso fica só
  com o ícone, alinhado aos botões da navegação.
- [ ] Mapas da Wiki: com mais mapas do que cabem na tela, a lista rola até o último, no PC e no celular.

## Atualizar o Tome sozinho (ADR 0041, 22/12)

Para ligar (depois da versão 1.14.0):

- [x] Criar o token em github.com → Settings → Developer settings → Personal access tokens → **Fine-grained
  tokens**: dono Player07x, só o repositório **Runas-Codex**, permissões **Contents: Read and write** e **Pull
  requests: Read and write**. Guardar como o secret `TOME_PR_TOKEN` em Runas-Codex → Settings → Secrets and variables
  → Actions. Feito em 22/12: o secret aparece no repositório (as permissões não foram conferidas).
- [ ] Em Actions → **Atualizar o Tome** → **Run workflow**: com a main já no Tome mais novo, o resumo diz que está em
  dia e nenhum PR abre.
- [ ] Na próxima Release do Tome, em até uma hora aparece o PR `tome-auto/<versão>`, com o CI rodando e as notas da
  Release no texto.

## Inclusões e Estilo do livro no Tome (ADR 0041, fase 5, Tome 0.13.0)

- [ ] Num capítulo de um livro, digitar `![[<nome de um artigo da Wiki>]]` numa linha sozinha: ao fechar os
  colchetes, o texto do artigo aparece na página (títulos, texto, tabelas). Um clique nele seleciona a inclusão
  inteira; Delete apaga. Salvar e abrir o `.md` em Notas: a linha continua `![[…]]`.
- [ ] Com o capítulo aberto, mudar o artigo incluído em Notas (outra janela ou o celular, pela sincronização): a página
  do Tome mostra o texto novo sem fechar o capítulo.
- [ ] `![[Artigo#Seção]]` mostra só a seção; `![[Nota que não existe]]` mostra "Nota incluída não encontrada"; uma
  nota de `Notas/` com o PIN fechado também não aparece.
- [ ] `[[Artigo]]` e `[[Artigo|outro texto]]` digitados viram link do cofre (Ctrl+clique abre a nota);
  `[[#Título do capítulo]]` vira referência cruzada. Ctrl+Z volta ao texto digitado.
- [ ] Estilo do livro: num livro com o modelo trocado nos metadados (por exemplo `modelo: romance`), os capítulos
  abrem no Tome com as fontes, o papel, o corpo e o alinhamento do modelo. Um capítulo com fonte própria continua com
  a dele. Mudar `pagina: A5` no livro: o capítulo abre de novo em A5.
- [ ] **PDF do capítulo, como no Tome…** sai com a nota incluída e com o estilo do livro.
- [ ] **PC ↔ celular:** com o mesmo cofre sincronizado, salvar um capítulo com uma inclusão e formatação no PC e abrir
  no celular (e o contrário): o capítulo abre igual dos dois lados, com a inclusão e a formatação.

## O livro inteiro em PDF e em Word pelo Tome (ADR 0041, fase 6, Tome 0.15.0)

- [ ] Num livro, **⋯ › Exportar o livro…**, Word: o `.docx` abre no Word ou no LibreOffice com todos
  os capítulos, na ordem do livro, cada um numa página nova, com as imagens, as fichas, as tabelas e as notas incluídas.
- [ ] PDF, **Tela**: o PDF tem as páginas do tamanho do livro, a numeração seguindo de um capítulo ao outro e, no
  painel do leitor de PDF, os títulos como marcadores.
- [ ] PDF, **Gráfica**, com 3 mm e marcas de corte: cada página fica maior que o livro. O papel passa da linha do
  corte, e as oito marcas ficam nos cantos, fora dela. Num livro com `sangria_mm` no Estilo do livro, a janela já abre na
  Gráfica com esse valor.
- [ ] Com o Codex no tema escuro, o PDF sai com o papel do livro (claro), não com o fundo do app.
- [ ] No celular: o diálogo de impressão do sistema abre com o livro inteiro, e **Concluir** volta ao livro.

## O livro em EPUB, HTML, Markdown e texto pelo Tome (ADR 0041, fase 6, Tome 0.16.0)

- [ ] Num livro, **⋯ › Exportar o livro…**, EPUB: o arquivo abre num leitor de livros (Calibre, Kobo, Apple Books ou
  Google Play Livros) com todos os capítulos na ordem, o sumário do leitor com os capítulos e os títulos de nível 2, as
  imagens e as notas no fim de cada capítulo, com o link de volta. No modo noturno do leitor, o texto das caixas e das
  fichas continua legível.
- [ ] HTML: o arquivo abre no navegador sem internet, com as imagens, as fontes do Estilo do livro (se instaladas) e o
  sumário com links.
- [ ] Markdown: o `.md` abre em outro editor com os títulos, as listas, as tabelas e as notas; os links do cofre
  aparecem só com o texto, e as notas incluídas (`![[Nota]]`) aparecem no lugar.
- [ ] Texto: o `.txt` tem só as palavras, com os títulos sublinhados e as notas no fim de cada capítulo.
- [ ] No celular, cada formato vai para onde o Android salva os arquivos (o mesmo caminho do Word).
