# Alpha 6 — MEM-001 e AUTO-003
Base cumulativa Alpha 5 / PR #10. Não altera a API Netlify nem ativa recursos no site público.

## AutoControl
No console AutoControl.cmd, opção 7, ativar a sessão uma vez. Ações: coordenadas do cursor; movimento; clique simples/direito/duplo; digitação Unicode simples; teclas/modificadores; abertura de executável local por caminho absoluto sem shell nem argumentos. A ponte Win32 usa SendInput e SetCursorPos por processo PowerShell fixo. F12 durante a espera de três segundos cancela a entrada antes de disparar; Ctrl+C no console ou opção 0 desativa. Ações individuais não exigem repetir a aprovação. Não há captura de tela, seleção precisa de janela, controle de aplicativos elevados, acesso remoto, shell arbitrário nem IA autônoma. A execução depende da janela ativa; não use ações irreversíveis ou senhas. F12 não desfaz eventos já injetados. O programa iniciado continua aberto. Logs registram apenas tipo/status/horário, não texto, coordenadas ou caminho. O painel web permanece somente leitura.
 
Teste físico: abrir Bloco de Notas, ativar controle, testar posição e movimento, clicar numa área vazia, digitar texto fictício, CTRL+A, ESC, depois desativar. Testar o F12 antes de digitar. Abrir executável conhecido e verificar. Nunca testar em janela financeira ou de credenciais. CI testa validação, ativação, consulta nativa do cursor; cliques, digitação e abertura visual precisam teste físico.

## Memória central
No Núcleo Desktop, expandir Memória central. Colar texto ou carregar TXT/MD/JSON como texto bruto, escolher origem e título; até 1 MiB por conversa. Conteúdo preservado sem interpretação. SHA-256 identifica conteúdo duplicado; primeira origem/título são mantidos. Busca por título/origem/texto (até 50 resultados, comparação SQLite lower ASCII). Abrir conteúdo, excluir manualmente, exportar/importar ou restaurar backup SQLite. Comando "buscar conversa: termo" mostra títulos; não injeta texto do arquivo no prompt. Importação JSON estruturada, PDF, mídia, acesso automático às outras IAs e relações semânticas ficam para etapas seguintes. Dados fictícios até autenticação. Nenhuma mudança no site público.
 
## Atualização
Manifesto corrigido para a versão Alpha 6 (Alpha 5 ainda indicava Alpha 4 no manifesto; servidor e build eram Alpha 5). Pacote mantém os mesmos caminhos do agente. Faça backup antes de instalar, ou extraia em pasta separada.
