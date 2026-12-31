# Android — correção prioritária de continuidade (Alpha 166, candidata)
Base de entrega: Alpha 165. O protótipo de motor nativo foi preservado em outra árvore e não integra esta correção.
Recebido 30/12/2026: tela ChatGPT dentro do Plan-B com mensagem "Connection interrupted. Waiting for the complete answer". A causa pode estar na rede, no serviço, no navegador ou no cancelamento da execução. Não presumir causa definitiva.

## Mudanças
- Painel ChatGPT e páginas HTTPS chatgpt.com não são explicitamente pausados pelo Plan-B quando ocultados ou quando a Activity perde foco. Demais páginas mantêm economia anterior. Android/WebView ainda podem limitar ou encerrar processos.
- Status de rede passivo pelo ConnectivityManager; não verifica disponibilidade do servidor nem lê mensagens.
- Recuperar conexão sempre visível, mesmo no foco; confirmação para reabrir via GET a página/conversa. Não reenvia mensagens, limpa cookies ou injeta scripts; não inicia recarga automática ao voltar a rede.
- Em caso de término do renderer, remove WebView inutilizável e mostra opção explícita de recuperação do último endereço sanitizado em memória. Rascunhos do renderer encerrado não podem ser garantidos. Não persistir cookies ou endereços novos no banco.
- Isolamento, TLS, políticas de navegação, Opera/Chrome e todas as cartas da Alpha 165 preservados.

## Critérios de aceitação pendentes de CI e aparelho físico
1. Testes JVM de origem exata (sem subdomínios falsos), ciclo de vida, caminho de recuperação sem parâmetros.
2. Emulador: dois painéis, foco, cancelamento não destrutivo, URL e rascunho em memória preservados. Página primária ChatGPT também protegida da pausa explícita.
3. Aparelho: iniciar resposta longa, alternar painéis, abrir notificações, trocar Wi-Fi/dados móveis, confirmar recuperação no mesmo chat sem duplicar mensagem. Verificar login e coexistência com Opera/Chrome. Não requer envio de credenciais ao Plan-B.
4. Testar renderer morto e retorno de rede; tempo de resposta e RAM. Não prometer ausência total de interrupções de serviço.
