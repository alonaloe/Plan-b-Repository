# Alpha 64 — HISTORY-PASSAGE-001

Base: Alpha 63, 001fe32b3378e8f3ead1f92d727f05ee06c685b0.

- Pesquisa semântica local no conteúdo das 1–3 consultas escolhidas. Até 12 janelas de 600 unidades UTF-16 por arquivo/página, com 100 de sobreposição, limites Unicode seguros e até 36 janelas por solicitação. Retorna 8 trechos mais próximos por cosseno, sem limiar de relevância; cada resultado inclui posição, tamanho da fonte, digest e índice. A página é explícita, no máximo 1.000 páginas.
- Não lê outros arquivos para embeddings, não usa o perfil na busca e não grava vetores. Exige confirmação e modelo local. O usuário pode revisar até quatro trechos da página antes de consultar o Núcleo, substituindo prévias/caminhos naquela resposta. A busca de outra página limpa a seleção anterior.
- API reconstrói trechos a partir de digest e índice, rejeita adulterações, duplicatas, limites incorretos e contexto misto. Revalida fontes após busca/inferência e no arquivamento. Resposta arquivada registra posições e digest sem copiar textos anteriores.
- Teste HTTP/SQLite temporário com modelo simulado: recuperação de informação após 8.000 caracteres, pares Unicode, ranking, paginação, escopo, exclusão concorrente e arquivamento. Nenhuma alteração de schema.
- Limites: ranking por página, não global; pesquisas repetem embeddings; não combina seleção de páginas; sem avaliação de qualidade com modelo real ou Windows físico. Nenhuma mudança em main/Netlify.
