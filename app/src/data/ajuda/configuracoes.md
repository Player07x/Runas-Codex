As Configurações são divididas em páginas. No computador, o índice fica à esquerda; em telas estreitas, abra uma página e use **Configurações** para voltar ao índice.

### Cofre

Mostra a pasta aberta e a quantidade de notas indexadas. **Abrir pasta** escolhe um cofre existente; **Criar cofre** prepara uma pasta vazia. **Reler** procura mudanças feitas no Obsidian. **Permitir gravação** libera ou bloqueia as operações que alteram arquivos; ao ligar, o app faz uma cópia de segurança antes da primeira gravação.

### Sincronização

Mantém o mesmo cofre no computador e no celular, direto pela rede local ou pela sua VPN pessoal (Tailscale, ZeroTier), sem servidor nem nuvem. Em **Adicionar aparelho**, aponte a câmera do celular para o QR do computador ou escolha o aparelho na lista da rede; os dois mostram o mesmo código de 6 dígitos, que você confere antes de confirmar. A primeira sincronização mostra antes uma prévia (o que chega, o que vai, o que mudou dos dois lados) e faz um backup das notas. Depois, **Sincronizar sozinho** troca as mudanças com o app aberto; **Incluir as mesas do VTT** e **Aceitar a VPN pessoal** valem só para este aparelho. Quando os dois lados mudam o mesmo arquivo, fica a versão mais nova e a outra vira uma cópia em **Conflitos de sincronização**. O estado aparece no fim da barra lateral e, no celular, em **Mais**.

### Backups

No computador, **Backup automático todo dia** faz uma cópia local do texto das notas no **Horário** escolhido (03:00 no começo), com o app aberto ou na bandeja, e **Quantos guardar** define quantas ficam (de 1 a 100; o mais antigo sai). Além disso, sai uma cópia antes da primeira gravação de cada dia, também no celular. **Fazer agora** cria uma cópia imediata, **Abrir pasta** mostra onde elas estão no desktop e a lista mostra as cinco mais recentes. **Incluir imagens e anexos** faz o backup levar também imagens, PDFs, áudio e os outros arquivos do cofre (desligado no começo, porque o backup fica do tamanho do cofre). Para levar mesas e quadros, use **Importar e exportar**.

### Obsidian e anexos

Aqui você confere o formato de links e as pastas de anexos, procura anexos sem uso e instala o snippet `runas-codex.css`. A procura também considera quadros `.canvas`; mandar arquivos para a lixeira é uma operação explícita e reversível pelo Obsidian.

### Aparência

Escolha tema claro ou escuro, tamanho do texto e fonte de leitura. As preferências são por aparelho. A interface usa as variáveis do tema para manter contraste em todas as telas.

### Acessibilidade

Ative contraste alto, redução de movimento, fonte Atkinson Hyperlegible, foco mais visível e escala de texto. Essas opções também ficam salvas neste aparelho e podem ser usadas junto com o leitor de tela e a navegação por teclado.

### Editor e atalhos

No desktop, personalize atalhos e snippets de inserção. No celular, a barra de ações aparece sobre o teclado. O tópico **Atalhos de teclado** lista cada combinação e o menu `/` oferece as mesmas ações sem teclado.

### Agenda e tarefas

A Agenda reúne eventos, lembretes e tarefas. Lembretes funcionam enquanto o app está aberto ou na bandeja; a opção de iniciar com o sistema ainda está em preparação. A seção também abre as configurações do formato Tasks.

### Privacidade e atualizações

**Verificar atualizações** consulta as versões publicadas e instala a nova depois de conferir a soma SHA-256; **Procurar atualizações sozinho** (ligado por padrão) faz essa consulta uma vez por dia, ao abrir, e mostra **Atualizar para …** na barra lateral. O PIN protege o acesso local quando ativado. **Enviar relatório…** monta um relatório de problema para você conferir e mandar (veja Privacidade e atualizações).
