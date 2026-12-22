# Alpha 61 — HISTORY-LINKS-001

Base: Alpha 60, abccda6fb692c67106fa96f98e10402321c20a8e.

- Sugestões de similaridade de consulta recebem tickets voláteis server-side, válidos por dez minutos (máximo 100) e associados aos dois digests originais. A revisão na interface abre a prévia do destino e exige confirmação do usuário.
- Salvamento na tabela memory_links, sem esquema paralelo ou duplicação de textos: par canônico, digests, títulos como evidência curta, modelo e escore de embeddings. Idempotência e validação dos dois arquivos; sugestão não comprova fato.
- Recuperação direta offline dos vínculos confirmados atuais, entre arquivos do Núcleo, sem embeddings e sem perfil. Até 30 relações, fontes excluídas/alteradas não entram. Outras origens continuam na rede geral.
- Reusa limite de 2.000 vínculos, remoção pela rede geral e formato de backup existente, incluindo remapeamento de IDs no JSON. Vínculo já existente não é sobrescrito; remoção é necessária para substituir um vínculo desatualizado.
- Teste HTTP com SQLite temporário, Ollama simulado, confirmação, ticket inválido, idempotência, exclusão, persistência após reinício, recuperação sem nova inferência, backup/importação com remapeamento e remoção preservando conversa.
- Pendente: validar Windows físico, qualidade do modelo real e navegação de cadeias de múltiplos níveis. Nenhum dado pessoal real.
