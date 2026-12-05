O cofre é uma pasta comum. O app não tem banco de dados escondido: cada nota é um `.md`, cada quadro um
`.canvas`, cada imagem o próprio arquivo. Dá para copiar, sincronizar e abrir no Obsidian.

### Somente leitura e liberar a gravação

Um cofre que o app não criou abre em **somente leitura**, para nada ser alterado sem você querer. Para escrever,
vá em Configurações › Cofre e libere a gravação. Enquanto estiver bloqueado, botões que gravam ficam desativados e
dizem por quê.

### Gravação segura

- O app grava sozinho depois de uma pausa na digitação (o ponto “Salvo” na barra da nota mostra o estado).
  <kbd>Ctrl</kbd> <kbd>S</kbd> grava na hora.
- Toda gravação confere a versão que foi lida. Se o arquivo mudou fora do app (no Obsidian, no Syncthing), o app
  **avisa e não sobrescreve**: você escolhe entre recarregar e manter o seu texto.
- O que não mudou não é regravado (a data do arquivo não muda à toa).
- Edições feitas fora do app aparecem na hora, sem reabrir.

### Lixeira e histórico

- **Mandar para a lixeira** (no menu Ações da nota) move o arquivo para `.trash/`, a mesma lixeira do Obsidian. Para ver e
  restaurar: Notas › ⋯ da lista › **Lixeira do cofre…** (ou procure “Lixeira do cofre” no <kbd>Ctrl</kbd> <kbd>K</kbd>).
- **Histórico de versões** (menu Ações da nota ou <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>H</kbd>) guarda versões da nota
  neste aparelho; compare duas versões e restaure a que quiser.

### Backups

- Antes da **primeira gravação de cada dia**, o app guarda sozinho um backup do texto das notas, fora do cofre.
- No computador, Configurações › Backups agenda mais um por dia, no horário escolhido, e define quantos guardar (15
  no começo). Lá você também vê os últimos, faz um com **Fazer agora** e abre a pasta.
- Com **Incluir imagens e anexos** ligado (Configurações › Backups, no computador e no celular), o backup leva também
  imagens, PDFs, áudio e os outros arquivos do cofre. Fica bem maior, do tamanho do cofre.
- Para guardar o **cofre inteiro**, com mesas e quadros, gere um pacote em Importar e exportar.

### Sincronização

O cofre pode ser sincronizado com Syncthing, Obsidian Sync ou qualquer outro serviço de pastas. Se a sincronização
criar uma cópia de conflito (`nota.sync-conflict-….md`, `nota (Conflicted copy).md`), um aviso aparece no topo do
app. **Revisar** abre Configurações › Conflitos de sincronização, com cada cópia ao lado do original:

- **Comparar** mostra as linhas que só existem no original (−) e só na cópia (+).
- **Manter o original e arquivar a cópia** manda a cópia para a lixeira do cofre (`.trash`), depois de um backup.
- **Ficar com a cópia** põe o texto da cópia no original (o texto de antes fica no histórico de versões) e arquiva a
  cópia.
- **Depois** esconde o aviso neste aparelho até surgir outra cópia. O original nunca é apagado.

### Anexos

Imagens coladas (<kbd>Ctrl</kbd> <kbd>V</kbd>) ou arrastadas para uma nota vão para a pasta de anexos (a mesma
configurada no Obsidian, ou a que você escolher em Configurações › Obsidian e anexos). Lá também dá para achar
**anexos sem uso** e mandá-los para a lixeira.

### Bloqueio por PIN

Em Configurações › Privacidade você pode pôr um **PIN** no app ou só no espaço Notas. O PIN impede abrir pelo app;
os arquivos continuam comuns na pasta (não são criptografados).
