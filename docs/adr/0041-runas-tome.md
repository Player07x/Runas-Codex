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
