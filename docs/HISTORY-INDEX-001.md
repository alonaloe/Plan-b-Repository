# Alpha 66 — HISTORY-INDEX-001

Base: Alpha 65, 008bb4985c5e060ab276fb0802c7a9932edf019c.

- Endpoint local de preparação de índice histórico sem pergunta, com autorização explícita e modelo identificado. Seleção de 1–3 consultas revisadas por digest, lote manual de 1–2 páginas (até 72 janelas válidas); cálculo somente dos vetores ausentes. Grava no cache SQLite da Alpha 65, com as mesmas chaves; os vetores preparados são reaproveitados pela pesquisa posterior.
- Métricas de janelas, vetores novos e reutilizados, página final e próximo lote. Não retorna trechos, vetores ou respostas durante a preparação. Não executa em segundo plano; o próximo lote exige nova autorização. Cache persiste após reinício; a posição da página é escolhida novamente, sem checkpoint de cursor persistente.
- Revalida fontes e identidade antes da gravação única. Falha ou cancelamento antes do commit não grava lote parcial; alterações e exclusões de fontes invalidam vetores existentes. Mantém limite compartilhado de 4.096 vetores e limpeza explícita, sem novos schemas.
- Teste HTTP/SQLite temporário com Ollama simulado: rejeição de lote/consentimento inválido, falha no segundo grupo, repetição zero embeddings após reinício, lote final e busca reaproveitando doze vetores, troca de identidade e exclusão concorrente.
- Limites: indexação manual das consultas selecionadas, não é índice global nem fila automática persistente; ranking permanece por página. A preparação e a pesquisa dependem de Ollama local. Validação física pendente. Sem alterações em main, Netlify ou dados pessoais.
