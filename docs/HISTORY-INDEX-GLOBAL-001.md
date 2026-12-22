# Alpha 69 — HISTORY-INDEX-GLOBAL-001
Base: Alpha 68, 91956fc55f28336150993d1eb8cf2159253440c7.

- Busca explícita no índice histórico local, independente das páginas e consultas abertas. Compara os vetores registrados para a identidade exata do modelo escolhido, enviando apenas a pergunta ao Ollama; não persiste a pergunta, não recalcula nem escreve vetores na busca. Até 12 resultados, com título, posições e texto original; até quatro trechos selecionados para a resposta contextual.
- Schema SQLite aditivo: tabela auxiliar sem texto, ligada às chaves do cache, removida com exclusão/invalidação/limpeza dos vetores. Registro atômico durante preparação e pesquisa histórica com cache autorizado. Repetir preparação de páginas previamente indexadas nas versões anteriores registra vetores válidos sem novo cálculo; não há migração automática do índice legado. Fonte e identidade revalidadas; alterações concorrentes rejeitadas.
- Limites: apenas trechos presentes e registrados, 4.096 vetores no cache compartilhado com outras pesquisas; resultados por similaridade não são prova factual. Sem cobertura automática de todos os arquivos; sem avaliação de relevância com modelo real. Modelo Ollama e Windows físico pendentes.
- Teste HTTP/SQLite com embeddings simulados: 5 fontes indexadas, fonte excluída do escopo, identidade diferente, consulta sem consentimento, registro de cache legado, reinício, recuperação de quatro fontes, exclusão concorrente e limpeza.
- Nenhum dado pessoal, alteração de main ou publicação Netlify.
