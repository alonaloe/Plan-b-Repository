# Alpha 70 — HISTORY-INDEX-COVERAGE-001
Base: Alpha 69, 0e0cd14b596537e62fb6e8d511e81a69c55248b0.

- Central de Comando: cobertura sob demanda por modelo de embeddings escolhido. Paginação por ID (10 fontes por consulta), somente consultas semânticas arquivadas, total de fontes e ocupação do cache compartilhado. O percentual exibido representa a página atual, não todo o histórico.
- Por fonte: janelas não vazias registradas com vetor válido individualmente, vetores legados reutilizáveis, janelas sem vetor, próximo lote contíguo pendente de até 32 páginas. Considera a identidade do modelo e as chaves exatas do conteúdo atual. Nenhum texto/embedding enviado ao Ollama; apenas identificação local do modelo. Nenhuma escrita no cache durante cobertura.
- Criação do próximo lote por fonte com confirmação, pelo endpoint de fila existente, com digest revalidado; não inicia execução automaticamente. Uma fila por vez; atualizar após alterações; entradas podem ser removidas por alterações, limpeza ou capacidade de 4.096 vetores compartilhados. A cobertura é fotografia da consulta, não avaliação da relevância nem garantia de dimensão coerente entre todos os vetores. Sem indexação automática e sem agregação global de janelas.
- Testes HTTP/SQLite com Ollama simulado: consentimento, escopo, paginação, fonte com lacuna, modelo diferente, registro legado, reinício, preparação de fila e reutilização, exclusão e limpeza do cache.
- Sem mudanças em main, publicação Netlify ou dados pessoais. Validação do hardware Windows e modelo real pendentes.
