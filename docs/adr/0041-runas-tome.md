# ADR 0041 — Runas-Tome: o editor dos livros num repositório próprio, instalado pela Release

- **Status:** aceita (2026-12-10)
- **Atualiza:** a regra 8 do `AGENTS.md` (exceção para os pacotes `@runas/*`). A tela de Livros, o Paged.js e a
  exportação de hoje (ADR 0033) continuam valendo até a migração dos livros.
- **Repositório:** [Player07x/Runas-Tome](https://github.com/Player07x/Runas-Tome) (MIT).

## Contexto

O João pediu (09/12/2026) um editor de livros como o Word no lugar da escrita em Markdown com prévia ao lado: editar
direto nas páginas, de graça, com os recursos do cofre (links automáticos, wiki, fichas), e converter os livros que
já existem. O plano aprovado separa o editor num app próprio, o **Runas-Tome**, que roda dentro do Codex e sozinho
(Linux, Windows e Android), e começa por quatro provas técnicas. As provas passaram no PC (resultados em
[`docs/fase-0.md`](https://github.com/Player07x/Runas-Tome/blob/main/docs/fase-0.md) do Tome): digitar num livro de 297 páginas leva 2 a 3 ms por tecla, o PDF do `printToPDF` sai com as
mesmas 297 páginas e 7.002 linhas da tela, e a formatação guardada fora do `.md` sobrevive à edição do `.md` em outro
app sem mudar o texto.

## Decisão

1. **Repositório próprio, público e MIT.** O código do Tome mora em Player07x/Runas-Tome. O Codex e o app sozinho
   usam o mesmo pacote, `@runas/tome`; o que muda é quem fornece os arquivos e os links (aqui, o cofre).
2. **O Codex instala o Tome pela Release do GitHub.** `app/package.json` aponta para o `.tgz` de uma Release, com a
   versão no endereço; o `npm install` guarda o hash do arquivo no `package-lock.json`, e o `npm ci` falha se o arquivo
   mudar. Não há conta, senha nem registro de pacotes no meio. Cada versão nova do Tome é uma Release mais um PR aqui
   trocando o endereço.
3. **Exceção na regra 8** para os pacotes `@runas/*`: não esperam as duas semanas (o Tome sairia sempre duas semanas
   atrasado), mas continuam com endereço exato, hash e sem script de instalação. As dependências deles seguem a regra.
4. **O React é o do Codex** (`peerDependencies`), e o CSS vem à parte (`@runas/tome/estilo.css`), todo dentro de
   `.runas-tome` e com as variáveis do visual Órbita.
5. **Prévia só pela paleta de comandos** (“Abrir o Runas-Tome (prévia)”, rota `/tome`), fora do menu, enquanto o Tome
   não edita. Ela mostra a versão instalada, e o smoke confere que abre.
6. **O formato, já decidido para as próximas fases:** cada capítulo vira um `.md` (Markdown básico, que o Obsidian
   abre) e um auxiliar em `.runas/tome/<id>.json`, ligados pela propriedade `tome`. Para isso, `.runas/tome/` passa a
   sincronizar (`core/sync/paths.ts`), e o auxiliar ganha fusão por bloco. A troca dos livros sai como Codex 2.0.0,
   com a aprovação do João livro por livro.

## Consequências

- O `npm ci` do Codex baixa o pacote do Tome de `github.com`, além do registro do npm. Em tempo de uso nada muda: a
  regra 6 (sem rede) continua igual, e a CSP também.
- O pacote é pequeno e legível (sem minificar), e o hash no `package-lock.json` prende a versão exata.
- Mudar ou tirar algo que o Tome exporta quebra o Codex: o Tome trata isso como versão maior.

## Alternativas descartadas

- **GitHub Packages:** exige token até para pacote público; quem clona o Codex precisaria de uma senha para instalar.
- **npm público:** cria uma conta e um lugar de publicação fora do GitHub, com mais uma coisa para proteger.
- **Submódulo do git:** o Codex compilaria o Tome junto, e os dois repositórios ficariam presos um ao outro em cada
  commit.

## Fase 5: o auxiliar no cofre e na sincronização (2026-12-10)

- **A pasta `.runas/tome/` viaja sempre**, como as notas (não depende da opção das mesas). Só viajam os auxiliares
  (`<id>.json`, o id com letras sem acento, algarismos, `-` e `_`) e as cópias de conflito deles; subpastas e outros
  arquivos ficam. A regra do id é a mesma do Tome (`idDoCaminho`).
- **Gravação confinada, como nas mesas.** O app continua sem gravar em pastas ocultas: no PC e no Android, a
  sincronização grava os auxiliares pela área própria `.runas/tome` (o mesmo subcofre que as mesas usam), e só nos
  nomes que viajam. A versão que perde vai para a `.trash` do cofre.
- **Fusão do auxiliar.** Quando o mesmo capítulo muda em dois aparelhos, o `.md` se junta primeiro, como qualquer nota
  (ADR 0040, C4), e depois o auxiliar, bloco por bloco, sobre o `.md` já juntado (`fundirAuxiliares` do Tome). A base
  do auxiliar fica guardada como a das notas. Quando os dois mudaram a mesma formatação de jeitos diferentes, fica a da
  versão que ganha o conflito, e o resto se soma; não sobra cópia de conflito. O `.md` do capítulo é achado pela
  propriedade `tome` (cópias de conflito de notas ficam de fora).
- **No Android de hoje não há fusão** (a sincronização de lá não lê nem grava texto, ADR 0040): lá, a versão do
  auxiliar que perde vai para a lixeira do cofre, como nos dados das mesas, em vez de virar cópia. Quando o PC puxa
  primeiro, ele junta as duas.
- O Codex instala o Tome **0.2.0**, que traz o núcleo (`abrirPar`, `gravarCapitulo`, `fundirAuxiliares`). A tela do Tome
  continua a prévia da 0.1: abrir e salvar capítulos pelo par chega com o editor (fase 4 do Tome).


## Fase 5: os capítulos abrem no Tome (2026-12-11)

- O Codex instala o Tome **0.3.0** (o editor direto nas páginas). A rota `/tome` lista os capítulos que abrem nele:
  todo `.md` de `Livros/` e qualquer nota com a propriedade `tome`. `/tome/<caminho>` abre o capítulo no `TomeApp`
  (`anfitriao="codex"`), e o menu do editor de livros ganhou **Abrir o capítulo no Runas-Tome (prévia)**. A tela de
  Livros continua como estava; a paleta continua abrindo a lista, e o menu lateral não mudou.
- **Ler e gravar o auxiliar** passa por duas operações novas da `Platform` (`readTomeAux` e `writeTomeAux`), só para
  `.runas/tome/<id>.json` (sem cópias de conflito), na mesma área confinada que a sincronização usa, no PC e no
  Android. A gravação usa a versão lida, como as notas, e o `useVault()` avisa o caminho gravado (`onChanged`) para a
  sincronização levá-lo. O índice continua sem os auxiliares.
- **Salvar** grava primeiro o `.md` (pelo `save` do `useVault()`) e depois o auxiliar no caminho que o Tome entregou.
  Se o `.md` mudou fora do Tome desde que o capítulo abriu, nada é gravado; se só o auxiliar falhar, o texto fica salvo
  e o aviso pede para abrir o capítulo de novo. O id de outro `.md` (uma cópia feita fora do Tome) é conferido pelo
  índice (`idDeOutro`), e a cópia ganha um auxiliar só dela.
- A tela devolve ao Tome o par que ele entregou já no começo do salvamento: gravar o `.md` atualiza o índice e desenha
  a tela de novo, e o par antigo nas props faria o editor reabrir no meio da gravação.
- O Tome 0.3 só acha a propriedade `tome` num `.md` com `\n`. Um capítulo com `\r\n` (Windows) vai para o editor com
  `\n` e volta ao disco com `\r\n`, então o arquivo continua como era.
- Ficam para depois: os links do cofre dentro do editor, as imagens do cofre no editor (`resolverImagem`) e os
  auxiliares no pacote de transferência e no backup.

## Fase 4, segunda parte: as ferramentas do editor (2026-12-11)

- O Codex instala o Tome **0.4.0**, com as ferramentas do editor no PC:
  - a faixa em abas e o inspetor do parágrafo, a formatação e localizar e substituir;
  - listas, estilos com nome e o tema do documento;
  - tabelas com células mescladas, notas de rodapé, o sumário com o número da página e referências cruzadas.
- A API do pacote não mudou: a tela do Tome e a gravação do par continuam como na fase 5.
- O que o Markdown não tem fica no auxiliar: células mescladas, estilos, tema, o texto de cada referência. O `.md`
  continua lido pelo Obsidian:
  - o sumário é o bloco `table-of-contents` do plugin do Obsidian;
  - as referências cruzadas são links `[[#Título]]` e `[[#^id]]` sem apelido.
- Dependência nova do pacote: `prosemirror-tables` 1.8.5 (MIT), que o Codex não usa direto.

## Fase 5: Livros vira a tela do Tome (2026-12-21)

- O dono escolheu a **opção A** em 21/12/2026: Livros passa a ser a tela do Tome. O Codex instala o Tome **0.12.0**,
  que tem o visual novo (depois, a **0.12.1**, com a correção da sugestão de ortografia em palavra com hífen, e a
  **0.12.2**, com a quebra no fim do parágrafo e correções visuais).
- Cada capítulo de um livro abre no Tome, com:
  - a trilha Livros › livro › capítulo na barra do livro do Tome (`barraDoLivro`);
  - o sumário em árvore (`BookBinder`), Novo capítulo e Fora do livro no painel de capítulos do Tome (`capitulos`);
  - Diagramar e o menu do livro nas ações (`acoes`);
  - "Capítulo X de Y" na barra de status (`capitulo`).
- Abre no Tome qualquer nota da estrutura de um livro, mesmo fora de `Livros/` e sem a propriedade `tome`.
- **Nenhum livro é convertido.** O `.md` fica como está, e o auxiliar só nasce quando o capítulo é salvo no Tome.
- Antes de trocar de capítulo, de modo ou de criar um capítulo, o que mudou é salvo. Se não der para salvar, o
  capítulo fica aberto e o Tome mostra o motivo.
- **Saíram** o editor de Markdown dos livros e tudo o que dependia dele:
  - a prévia ao lado e a página do cursor no celular (`BookSidePreview`, `books-follow`);
  - o Apoio (`BookSupport`) e os comentários de revisão (`books-review`);
  - a máquina de escrever, o Foco, Converter em ficha e Citar da Wiki.
  Os links do cofre e o painel Wiki voltam pelo Tome, nas próximas partes da fase 5.
- **Diagramar fica**, com a prévia paginada (Paged.js), o Estilo do livro e a Capa e créditos. É de onde saem o PDF,
  o EPUB, o DOCX e os outros formatos, até o Tome exportar sozinho (fase 6). Até lá, o Estilo do livro vale para a
  exportação. Ele passa a definir as fontes, as cores e a página do Tome quando o pacote tiver como receber isso.
- A rota `/tome` continua, sem o cabeçalho "Prévia": lista os capítulos e abre os que não estão num livro.

## Fase 5: a aba Wiki e o salvamento sozinho (2026-12-21)

- **A aba Wiki** fica no painel da direita do Tome, ao lado do Inspetor (`paineis` do Tome 0.12). Tem três abas:
  - **Links**: quem menciona o capítulo, os links de saída e as menções sem link, do índice do cofre (o capítulo
    como foi salvo). Os apelidos ficam em Propriedades.
  - **Propriedades**: as do `.md`, menos a `tome`, que liga o par. Mudar uma propriedade salva o capítulo, grava a
    propriedade no `.md` e reabre o par, porque o Tome guarda o frontmatter de quando abriu.
  - **Segredos**: os callouts `> [!segredo]` do texto aberto, mesmo antes de salvar, com **Ir para** a seção.
- **O capítulo salva sozinho**, como as notas. O Tome não grava sem o botão Salvar, e com ele o texto se perdia ao
  sair da tela. Agora o capítulo é salvo:
  - 3 s depois da primeira mudança não salva;
  - quando a árvore vai mover ou renomear notas (`flushOpenNotes`);
  - ao sair do capítulo. A gravação lê o texto num efeito de layout, antes de o editor do Tome sair da tela, e
    quem hospeda usa `key={path}`.
  Fechar o app com mudanças não salvas pergunta antes.
- **As cores do papel** vêm do próprio Tome. O papel do Tome 0.12 lê `--panel-2`, `--line`, `--line-strong` e
  `--highlight`, que no Codex são as cores do tema, e no tema escuro as caixas ficavam escuras com texto escuro.
  `tome-host.css` dá a essas variáveis as cores padrão do Tome dentro do papel, até o pacote ter nomes próprios.

## Fase 5: renomear uma nota atualiza o livro (2026-12-22)

- Renomear uma nota já reescrevia os `[[links]]` de todas as notas, inclusive o sumário do livro e os capítulos. O que
  faltava era o Tome aberto acompanhar.
- **Renomear salva o que está aberto antes** (`flushOpenNotes` no começo de `rename`, como já fazia a remoção). Um
  capítulo com mudanças por salvar é salvo antes de os links serem reescritos.
- **O Tome reabre o par quando o `.md` muda fora dele**: um link reescrito ao renomear, ou outra versão trazida pela
  sincronização. Isso só acontece quando não há mudanças por salvar; com mudanças, o salvamento avisa do conflito,
  como antes. As gravações do próprio Codex (salvar, mudar uma propriedade) não contam como mudança de fora.
- **Livros segue o capítulo aberto pela posição no sumário** quando o nome dele muda (antes voltava ao primeiro
  capítulo).
- O auxiliar não muda ao renomear: ele é achado pelo id na propriedade `tome`, que vai junto com o `.md`.

## Fase 5: a conferência do livro (2026-12-22)

- **Revisar o livro** passa a começar pela conferência: itens do sumário que não acham a nota e, em cada capítulo,
  links para notas que não existem, imagens e anexos que não estão no cofre, inclusões (`![[nota]]`) e títulos ou
  blocos (`#título`, `#^bloco`) que não existem e nomes que valem para mais de uma nota. Cada lugar tem o botão
  **Abrir o capítulo** (ou **Abrir os metadados do livro**, para o sumário).
- Só lê: nada é trocado sozinho, porque o certo (criar a nota, trocar o nome, apagar o link) depende do livro.
- Usa os mesmos links resolvidos do índice do cofre (`core/book-check.ts`), então vale para o que o Tome grava e para
  o que foi escrito no Obsidian. As propriedades do capítulo ficam de fora, porque não vão para a página.
- As trocas das gambiarras (U43, G2) continuam embaixo, como antes.

## Fase 5: o PDF de um capítulo com folhas de tamanhos diferentes (2026-12-22)

- O Diagramar (Paged.js) pagina o `.md` com o Estilo do livro: não lê o auxiliar. Um capítulo com uma seção em
  paisagem, ou com folhas de outro tamanho, saía no PDF todo no tamanho do livro, e sem a formatação do Tome. Isso
  fica assim até a fase 6, que troca o Diagramar.
- Novo em **Ações do livro › PDF do capítulo, como no Tome…**: o capítulo aberto é salvo, as folhas que o Tome
  compõe (`CapitulosPintados`, só leitura) são pintadas fora da tela e cada tamanho de folha vira uma página nomeada
  do CSS (`@page tome-<largura>x<altura>`, `core/tome-print.ts`). O PDF sai com cada página no tamanho da sua folha.
- No PC, o PDF sai pelo mesmo `exportPdf` do Diagramar (`printToPDF` com `preferCSSPageSize`), que agora também
  aceita a superfície do Tome. O Chromium só põe cada folha na página nomeada quando ela está no fluxo normal da
  página: a superfície vai direto no `<body>` e, na impressão, o resto do app sai com `display: none`.
- No Android e no navegador, abre o diálogo de impressão do sistema. O Chrome do Android imprime numa folha só, do
  tamanho escolhido no diálogo (fase 0, prova 4); o PDF fiel no Android fica para a fase 7.
- O smoke com gravação (`checkTomePdf`) faz o caminho pela tela: põe "Seção na próxima página" num capítulo,
  deixa só a seção em paisagem, salva, exporta e confere no PDF uma página A4 em pé e uma deitada.

## Fase 5: inclusões e Estilo do livro no Tome (2026-12-24)

- **Inclusões (`![[Nota]]` sozinho na linha).** O Tome 0.13.0 compõe o texto da nota na página, como no livro, e
  pede o Markdown ao Codex (`resolverInclusao`). O Codex lê a nota pelo índice (`core/tome-book.ts`,
  `tomeInclusion`): sem o frontmatter, só o trecho de `#Título` ou `#^bloco` (as mesmas regras de `core/sections.ts`),
  nada para o próprio capítulo, anexos e notas de `Notas/` com o PIN fechado (aparece "Nota incluída não encontrada").
- O Tome compõe de novo quando a função troca. Para não recompor a cada gravação do cofre, `TomeInclusions` devolve a
  mesma função enquanto as notas que o capítulo mostra dão o mesmo texto: só a mudança de uma delas refaz a página.
- No Tome, `[[Nota]]`, `[[#Título]]` e `![[Nota]]` digitados viram link, referência e inclusão ao fechar os colchetes.
- **Estilo do livro.** Em Livros, o Estilo do livro (ADR 0033: modelo e o que o livro muda) vira o tema e o texto que
  os capítulos usam enquanto não escolhem os seus (`tomeBookStyle`): fontes, cor do texto e do papel, colunas, página
  e margens do tamanho do livro (`pagina:`), corpo, entrelinha, alinhamento, recuo, espaço entre parágrafos,
  hifenização e largura das tabelas. O auxiliar do capítulo guarda só o que o capítulo muda por cima. O estilo vale ao
  abrir o capítulo; o PDF do capítulo usa o mesmo estilo e as mesmas inclusões.
- Fora de Livros (`/tome/<nota>`), o capítulo abre sem o estilo do livro, como antes.

## Fase 6: o livro inteiro em PDF e em Word pelo Tome (2026-12-24)

- Em Livros, **Exportar o livro (PDF ou Word)…** (o nome até a 0.15.0) exporta o livro inteiro pelo Tome 0.15.0
  (`screens/books/TomeBookExport.tsx`, `core/tome-export.ts`). Os capítulos vêm da estrutura do livro, na ordem, como
  o Tome os abre (o `.md` e o auxiliar). O Estilo do livro vale por baixo, e as inclusões e as imagens do cofre entram.
- **Word**: `exportarDocx`. As imagens são lidas antes (o Tome pede cada uma na hora, sem esperar). PNG, JPEG e GIF
  entram; WebP, AVIF e SVG ficam de fora.
- **PDF**: o `LivroImpresso` do Tome pinta o livro inteiro fora da tela, com a numeração seguindo de um capítulo ao
  outro, e o PDF sai pelo mesmo caminho do PDF do capítulo (`printToPDF` no PC, o diálogo de impressão do sistema nas
  outras plataformas). Há dois perfis:
  - **Tela**: a folha do tamanho final, com marcadores e tags.
  - **Gráfica**: sangria de 0 a 10 mm e marcas de corte. O livro que já tem `sangria_mm` ou `marcas_corte` (Estilo do
    livro) abre a janela na Gráfica, com os valores dele.
- O Diagramar (Paged.js) continua para os outros formatos (EPUB, HTML, RTF, site, Markdown) e para a versão dos
  jogadores, que tira os segredos do mestre. A exportação pelo Tome leva o livro como o autor o vê.

### EPUB, HTML, Markdown e texto pelo Tome (2026-12-25)

- O item passa a ser **Exportar o livro…**, com o Tome 0.16.0: além do PDF e do Word, `exportarEpub`, `exportarHtml`,
  `exportarMarkdown` e `exportarTexto`, com os mesmos capítulos, o mesmo Estilo do livro e as mesmas inclusões. O EPUB
  e o HTML levam as imagens (as mesmas do Word: PNG, JPEG e GIF, e as formas em SVG); o Markdown e o texto, não.
- O EPUB e o HTML se ajustam à tela: sem as páginas do livro (colunas, cabeçalho, rodapé, números), com as notas no fim
  de cada capítulo. O Markdown sai num `.md` só, sem as propriedades dos capítulos, com os links do cofre só com o
  texto, para abrir fora do Obsidian.
- O Diagramar continua para a versão dos jogadores, o RTF e o site; os formatos dele que o Tome já faz saem do
  Diagramar quando ele passar a usar o Tome (o resto da fase 6).

## Atualização automática (2026-12-22)

- O workflow **Atualizar o Tome** (`.github/workflows/tome-atualizar.yml`, com o script `.github/tome-atualizar.mjs`)
  abre sozinho o PR de cada versão nova do Tome. De hora em hora (e pelo botão **Run workflow**) ele compara a Release
  mais nova do Runas-Tome com a do `app/package.json` da main. As Releases 0.x são pré-release, então ele lê a lista
  inteira, e não o `/releases/latest`, que não as vê.
- Havendo versão nova, ele baixa o `.tgz`, confere o SHA-256 publicado ao lado e troca só o endereço e o hash
  (`npm install --package-lock-only --ignore-scripts`, nada instalado e nenhum script rodado). O hash que vai para o
  lock tem de ser o do arquivo conferido. Os pacotes que mudarem junto no lock (dependências novas do Tome) aparecem
  no PR com a data de publicação e o script de instalação, para conferir a regra 8.
- O PR é o `tome-auto/<versão>`, com as notas das Releases puladas. **Ele não mescla nada:** quem mescla segue o
  `AGENTS.md`, e se a API do Tome mudou e o CI ficar vermelho, o código se adapta nesse mesmo branch.
- Ele não abre PR quando um PR feito à mão já leva o Codex à mesma versão ou a uma mais nova, nem quando o PR do robô
  para essa versão foi fechado. Fecha os PRs dele que ficaram para trás (a main já chegou lá, um PR feito à mão cobre,
  ou saiu uma versão mais nova), a não ser que alguém tenha posto commits neles.
- **Token:** um PR aberto pelo `GITHUB_TOKEN` não dispara o CI, e o repositório não deixa o Actions abrir PR. O
  workflow usa o secret `TOME_PR_TOKEN`: um token *fine-grained* do dono, só para o Player07x/Runas-Codex, com
  **Contents** e **Pull requests** de escrita. Sem o secret, o workflow só avisa que está desligado. Quando o token
  vencer, o aviso volta, e basta trocar o secret.
- Nada mudou no Tome: o aviso não vem da Release dele. Uma hora de espera não atrapalha, e o token fica num lugar só.
