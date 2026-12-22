# Alpha 60 — HISTORY-DISCOVERY-001

Base: Alpha 59, 11056ae5b4b3a7da9797a97e8913f626adb831bf.

- Desktop: a partir de uma a três consultas semânticas previamente revisadas, comparar com até 30 outros arquivos da mesma origem em cada página. Até 10 sugestões com similaridade cosseno e referência da consulta mais próxima; não é probabilidade de acerto.
- Entrada ao Ollama local: título mais início e final da prévia (até 300 caracteres Unicode cada); não envia perfil nem arquivo integral, não inclui outras origens nem grava vetores. Lotes de seis, vetores finitos normalizados, dimensões consistentes e cancelamento.
- Revalida a seleção e a página inteira depois da inferência, recusando mudança concorrente; ao escolher sugestão, o desktop revê digest e mostra o texto atual apenas se coincidir. Arquivamento permanece explícito.
- A pesquisa é paginada, não ranking global; pode perder informações ausentes das amostras. Não há encadeamento automático, nem instruções de textos históricos executadas pelo sistema.
- Teste HTTP com SQLite real temporário e embeddings simulados: escopo, autorização, validação de modelo e vetores, paginação, ordenação, exclusão das sementes, ausência de outras origens/perfil/texto posterior à prévia, concorrência e nenhuma gravação de conversa.
- Pendente: qualidade com modelo real, avaliação física da interface, expansão de cobertura e navegação de relações persistentes.
