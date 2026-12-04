O Runas-Codex funciona sem conta. As notas, anexos e preferências ficam no aparelho escolhido por você, e o app não coleta dados de uso.

### O que permanece local

O cofre é uma pasta no computador ou no armazenamento escolhido no Android. Temas, tamanho do texto, fonte, atalhos, favoritos, abas abertas, tour e outras preferências ficam no armazenamento local deste aparelho. Backups diários e histórico de versões também ficam locais.

### Quando a rede é usada

O app não envia notas, anexos ou estatísticas para fora dos seus aparelhos. A rede só é aberta em três casos: quando você abre uma sala do VTT para conectar jogadores, quando sincroniza o cofre com aparelhos que você pareou e para saber se há versão nova (uma vez por dia, ao abrir, se **Procurar atualizações sozinho** estiver ligado, e quando você toca em **Verificar atualizações**). A sala transmite apenas o estado necessário do jogo aos participantes autorizados; o endereço e o código aparecem enquanto a sala está aberta.

### Sincronização entre aparelhos

Com um aparelho pareado em **Configurações › Sincronização**, o app conversa com ele direto, cifrado (TLS 1.3), e só aceita endereços da rede local (ou da VPN pessoal, se **Aceitar a VPN pessoal** estiver ligado); nunca da internet, e sem passar por nenhum servidor. Enquanto houver aparelho pareado, ou com **Adicionar aparelho** aberto, o app escuta na rede local e avisa os outros aparelhos que está ali; o nome do aparelho só vai nesse aviso com **Adicionar aparelho** aberto. Sem nenhum aparelho pareado, nada disso acontece. Os detalhes estão na página **Sincronizar aparelhos**, nesta Ajuda.

### Atualizações

Com **Procurar atualizações sozinho** ligado (o padrão), o app pergunta ao GitHub uma vez por dia, ao abrir, qual é a versão mais nova; nada do cofre é enviado. Se houver versão nova, aparece **Atualizar para …** no fim da barra lateral (no celular, em **Mais**, marcado com um ponto): um toque grava as notas abertas, baixa, confere a soma SHA-256 e instala. Em **Configurações › Privacidade e atualizações** você desliga a consulta diária ou toca em **Verificar atualizações** quando quiser. Nada é instalado sem o seu toque, e a atualização não altera o cofre. Se não houver conexão, a versão instalada continua funcionando offline.

### Enviar relatório

Achou um problema? Em **Ajuda** ou **Configurações › Privacidade e atualizações**, **Enviar relatório…** monta um texto
com a versão do app, o sistema, o tamanho da tela, a tela aberta e os erros desde que o app abriu (eles ficam só na
memória e somem ao fechar). Você escreve o que aconteceu e pode editar tudo antes. **Enviar pelo GitHub** abre no
navegador a página de novo problema do Runas-Codex já preenchida, e quem envia é você, por lá (precisa de uma conta no
GitHub). Sem conta, use **Copiar** ou **Salvar como arquivo**. Notas, nomes de arquivos e a pasta do cofre não entram.
Quando um erro acontece, o app também avisa e oferece o relatório.

### Segurança do cofre

Cofres abertos de uma pasta existente começam em somente leitura. A gravação segura compara a versão lida com a versão atual e recusa sobrescrever uma mudança externa. Antes de liberar a escrita, faça um pacote em **Importar e exportar** se o cofre for importante. O PIN protege a abertura do app, mas não criptografa os arquivos da pasta.

### Sala dos jogadores

Compartilhe o endereço e o código somente com as pessoas da mesa. Fechar a sala invalida o acesso; um novo jogo recebe outro código. Segredos do mestre e segredos destinados a um jogador são filtrados antes de serem apresentados na sala.
