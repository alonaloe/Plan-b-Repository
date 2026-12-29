# Plan-B 2.5 — Conversas (Alpha 161)
A Força abre o arquivo compartilhado Android/React. Registros são notas com data.conversationArchive=pb-conversation-v1, armazenadas no banco normal, pesquisáveis, disponíveis nos mapas e no backup. Não há migração automática de contas ou dados nem novo banco.
- Colar título/texto, preservar espaços e quebras, guardar no mapa escolhido.
- Colar JSON (até 2 milhões de caracteres, 100 entradas); prévia individual; formato legado Lado-B e exportação ChatGPT com mapping/current_node. Só o ramo atual em ordem, só texto; anexos e alternativas excluídos. Para exportações maiores, dividir antes. Não há acesso à conta, download automático ou coleta de cookies.
- Identificar duplicatas por conteúdo/título ou ID de origem; proteção de interface, não restrição transacional entre clientes.
- Buscar sem acentos, mostrar o registro selecionado e abrir no mapa. Enviar trecho ao Núcleo prepara um rascunho de até 4.000 caracteres, modo consulta, sem enviar, sem substituir texto ou anexos pendentes; usuário revisa e envia. Não é mecanismo de autoatualização.
- Registros integram o backup normal, não cofre criptografado separado. O armazenamento de Android, desktop e Web não sincroniza automaticamente; não publicar conversas reais no GitHub.
- Testes locais, emulador e teste físico de upgrade separados. Main, Netlify e Lado-B não alterados.
