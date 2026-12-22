# Alpha 63 — HISTORY-PATH-CONTEXT-001

Base: Alpha 62, 99c8fd84eef0d24563d68503ecba2b027de9b9fd.

- A exploração de caminhos permite revisar um percurso integral de 2–4 consultas com referências H1–H4, incluindo as intermediárias.
- A API valida IDs, digests, ausência de ciclos e cada vínculo atual entre consultas adjacentes. Prévia limitada a 4.000 unidades UTF-16 por arquivo, sem cortar pares surrogate. O contexto exige confirmação explícita e substitui a seleção individual, sem mudar os arquivos originais.
- O Núcleo local recebe as prévias e a sequência de referências e IDs de vínculos; perfil pessoal opcional continua separado. As ligações registradas não constituem prova de fatos. Nenhum novo vínculo é criado.
- Revalidação após inferência e no arquivamento; a remoção de uma aresta ou alteração de fonte invalida o contexto pendente. O novo arquivo registra a sequência e referências sem duplicar as prévias.
- Teste HTTP com banco SQLite temporário, quatro fontes, adulteração, truncamento Unicode, perfil, arquivamento e exclusão concorrente. Cliente Ollama testado com transporte simulado.
- Limites: um caminho por pergunta, prévias limitadas (não são arquivos integrais), qualidade real dependente do modelo local e janela de contexto. Validação física e teste com Ollama real pendentes. Sem alteração de schema, backup, main ou Netlify.
