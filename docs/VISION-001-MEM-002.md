# Alpha 7 — VISION-001 e MEM-002
Base: Alpha 6 (PR #11). Desenvolvimento isolado da versão pública Netlify.

## Visão local
Núcleo > AutoControl AI > Capturar tela. Confirmação explícita, espera de 3 s com F12 para cancelar antes da captura. Screenshot do monitor principal via System.Drawing/WinForms, PNG até 1920 px no maior lado, transportado somente ao navegador do servidor localhost. Não grava imagem em arquivo, banco, histórico ou logs; limpar ou recolher painel descarta a imagem da interface. A sessão do sistema deve estar desbloqueada. Pode conter dados pessoais — use uma janela fictícia. Clique na imagem mostra coordenadas aproximadas relativas ao monitor para uso manual no console; não injeta clique no Windows. Diferentes escalas DPI podem afetar precisão. Não captura outros monitores, não interpreta conteúdo (sem OCR/modelo visual), não expõe rota remota, não transmite continuamente. 
Teste físico: abra Bloco de Notas com texto fictício; acione captura e alterne à janela antes da espera. Confira a imagem, coordenadas, limpar e F12. Sem captura na máquina do usuário durante o desenvolvimento.

## Memória estruturada
Selecione conversations.json do ChatGPT exportado por você, ou JSON genérico com uma conversa ou lista de objetos title/messages (role/content), opcionalmente wrapper conversations. A prévia não modifica o banco. Confirme para importar os textos, com identificação de origem, papéis, timestamps disponíveis (ChatGPT create_time) e hash de dedupe. ChatGPT usa current_node e percorre os pais; outros ramos são contados, não importados. Anexos não textuais recebem marcador de omissão; dados de mídia não são preservados. Conteúdo permanece inerte, sem envio ao modelo. Limites: arquivo de 8 MiB na interface, 100 conversas, 10 mil mensagens por lote, 1 MiB por conversa. Erros de árvore cíclica ou excessiva são recusados. A transação importa todo lote válido ou reverte falha. Conversas incompatíveis são contadas na prévia. A conexão automática às contas, PDF, parsing de outros formatos específicos e busca semântica ainda não existem.

## Testes
Testes unitários e HTTP local verificam árvore ativa, omissões, confirmação e duplicatas. Captura nativa CI usa tela da máquina de testes; registra apenas resolução e quantidade de bytes, não a imagem. Testes visuais no Windows físico continuam pendentes.
