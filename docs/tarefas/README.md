# Tarefas abertas

Quem está trabalhando em quê, para dois agentes não mexerem nos mesmos arquivos. As regras gerais estão no
[`AGENTS.md`](../../AGENTS.md). Aqui ficam só as tarefas em andamento; ao terminar uma, mova o pedido para
[`concluidas/`](concluidas/) e tire a linha desta tabela.

| Tarefa | Pedido | Situação |
|---|---|---|
| Runas-Tome no Codex, fase 5: Livros abre cada capítulo no Tome | [ADR 0041](../adr/0041-runas-tome.md) | quase toda lançada na 1.14.0 em 22/12 (Tome 0.12.2); o resto (#291, Tome 0.13.0: inclusões de nota e Estilo do livro no Tome) foi mesclado em 24/12 e sai na próxima versão. Depois vêm a fase 6 (o Tome exporta EPUB, DOCX e os outros formatos, no lugar do Diagramar) e a fase 7 (o PDF fiel no Android) |

### Lançadas, com o pedido ainda nesta pasta

Já entregues; os pedidos (e as capturas nas subpastas) continuam aqui porque outros documentos apontam para eles.
O que cada versão trouxe está em [`docs/releases/`](../releases/).

| Atualização | Pedido | Onde saiu |
|---|---|---|
| 1.3.0 (U35–U49) | [atualizacao-1.3.md](atualizacao-1.3.md) e as [maquetes](atualizacao-1.3-maquetes.html) | 1.3.0 em 11/11; o H (Início “Mesa de hoje”, U46) e o I (mestre remoto, U47) saíram na 1.6.0 |
| 1.4.0 (U50–U77): transferências por itens, telas no celular e correções de Notas, Wiki e Relações | [atualizacao-1.4.md](atualizacao-1.4.md), as [maquetes](atualizacao-1.4-maquetes.html) e as [maquetes das correções](atualizacao-1.4-correcoes.html) | 1.4.0 em 14/11; a otimização (U76) saiu na 1.6.0 |
| 1.5.0 (U46, U47, U76, U78–U107): o que ficou da 1.3 e da 1.4, “Sair da mesa”, a segurança da gravação e a auditoria de usabilidade | [atualizacao-1.5.md](atualizacao-1.5.md) e a [maquete do Início](atualizacao-1.5-inicio-maquete.md) | 1.5.0 e 1.5.1 em 17/11 (PRs #145–#172); D, K, J2, A2, R e L saíram na 1.6.0 |
| 1.6.0 (U46, U47, U76, U86, U89, U99, U104, U108–U122): os ajustes de 18/11 e o que ficou da 1.5 | [atualizacao-1.6.md](atualizacao-1.6.md) e as [maquetes](atualizacao-1.6-maquetes.html) | 1.6.0 em 18/11 (PRs #174–#195); os ajustes seguintes saíram da 1.7.0 à 1.8.1, de 18/11 a 25/11 (capturas da 1.8.0 em [atualizacao-1.7.5/](atualizacao-1.7.5/), dos calendários em [calendarios-1.7/](calendarios-1.7/)) |
| 1.10.0 (U124–U132): sincronizar os aparelhos pela rede local e pela VPN pessoal | [atualizacao-1.10.md](atualizacao-1.10.md) e a [ADR 0040](../adr/0040-sincronizacao.md) | 1.10.0 em 04/12; a 1.10.1, a 1.11.0 e a 1.11.1 (04/12 e 05/12) trouxeram os conflitos em lote, a pausa por exclusão em massa e o backup com anexos; a 1.14.0, a sincronização com a janela fechada no PC (#284). Falta sincronizar com o app fechado no Android (decisão S4: só depois de medir a bateria) |

Tarefa guardada, **não ativa**: [telemetria-se-reaberta.md](telemetria-se-reaberta.md) (a decisão de 27/11 foi não ter
telemetria; ADR 0039).

O que o dono confere à mão está no fim de [`docs/04-testes-pendentes.md`](../04-testes-pendentes.md).

## Concluídas e histórico

- [`concluidas/`](concluidas/): os pedidos já entregues, da etapa 8 à 1.2.0. O índice antigo, com a divisão entre
  Codex e Claude Code, a tabela de situação e quem mexe em quê, está em [`concluidas/README.md`](concluidas/README.md);
  o [`panorama.html`](concluidas/panorama.html) mostra o que foi feito por data.
- [`docs/historico/`](../historico/): documentos que só contam como o projeto chegou aqui (o estudo inicial, a
  comparação dos protótipos e o inventário de responsáveis de 22/10, já desatualizado).

## Aceite do Android na atualização 1.5 (U82)

PR que mexe em tela do celular ou em transferência só se mescla com o job **`android-vault` verde** no CI.
O dono confere esse resultado antes do merge.
