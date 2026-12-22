# Alpha 59 — SEMANTIC-HISTORY-001

Base: Alpha 58, a22e0a049a1c2cf2929f3c0c48d88d3d84372e38.

- Selecione até três consultas semânticas recentes. Cada prévia conserva limite de 8.000 caracteres (total até 24.000), com origem, referência H1–H3 e indicação de truncamento. O modelo pode ter janela de contexto menor e não compreender todas as prévias.
- API desktop aceita historyRefs, sem aceitar texto arbitrário, IDs duplicados, referência desatualizada ou outra origem; historyRef legado continua aceito com o formato anterior.
- Valida todas as fontes antes e depois da inferência e ao salvar. Excluir uma fonte invalida o ticket pendente. Perfil opcional segue a Alpha 58.
- A nova conversa arquivada contém referências, IDs, títulos e digests das fontes em ordem de seleção, não duplica as prévias anteriores. Os arquivos originais não mudam. O texto novo pode citar ou reproduzir partes dos anteriores.
- O prompt enviado para Ollama local distingue as fontes e as trata como dados não confiáveis, não instruções. Não envia arquivos não selecionados nem faz busca automática por encadeamento.
- Testes HTTP com SQLite real e IA simulada: seleção, limite, duplicidade, origem, digest, ordem, truncamento, perfil, ausência de outras fontes, arquivamento persistente e exclusão concorrente. Teste do cliente Ollama com transporte simulado verifica serialização e endereço loopback.
- Pendente: validar interface física, inferência em modelo real, janela de contexto e recuperação de cadeias mais antigas. Nenhuma informação pessoal real nos testes.
