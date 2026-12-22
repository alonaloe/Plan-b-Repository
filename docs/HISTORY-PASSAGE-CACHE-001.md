# Alpha 65 — HISTORY-PASSAGE-CACHE-001

Base: Alpha 64, 0c108edf71560bc8a2e4d5f9a669b9745b6abae4.

- Cache de vetores de janelas históricas opt-in, no SQLite local já usado pela pesquisa semântica, sem alteração de schema. Limite compartilhado de 4.096 entradas; chave separada por versão da janela, nome e digest do modelo, ID/digest da fonte e posições. Sem texto da fonte ou vetor da pergunta gravados no cache. Vetores computados e reutilizados são contabilizados por busca.
- A pergunta é sempre recalculada; troca de modelo/digest gera novas entradas; fonte alterada ou excluída invalida seus vetores pelos gatilhos existentes. Revalida identidade e fontes depois dos lotes, grava somente após conclusão bem-sucedida. Limpar cache compartilhado não altera registros; desativar opção não apaga conteúdo já armazenado. O cache compõe backups físicos SQLite (dados derivados pessoais).
- Corrige janelas no limite de Unicode: máximo de 600 unidades UTF-16 inclusive após ajuste de pares surrogate, compatível com cliente Ollama. Janelas somente de espaços não são enviadas.
- Teste HTTP com SQLite temporário: modo sem cache, reinício, apenas vetor de nova pergunta recalculado, troca de identidade, limpeza, invalidação concorrente, Unicode e espaços. Ollama simulado com limites de entrada reais.
- Limites: cache preenchido sob demanda, não indexação automática/global; ranking continua por página, entradas antigas de modelos diferentes ocupam espaço até expiração pelo limite ou limpeza manual. Precisão em ponto flutuante pode variar minimamente. Windows físico e Ollama real pendentes. Sem alterações em main/Netlify.
