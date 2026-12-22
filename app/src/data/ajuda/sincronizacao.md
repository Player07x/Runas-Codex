A sincronização mantém o mesmo cofre no computador (Linux ou Windows) e no celular Android, direto de um aparelho para o outro, pela rede de casa ou pela sua VPN pessoal. Não há nuvem, conta nem servidor: os arquivos vão cifrados de um aparelho ao outro e só entre aparelhos que você pareou.

### Antes de começar

- Os dois aparelhos com o Runas-Codex 1.10 ou mais novo. No Android, versão 10 ou mais nova.
- Em cada um, o cofre que vai ser sincronizado aberto e com a gravação liberada. No aparelho novo pode ser uma pasta vazia: a primeira rodada traz tudo.
- Os dois na mesma rede (o mesmo Wi-Fi ou cabo) ou na mesma VPN pessoal (como Tailscale ou ZeroTier). Para o Tailscale (endereços 100.x), ligue **Aceitar a VPN pessoal** em **Configurações › Sincronização › Como sincroniza** nos dois. O ZeroTier e o WireGuard costumam usar faixas da rede local, que já valem.

### Parear dois aparelhos

Abra **Configurações › Sincronização › Adicionar aparelho** nos dois. Depois, escolha um caminho:

- **Pelo QR:** aponte a câmera do celular para o QR que aparece no computador. O link abre o Runas-Codex já pareando; o app não pede acesso à câmera. O QR vale uma vez, por 10 minutos, enquanto a janela estiver aberta.
- **Pela lista:** em **Na mesma rede** aparecem os aparelhos que estão com essa mesma janela aberta. Toque em **Parear** no aparelho que quer adicionar.
- **Pelo endereço:** para a VPN pessoal ou uma rede que não deixa os aparelhos se acharem. Cada aparelho mostra o próprio endereço nessa mesma janela (“Este aparelho: …”). Digite o do outro em **Endereço do outro aparelho**, que aceita o IP ou o nome (como `notebook.local`), com a porta se não for a 30210, e toque em **Parear**.

Os dois mostram então um código de 6 dígitos. Confirme em **Os números são iguais** só se o número for o mesmo nas duas telas. Números diferentes podem querer dizer que alguém está no meio da conexão: toque em **São diferentes**, nada é pareado, e tente de novo.

### A primeira sincronização

Logo depois de parear, nada é trocado ainda. **Ver a prévia** mostra o que vai acontecer: quantos arquivos chegam, quantos vão, quantos são iguais e quantos são diferentes nos dois lados. Se o cofre também usa o Syncthing ou o Obsidian Sync, a prévia avisa: dois sincronizadores no mesmo cofre criam conflitos em dobro.

**Fazer o backup e sincronizar** faz antes um backup das notas, como em **Configurações › Backups**, e começa a troca. Dá para usar o app enquanto isso. Com **Agora não**, o aparelho fica pareado, mas nada é trocado até você voltar à prévia.

### Depois da primeira vez

Com **Sincronizar sozinho** ligado (o padrão), o app sincroniza sempre que algo muda e de tempos em tempos, enquanto estiver aberto. No computador, isso continua com a janela fechada, se o app ficar na bandeja (veja **Com a janela fechada**, abaixo). Desligado, a troca acontece só em **Sincronizar agora**. No celular, durante a troca aparece a notificação **Sincronizando o cofre**; trocar de app no meio não interrompe, mas com o app fechado não há sincronização.

A linha no fim da barra lateral (no celular, no topo de **Mais**) diz como está:

- **Sincronizado**, com a hora e os aparelhos fora da rede;
- **Sincronizando**;
- **Falta a primeira rodada**: veja a prévia;
- **Nenhum aparelho por perto**: os outros estão desligados ou em outra rede;
- **Pausado** ou **Não sincronizou**: precisam de você. No celular, um ponto aparece em **Mais**.

Um aparelho desligado, com o app fechado ou em outra rede não é erro: nas rodadas automáticas ele só aparece como fora da rede. **Não sincronizou** fica para o que precisa de você, como outro cofre aberto lá ou um certificado diferente, e para quando você clica em **Sincronizar agora** e o outro aparelho não responde. O aviso de erro tem um **X** para dispensar; ele volta se o erro mudar ou se acontecer de novo depois de uma rodada que deu certo.

### O que viaja

Notas, anexos e as mesas do VTT. Para deixar as mesas de fora num aparelho, desligue **Incluir as mesas do VTT** nele.

Não viajam as pastas ocultas (`.obsidian`, `.git`, `.trash`), as configurações deste aparelho, os backups e as preferências (tema, atalhos, abas abertas). Um arquivo cujo nome não vale no outro sistema, como um caractere proibido no Windows ou duas notas que só diferem por maiúsculas, fica só no aparelho onde está, e a lista aparece em **Configurações › Sincronização** (“arquivos ficam só neste aparelho”).

### Com a janela fechada (computador)

Os dois aparelhos precisam estar com o app aberto ao mesmo tempo para trocar arquivos. No computador, o app pode ficar aberto sem janela, no ícone da bandeja (perto do relógio), sincronizando sozinho e respondendo ao celular:

- **Continuar na bandeja ao fechar a janela**, em **Configurações › Sincronização › Em segundo plano** (é a mesma opção de **Configurações › Agenda e tarefas**, que também mantém os lembretes). Ela liga sozinha uma vez, quando você pareia o primeiro aparelho neste computador; depois vale o que você escolher. Com ela ligada, fechar a janela só a esconde.
- **Abrir com o sistema, já na bandeja**: ao entrar no computador, o app abre escondido na bandeja. Só dá para ligar com a bandeja ligada, e desligar a bandeja desliga esta também. No Linux, o app cria o arquivo `runas-codex.desktop` em `~/.config/autostart` e só mexe nesse arquivo se foi ele que o criou; no Windows, ele entra na lista de apps que abrem no login (**Configurações do Windows › Aplicativos › Inicialização**).

O menu do ícone da bandeja mostra como está a sincronização (como a linha de estado: **Sincronizado há 5 min**, **Nenhum aparelho por perto**…) e tem **Sincronizar agora**, **Abrir Runas-Codex** e **Sair do Runas-Codex**, que encerra de verdade.

Abrir o Runas-Codex de novo pelo menu de aplicativos ou pelo atalho também traz a janela de volta. No GNOME (Ubuntu e Fedora), o ícone da bandeja só aparece com a extensão **AppIndicator** (no Ubuntu ela já vem ligada); sem ela o app continua sincronizando, e é por esse caminho que a janela volta.

### Quando os dois lados mudaram a mesma nota

Fica a versão mais nova, e a outra vira uma cópia ao lado, com o nome do aparelho de onde veio. O app avisa, e em **Configurações › Conflitos de sincronização** você compara e escolhe qual fica. Uma nota com edição ainda não salva nunca é sobrescrita: a troca dela fica para a rodada seguinte.

### Resolver muitos conflitos de uma vez

Com muitas cópias, use **Resolver em lote**, no topo de **Configurações › Conflitos de sincronização**. O app compara cada cópia com o original e separa por tipo:

- **Iguais de verdade:** só o fim de linha (Windows × Linux), espaços no fim das linhas ou a linha final mudam. A cópia vai para a lixeira.
- **Uma versão contém a outra:** um lado só acrescentou linhas. Fica a mais completa.
- **Trechos diferentes mudaram:** cada lado mudou um lugar diferente. As duas se juntam.
- **Imagens, PDFs e mesas:** não dá para juntar. Fica a mais nova, pela data de modificação.
- **O original sumiu:** a cópia vai para o lugar dele.
- **Os dois mudaram o mesmo trecho:** fica para você.

Marque os tipos e toque em **Aplicar as sugestões**. **Ver a lista** mostra o que acontece com cada arquivo, com filtros por pasta, por aparelho e “só os que precisam de você”, e **Comparar** em cada nota. Para todos os tipos marcados, há também:

- **Mesclar todos:** junta as duas versões. Um trecho mudado dos dois lados fica duas vezes, dentro de um aviso `> [!conflito]` com o nome do aparelho, para você conferir e apagar o que sobrar.
- **Usar a mais recente, mesclando:** junta as duas e, no trecho mudado dos dois lados, fica o da versão mais nova.
- **Ficar com a mais nova:** fica a versão mais nova de cada arquivo.
- **Ficar com as cópias:** a cópia toma o lugar do original.

Antes de começar, o app salva as notas abertas e faz um backup. As cópias e os arquivos trocados vão para a lixeira do cofre (`.trash`), e o texto de antes de cada nota mudada fica no histórico de versões dela. Enquanto o app estiver aberto, **Desfazer o lote** traz tudo de volta. Se um relógio estiver errado num dos aparelhos, “a mais nova” pode não ser a que você espera: confira na lista antes.

### Pausa para não apagar demais

Se uma rodada fosse mandar muitos arquivos para a lixeira (mais de 50, ou pelo menos 10 que sejam mais de 10% do cofre), essas exclusões esperam você decidir. O resto continua sincronizando normalmente: notas novas e editadas chegam enquanto isso. **Ver a lista** mostra quais. **Mandar para a lixeira** aceita: eles vão para a lixeira do cofre (`.trash`), de onde ainda voltam. **Manter os arquivos** recusa: nada é apagado, e os arquivos voltam para o outro aparelho na rodada seguinte.

### Mesa aberta

Uma mesa do VTT aberta na tela, ou com a sala ligada, só recebe as mudanças que chegaram para ela quando você sai da mesa e a sala está desligada. Enquanto isso, a linha de estado avisa qual mesa recebe ao fechar.

### Endereços de um aparelho

Nas opções de um aparelho pareado, em **Configurações › Sincronização**, ficam os endereços dele: o do farol (achado na rede agora), os que já responderam antes e os digitados. O app tenta nessa ordem. **Testar conexão** tenta cada um e diz o que houve: conectou, recusou a conexão (o app está fechado lá ou a porta é outra), não respondeu (firewall ou aparelho desligado) ou respondeu outro aparelho, com outro certificado. Em **Acrescentar um endereço** dá para digitar outro, como o 100.x do Tailscale; os digitados têm **Remover**.

### Segurança

A conexão é cifrada (TLS 1.3) e cada aparelho tem a própria chave. Um aparelho só aceita os que você pareou e só endereços da rede local, ou da VPN pessoal quando essa opção está ligada; nunca da internet. Para tirar um aparelho, abra as opções dele em **Configurações › Sincronização** e toque em **Esquecer**. Reinstalar o app ou apagar os dados dele cria um aparelho novo: será preciso parear de novo.

### Se o outro aparelho não aparece

- Confira se os dois estão na mesma rede. Redes de visitante e alguns roteadores isolam os aparelhos entre si.
- No Windows, se aparecer o aviso do firewall, permita o Runas-Codex em redes privadas.
- Pela VPN, ligue **Aceitar a VPN pessoal** nos dois aparelhos.
- O QR e **Pelo endereço** funcionam mesmo quando a lista não mostra o outro aparelho, desde que um alcance o outro pela rede.
- Num aparelho já pareado que não sincroniza, **Testar conexão** nas opções dele diz qual endereço falhou e por quê.
