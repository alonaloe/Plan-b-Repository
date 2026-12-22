# Alpha 67 — HISTORY-INDEX-QUEUE-001

Base: Alpha 66, 373330948c0c35cbfb60c72410f22b5feb5a4486.

- Uma fila local durável em meta SQLite; referências/digests de 1–3 consultas revisadas, modelo/digest e cursor/revisão. Até 32 páginas a partir da página escolhida, limitado à cobertura disponível. Sem texto, pergunta ou vetor na fila. Criada com autorização explícita e substituição somente após descarte.
- Central de Comando exibe contagem e progresso sem expor conteúdo ou digests das fontes. Retomada manual em lotes de até duas páginas; pausa por interrupção da requisição, saída da tela interrompe. Reinício conserva cursor confirmado; nenhuma execução autônoma após fechar o aplicativo. Descarte não apaga cache.
- A identidade é fixada na criação e revalidada na execução; fontes e revisão verificadas, concorrência com voz/IA bloqueada pelo gate compartilhado. Falhas não avançam cursor. Se interrompido após a gravação do cache e antes da atualização do cursor, tentar novamente é idempotente no cache.
- Teste HTTP/SQLite: validações, duplicação, falhas, retomada após reinício, conflito de revisão/modelo, pausa por aborto, descarte e remoção concorrente das fontes. Modelo de embeddings simulado.
- Limites: uma fila, execução dependente da tela ativa e Ollama, sem fila autônoma global. Progresso indica páginas processadas, não garantia de que todos os vetores permanecem no cache compartilhado (4096 entradas, limpeza/evicção possíveis). Após limpar cache, é possível descartar e criar nova fila. Sem alterações de schema, main, Netlify ou dados pessoais.
