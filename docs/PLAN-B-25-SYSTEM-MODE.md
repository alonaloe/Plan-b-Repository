# Alpha 168 — modo sistema reversível e recuperação
## Princípio
O Android permanece como sistema operacional (kernel, drivers, rede, telefonia, segurança, permissões, serviços e aplicativos). Não fazer root, desbloquear bootloader, instalar ROM ou retirar aplicativos. O Plan-B ganha uma tela inicial nativa opcional, escolhida exclusivamente pelo usuário nas configurações Android. Não há execução forçada no boot, kiosk, desativação de botões ou permissões de administração. Ao desbloquear e voltar à tela inicial, o Android pode abrir o Plan-B Home se ele estiver selecionado. Para voltar ao launcher anterior, escolher o app anterior na mesma tela de configurações; não precisa desinstalar ou migrar base. A lista de aplicativos é consultada localmente e nunca enviada a servidor.
## Controles
- Botões fixos Modo sistema e Atualizações no topo do painel principal, fora da WebView.
- Plan-B Home nativo independente de banco/WebView, com Abrir Plan-B, Atualizações, Voltar ao Android, Configurações Android e lista dos demais apps.
- Atalho adicional Plan-B Atualizações (mesmo APK, não outra instalação), independente da tela inicial e sem depender do ChatGPT.
- Atualizador nativo já verifica o manifesto assinado via canal fixo ou arquivo local; apresenta link externo para a biblioteca autenticada, com cópia de endereço. APK de CI é bruto, não recomendado. Não instala automaticamente. O botão no navegador abre a recuperação em tarefa separada.
- Preservar as 18 cartas, tema clássico, voz, dados, navegador/continuidade e demais funções. Não substituir por um desenho novo do painel.
## Aceitação
- App normal inicia e não altera o Home padrão. Opção aparece na lista oficial de apps de início; cancelamento não altera nada.
- Home nativo abre e fornece saída e Configurações Android, acesso aos demais apps por escolha do usuário, sem bloquear Android ou exigir rede.
- Atualizações abre sem depender do SQLite/React/ChatGPT; o segundo ícone abre a mesma central nativa. Manifesto e APK podem ser verificados sem ChatGPT (consulta online requer rede; biblioteca requer conta).
- Testar fisicamente seleção de Plan-B e retorno ao launcher padrão, reinício, navegação, notificação, chamada, apps bancários, acessibilidade, Android 26+ e diferentes fabricantes. Confirmar manutenção da conversa real e teste de Wi-Fi/dados móveis, preservação do rascunho e do banco.
- Não prometer menos consumo sem medição: serviços Android e de terceiros mantêm suas regras normais, Home só substitui interface. Não é um SO alternativo ainda. Eventual sistema Linux/AOSP próprio exigiria projeto específico, hardware compatível, bootloader e plano de restauração; não deve ser testado no telefone principal por agora.
